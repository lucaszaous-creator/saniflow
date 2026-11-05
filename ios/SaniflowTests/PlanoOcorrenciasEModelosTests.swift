import XCTest
import SwiftData
@testable import Saniflow
import SaniflowKit

/// As telas da responsável técnica e da nutricionista: plano de ação,
/// ocorrências, modelos de visita, a barra por perfil e a tela Mais.
@MainActor
final class PlanoOcorrenciasEModelosTests: XCTestCase {

    private var suite = ""
    private var armazenamento: UserDefaults!
    /// O contêiner fica vivo enquanto o teste usa o contexto dele.
    private var conteineres: [ModelContainer] = []

    override func setUp() async throws {
        suite = "teste-rt-" + UUID().uuidString
        armazenamento = UserDefaults(suiteName: suite)
    }

    override func tearDown() async throws {
        armazenamento.removePersistentDomain(forName: suite)
        conteineres = []
    }

    private func contextoEmMemoria() throws -> ModelContext {
        let conteiner = try BancoLocal.abrir(escopo: "sem-sessao")
        conteineres.append(conteiner)
        return conteiner.mainContext
    }

    /// Banco em memória com a unidade, a RT, a equipe da cozinha e uma visita
    /// com um apontamento aberto, na sessão de demonstração da pessoa pedida.
    private func ambiente(perfil: Perfil = .responsavelTecnica) throws -> (Repositorio, Sessao, ModelContext) {
        let contexto = try contextoEmMemoria()
        contexto.insert(UnidadeLocal(identificador: "unit-a", nome: "Cozinha A", segmento: "restaurante", atualizadoEm: .now))
        contexto.insert(ProfissionalLocal(identificador: "rt", nome: "Ana", email: "ana@example.invalid",
                                          perfil: Perfil.responsavelTecnica.rawValue, unidades: ["unit-a"],
                                          modulos: Modulo.allCases.map(\.rawValue)))
        contexto.insert(ProfissionalLocal(identificador: "cozinha", nome: "Equipe", email: "cozinha@example.invalid",
                                          perfil: Perfil.equipeCozinha.rawValue, unidades: ["unit-a"],
                                          modulos: [Modulo.validades.rawValue]))
        let visita = VisitaLocal(identificador: "visita-1", unidadeId: "unit-a", nomeDaUnidade: "Cozinha A", roteiroId: RoteiroRdc216.id,
                                 nomeDoRoteiro: "RDC 216", donoId: "rt", iniciadaEm: .now, situacao: "encerrada")
        contexto.insert(visita)
        let nc = NaoConformidadeLocal(identificador: "nc-1", unidadeId: "unit-a", descricao: "Ralo sem tampa", gravidade: "alta",
                                      prazo: .now.addingTimeInterval(5 * 86_400), responsavel: "Carlos", abertaEm: .now, visita: visita)
        contexto.insert(nc)
        visita.naoConformidades.append(nc)
        try contexto.save()

        let sessao = Sessao(armazenamento: armazenamento)
        let id = perfil == .responsavelTecnica ? "rt" : "cozinha"
        sessao.entrar(profissionalId: Id(id), nome: perfil == .responsavelTecnica ? "Ana" : "Equipe",
                      registroProfissional: nil, perfil: perfil, emDemonstracao: true)
        sessao.escolherUnidade(Id("unit-a"), nome: "Cozinha A")
        return (Repositorio(contexto: contexto, sessao: sessao), sessao, contexto)
    }

    private func fila(_ repositorio: Repositorio, _ entidade: Entidade) -> [AlteracaoPendente] {
        repositorio.alteracoesPendentes().filter { $0.entidade == entidade }
    }

    private func corpo(_ alteracao: AlteracaoPendente?) throws -> [String: Any] {
        let texto = try XCTUnwrap(alteracao?.corpo)
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(texto.utf8)) as? [String: Any])
    }

    // MARK: - Plano de ação

    func testCicloDaAcaoAtribuirExecutarVerificarComOCorpoDoAndroid() throws {
        let (repositorio, sessao, _) = try ambiente()
        let modelo = ModeloDoPlanoDeAcao(repositorio: repositorio, sessao: sessao)
        modelo.carregar()
        let nc = try XCTUnwrap(modelo.apontamentos.first)
        XCTAssertEqual(modelo.etapa(de: nc), .atribuir)

        let prazo = Calendar.brasileiro.date(from: DateComponents(year: 2026, month: 12, day: 3, hour: 10))!
        XCTAssertEqual(
            try modelo.salvar(.init(apontamento: nc, etapa: .atribuir), texto: "Trocar a tampa", responsavel: "Carlos", prazo: prazo,
                              detalhes: Acao5W2H.Detalhes(porQue: "Tampa quebrada", custoEstimadoCentavos: 15_090)),
            "Ação atribuída e salva neste aparelho."
        )
        var enviado = try corpo(fila(repositorio, .naoConformidade).last)
        XCTAssertEqual(enviado["prazoIso"] as? String, "2026-12-03")
        XCTAssertEqual(enviado["situacaoAcao"] as? String, "EM_ANDAMENTO")
        XCTAssertEqual(enviado["porQue"] as? String, "Tampa quebrada")
        XCTAssertEqual((enviado["custoEstimadoCentavos"] as? NSNumber)?.int64Value, 15_090)
        XCTAssertNil(enviado["onde"])

        var atual = try XCTUnwrap(modelo.apontamentos.first)
        XCTAssertEqual(atual.situacaoAcao, .emAndamento)
        XCTAssertEqual(modelo.etapa(de: atual), .executar)
        _ = try modelo.salvar(.init(apontamento: atual, etapa: .executar), texto: "Tampa nova instalada")
        enviado = try corpo(fila(repositorio, .naoConformidade).last)
        XCTAssertEqual(enviado["situacaoAcao"] as? String, "EM_VERIFICACAO")

        atual = try XCTUnwrap(modelo.apontamentos.first)
        XCTAssertEqual(modelo.etapa(de: atual), .verificar)
        XCTAssertEqual(try modelo.salvar(.init(apontamento: atual, etapa: .verificar), texto: "Conferido no local", eficaz: true),
                       "Eficácia confirmada; não conformidade concluída.")
        enviado = try corpo(fila(repositorio, .naoConformidade).last)
        XCTAssertEqual(enviado["resultadoEficacia"] as? String, "EFICAZ")
        XCTAssertEqual(enviado["fechada"] as? Bool, true)
        XCTAssertEqual(modelo.abertas, 0)
        modelo.filtro = .concluidas
        XCTAssertEqual(modelo.visiveis.first?.situacaoAcao, .concluida)
    }

    func testEtapaForaDeOrdemERecusada() throws {
        let (repositorio, sessao, _) = try ambiente()
        let autoria = sessao.autoria()
        XCTAssertThrowsError(try repositorio.registrarExecucaoDaAcao(apontamentoId: Id("nc-1"), unidadeId: Id("unit-a"),
                                                                   descricao: "Feito", autoria: autoria)) { erro in
            XCTAssertEqual((erro as? RecusaNoAparelho)?.mensagem,
                           "Esta ação não está na etapa de execução. Atualize os dados e tente novamente.")
        }
        XCTAssertTrue(repositorio.alteracoesPendentes().isEmpty)
    }

    func testCozinhaNaoVerificaNemExcluiEVeAAcaoSemBotao() throws {
        let (repositorio, sessao, _) = try ambiente(perfil: .equipeCozinha)
        let modelo = ModeloDoPlanoDeAcao(repositorio: repositorio, sessao: sessao, soAtrasadas: true)
        modelo.carregar()
        XCTAssertEqual(modelo.filtro, .atrasadas)
        XCTAssertFalse(modelo.podeVerificar)
        XCTAssertFalse(modelo.podeInformarCusto)
        XCTAssertThrowsError(try repositorio.excluirApontamento(Id("nc-1"), autoria: sessao.autoria()))
    }

    func testGestaoExcluiApontamentoComTrilha() throws {
        let (repositorio, sessao, contexto) = try ambiente()
        let modelo = ModeloDoPlanoDeAcao(repositorio: repositorio, sessao: sessao)
        modelo.carregar()
        XCTAssertEqual(try modelo.excluir(try XCTUnwrap(modelo.apontamentos.first)),
                       "Apontamento excluído. A exclusão sobe na próxima sincronização.")
        XCTAssertTrue(modelo.apontamentos.isEmpty)
        XCTAssertEqual(fila(repositorio, .naoConformidade).last?.tipo, .exclusao)
        XCTAssertEqual(try corpo(fila(repositorio, .naoConformidade).last)["visitaId"] as? String, "visita-1")
        XCTAssertEqual(try contexto.fetchCount(FetchDescriptor<EventoDeTrilhaLocal>()), 1)
    }

    // MARK: - Ocorrências

    func testOcorrenciaRegistraUmaVezSoComOMesmoId() throws {
        let (repositorio, sessao, _) = try ambiente(perfil: .equipeCozinha)
        let modelo = ModeloDeOcorrencias(repositorio: repositorio, sessao: sessao)
        modelo.carregar()
        XCTAssertTrue(modelo.podeRegistrar)
        XCTAssertFalse(modelo.gestao)

        XCTAssertThrowsError(try modelo.registrar(categoria: nil, descricao: "Cliente achou cabelo", ocorridoEm: .now, lotes: [])) {
            XCTAssertEqual($0.localizedDescription, "Escolha a categoria da ocorrência.")
        }
        let id = modelo.abrirFormulario()
        try modelo.registrar(categoria: .corpoEstranho, descricao: "Cliente achou fio de cabelo na salada",
                             ocorridoEm: QuandoAconteceu.meiaHora.data(), lotes: [])
        XCTAssertNil(modelo.rascunho)
        // O segundo toque com o mesmo id não cria outra ocorrência.
        try repositorio.registrarOcorrencia(id: id, unidadeId: Id("unit-a"), categoria: .corpoEstranho,
                                            descricao: "Cliente achou fio de cabelo na salada", ocorridoEm: .now,
                                            lotes: [], autoria: sessao.autoria())
        XCTAssertEqual(fila(repositorio, .ocorrencia).count, 1)
        let enviado = try corpo(fila(repositorio, .ocorrencia).first)
        XCTAssertEqual(enviado["categoria"] as? String, "CORPO_ESTRANHO")
        XCTAssertEqual(enviado["situacao"] as? String, "ABERTA")
        XCTAssertEqual(enviado["lotesIds"] as? [String], [])
        XCTAssertEqual(modelo.ocorrencias.first?.situacao, .aberta)
        XCTAssertEqual(modelo.gravesAbertas, 1)

        try modelo.acrescentarNota(id.valor, texto: "Prato trocado na hora")
        XCTAssertEqual(try corpo(fila(repositorio, .ocorrencia).last)["novaNota"] as? String, "Prato trocado na hora")
        XCTAssertEqual(modelo.ocorrencias.first?.notas.last?.pendente, true)
        // A cozinha não muda a situação.
        XCTAssertThrowsError(try modelo.mudarSituacao(id.valor, para: .emInvestigacao)) {
            XCTAssertEqual($0.localizedDescription, RegraDaOcorrencia.mensagem("SEM_PERMISSAO"))
        }
    }

    func testGestaoInvestigaEEncerraComConclusao() throws {
        let (repositorio, sessao, _) = try ambiente()
        let modelo = ModeloDeOcorrencias(repositorio: repositorio, sessao: sessao)
        modelo.carregar()
        XCTAssertTrue(modelo.gestao)
        let id = modelo.abrirFormulario()
        try modelo.registrar(categoria: .faltaEnergiaAgua, descricao: "Queda de energia na câmara fria", ocorridoEm: .now, lotes: [])
        XCTAssertThrowsError(try modelo.mudarSituacao(id.valor, para: .encerrada, conclusao: "Energia voltou"))
        try modelo.mudarSituacao(id.valor, para: .emInvestigacao)
        XCTAssertThrowsError(try modelo.mudarSituacao(id.valor, para: .encerrada, conclusao: "curta")) {
            XCTAssertEqual($0.localizedDescription, RegraDaOcorrencia.mensagem("OCORRENCIA_CONCLUSAO_OBRIGATORIA"))
        }
        try modelo.mudarSituacao(id.valor, para: .encerrada, conclusao: "Gerador acionado e lotes conferidos")
        let encerrada = try XCTUnwrap(modelo.ocorrencia(id.valor))
        XCTAssertEqual(encerrada.situacao, .encerrada)
        XCTAssertEqual(encerrada.encerradaPorNome, "Ana")
        let enviado = try corpo(fila(repositorio, .ocorrencia).last)
        XCTAssertEqual(enviado["situacao"] as? String, "ENCERRADA")
        XCTAssertEqual(enviado["conclusao"] as? String, "Gerador acionado e lotes conferidos")
        XCTAssertThrowsError(try modelo.acrescentarNota(id.valor, texto: "Depois"))
    }

    func testSnapshotTrazOcorrenciaEOCicloDaAcao() throws {
        let contexto = try contextoEmMemoria()
        let dados = try JSONSerialization.data(withJSONObject: [
            "unidades": [["id": "unit-a", "nome": "A", "segmento": "RESTAURANTE"]],
            "profissionais": [["id": "pessoa-a", "nome": "A", "perfil": "NUTRICIONISTA", "unidades": ["unit-a"]]],
            "registros": [
                "visita": [["id": "v1", "unidadeId": "unit-a", "versao": 1, "atualizadoEm": "2026-11-01T12:00:00Z",
                            "corpo": ["donoId": "pessoa-a", "iniciadaEmMillis": 1_793_000_000_000, "situacao": "ENCERRADA"]]],
                "nao_conformidade": [["id": "nc", "unidadeId": "unit-a", "versao": 3, "atualizadoEm": "2026-11-01T12:00:00Z",
                                      "corpo": ["visitaId": "v1", "descricao": "Ralo", "gravidade": "ALTA", "prazoIso": "2026-11-20",
                                                "responsavel": "Carlos", "abertaEmMillis": 1_793_000_000_000,
                                                "acaoCorretiva": "Trocar a tampa", "situacaoAcao": "EM_VERIFICACAO",
                                                "execucaoDescricao": "Trocada", "porQue": "Quebrou", "custoEstimadoCentavos": 5000]]],
                "ocorrencia": [["id": "oc", "unidadeId": "unit-a", "versao": 2, "atualizadoEm": "2026-11-01T12:00:00Z",
                                "corpo": ["categoria": "SUSPEITA_DTA", "descricao": "Dois clientes com mal-estar",
                                          "ocorridoEmMillis": 1_793_000_000_000, "registradoEmMillis": 1_793_000_100_000,
                                          "situacao": "EM_INVESTIGACAO", "lotesIds": [], "autorNome": "Equipe",
                                          "notas": [["texto": "Cliente contatado", "autorNome": "Ana", "emMillis": 1_793_000_200_000]]]]]
            ]
        ])
        try ImportadorDeSnapshot.aplicar(dados, em: contexto, profissionalId: "pessoa-a")
        let repositorio = Repositorio(contexto: contexto)
        let nc = try XCTUnwrap(repositorio.todasAsNaoConformidades(daUnidade: Id("unit-a")).first)
        XCTAssertEqual(nc.situacaoAcao, .emVerificacao)
        XCTAssertEqual(nc.acaoCorretiva, "Trocar a tampa")
        XCTAssertEqual(nc.custoEstimadoCentavos, 5000)
        let ocorrencia = try XCTUnwrap(repositorio.ocorrencias(daUnidade: Id("unit-a")).first)
        XCTAssertEqual(ocorrencia.categoria, .suspeitaDta)
        XCTAssertEqual(ocorrencia.situacao, .emInvestigacao)
        XCTAssertEqual(ocorrencia.notas.map(\.texto), ["Cliente contatado"])
        XCTAssertFalse(ocorrencia.pendente)
    }

    // MARK: - Modelos de visita

    func testModeloSalvaRascunhoPublicaEArquiva() throws {
        let (repositorio, sessao, _) = try ambiente()
        var rascunho = RascunhoDeRoteiro.novo()
        rascunho.nome = "Visita mensal"
        rascunho.itens = [RascunhoDeItem(bloco: "Higienização", titulo: "Piso limpo")]
        guard case let .salvo(salvo) = repositorio.salvarModelo(rascunho, publicar: false, unidadeId: sessao.unidadeAtual,
                                                                 autoria: sessao.autoria()) else { return XCTFail("rascunho não salvo") }
        XCTAssertEqual(salvo.situacao, .rascunho)
        XCTAssertTrue(repositorio.modeloAguardaEnvio(salvo.id))
        XCTAssertEqual(fila(repositorio, .roteiro).first?.tipo, .criacao)
        XCTAssertEqual(try corpo(fila(repositorio, .roteiro).first)["situacao"] as? String, "rascunho")

        XCTAssertEqual(repositorio.mudarSituacaoDoModelo(salvo.id, para: .arquivado, unidadeId: sessao.unidadeAtual, autoria: sessao.autoria()),
                       .invalido(["Um modelo rascunho não pode passar para arquivado."]))
        guard case .salvo = repositorio.mudarSituacaoDoModelo(salvo.id, para: .publicado, unidadeId: sessao.unidadeAtual,
                                                              autoria: sessao.autoria()) else { return XCTFail("não publicou") }
        XCTAssertEqual(repositorio.todosOsModelos().first { $0.id == salvo.id }?.situacao, .publicado)
        XCTAssertEqual(repositorio.salvarModelo(.editar(try XCTUnwrap(repositorio.todosOsModelos().first { $0.id == salvo.id })),
                                                publicar: false, unidadeId: sessao.unidadeAtual, autoria: sessao.autoria()),
                       .invalido(["Modelo publicado não muda. Crie uma nova versão para alterar os itens."]))
    }

    func testCozinhaNaoGereModelos() throws {
        let (repositorio, sessao, _) = try ambiente(perfil: .equipeCozinha)
        XCTAssertFalse(repositorio.podeGerirModelos(unidadeId: sessao.unidadeAtual, autoria: sessao.autoria()))
        XCTAssertEqual(repositorio.salvarModelo(.novo(), publicar: false, unidadeId: sessao.unidadeAtual, autoria: sessao.autoria()),
                       .semPermissao)
        XCTAssertTrue(repositorio.todosOsModelos().contains { $0.id.valor == RoteiroRdc216.id })
    }

    // MARK: - Barra por perfil e Mais

    func testAbasPorPerfilComoNoAndroid() {
        XCTAssertEqual(Rota.abas(de: .responsavelTecnica).map(\.titulo), ["Início", "Agenda", "Visitas", "Ações", "Mais"])
        XCTAssertEqual(Rota.abas(de: .nutricionista).map(\.aba), Rota.abasDeCampo.map(\.aba))
        XCTAssertEqual(Rota.abas(de: .equipeCozinha).map(\.titulo), ["Início", "Produção", "Validades", "Temperaturas", "Mais"])
        XCTAssertEqual(Rota.abas(de: .cliente).map(\.aba), Rota.abasDaCozinha.map(\.aba))
        XCTAssertEqual(Rota.abasDaPrevia.map(\.titulo), ["Início", "Produção", "Validades", "Temperaturas", "Visitas"])
    }

    func testAreaSemAbaAbreEmMaisEOsLinksSeguemOPerfil() {
        let campo = Rota()
        campo.definirAbas(Rota.abasDeCampo.map(\.aba))
        campo.aba = .validades
        XCTAssertEqual(campo.aba, .mais)
        XCTAssertEqual(campo.pilha, [.validades])
        campo.abrir(URL(string: "https://app.bopra.com.br/l/lote-1")!)
        XCTAssertEqual(campo.aba, .mais)
        XCTAssertEqual(campo.pilha, [.rastreio(Id("lote-1"))])
        campo.abrir(URL(string: "saniflow://plano-de-acao?atrasadas=true")!)
        XCTAssertEqual(campo.aba, .acoes)
        XCTAssertEqual(campo.pilha, [.planoDeAcao(soAtrasadas: true)])
        campo.abrir(URL(string: "saniflow://agenda")!)
        XCTAssertEqual(campo.aba, .agenda)
        XCTAssertTrue(campo.pilha.isEmpty)

        let cozinha = Rota()
        cozinha.definirAbas(Rota.abasDaCozinha.map(\.aba))
        cozinha.abrir(URL(string: "saniflow://checklist/visita-1")!)
        XCTAssertEqual(cozinha.aba, .mais)
        XCTAssertEqual(cozinha.pilha, [.checklist(Id("visita-1"))])
        cozinha.abrir(URL(string: "bopra://plano-de-acao")!)
        XCTAssertEqual(cozinha.pilha, [.planoDeAcao(soAtrasadas: false)])
        cozinha.abrir(URL(string: "saniflow://ocorrencias")!)
        XCTAssertEqual(cozinha.aba, .mais)
        XCTAssertEqual(cozinha.pilha, [.ocorrencias])
        cozinha.abrir(URL(string: "saniflow://validades")!)
        XCTAssertEqual(cozinha.aba, .validades)
        XCTAssertTrue(cozinha.pilha.isEmpty)
    }

    func testTrocaDePerfilLevaAPilhaDaAbaQueSumiuParaMais() {
        let rota = Rota()
        rota.abrir(URL(string: "saniflow://checklist/visita-1")!)
        XCTAssertEqual(rota.aba, .visitas)
        rota.definirAbas(Rota.abasDaCozinha.map(\.aba))
        XCTAssertEqual(rota.aba, .mais)
        XCTAssertEqual(rota.pilha, [.checklist(Id("visita-1"))])
        rota.aba = .producao
        rota.definirAbas(Rota.abasDeCampo.map(\.aba))
        XCTAssertEqual(rota.aba, .mais)
        XCTAssertEqual(rota.pilha, [.producao])
    }

    func testMaisMostraSoOQueOPerfilUsaEOQueTemTela() {
        let rt = EntradaDeMais.catalogo(perfil: .responsavelTecnica, resumo: ResumoDeMais(acoesAbertas: 3, acoesAtrasadas: 1))
        XCTAssertEqual(rt.prefix(3).map(\.id), ["producao", "validades", "temperaturas"])
        XCTAssertTrue(rt.contains { $0.id == "modelos" })
        XCTAssertEqual(rt.first { $0.id == "planoDeAcao" }?.detalhe, "3 em aberto · 1 atrasada")

        let cozinha = EntradaDeMais.catalogo(perfil: .equipeCozinha, resumo: ResumoDeMais())
        XCTAssertFalse(cozinha.contains { ["producao", "validades", "temperaturas", "modelos", "fichas"].contains($0.id) })
        XCTAssertTrue(cozinha.contains { $0.id == "planoDeAcao" })
        XCTAssertTrue(cozinha.contains { $0.id == "ocorrencias" })
        XCTAssertEqual(cozinha.first { $0.id == "planoDeAcao" }?.detalhe, "Nenhuma ação em aberto")

        let cliente = EntradaDeMais.catalogo(perfil: .cliente, resumo: ResumoDeMais())
        XCTAssertFalse(cliente.contains { $0.id == "impressoras" })
        XCTAssertEqual(cliente.first { $0.id == "ocorrencias" }?.detalhe, "Reclamações e incidentes da unidade")
        XCTAssertEqual(Set(rt.map(\.id)).count, rt.count, "ids repetidos viram identificadores de acessibilidade repetidos")
        XCTAssertTrue(rt.contains { $0.id == "recolhimento" })
        XCTAssertTrue(cozinha.contains { $0.id == "equipamentos" })
        XCTAssertFalse(cozinha.contains { $0.id == "recolhimento" }, "recolhimento é da gestão")
    }
}
