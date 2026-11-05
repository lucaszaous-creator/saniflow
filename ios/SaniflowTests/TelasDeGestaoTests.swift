import XCTest
import SwiftData
import UIKit
@testable import Saniflow
import SaniflowKit

/// Telas de gestão: o que elas leem e gravam no banco local, a cópia da rede
/// guardada no aparelho e quem vê cada entrada da tela Mais.
@MainActor
final class TelasDeGestaoTests: XCTestCase {

    private var suites: [String] = []
    /// O `ModelContext` não segura o contêiner: sem guardar o banco aqui, ele é
    /// liberado ao fim de `preparar` e a primeira leitura derruba o teste.
    private var bancos: [ModelContainer] = []

    override func tearDown() {
        for suite in suites { UserDefaults(suiteName: suite)?.removePersistentDomain(forName: suite) }
        suites = []
        bancos = []
        super.tearDown()
    }

    /// Banco em memória com a demonstração plantada e a sessão de quem pediu.
    private func preparar(perfil: Perfil = .responsavelTecnica) throws -> (ModelContext, Sessao) {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao")
        bancos.append(banco)
        let contexto = banco.mainContext
        Semente.plantar(em: contexto)
        let suite = "teste-gestao-" + UUID().uuidString
        suites.append(suite)
        let sessao = Sessao(armazenamento: try XCTUnwrap(UserDefaults(suiteName: suite)))
        let pessoa = perfil == .responsavelTecnica ? Semente.profissional : Id("prof-cozinha")
        sessao.entrar(profissionalId: pessoa, nome: "Teste", registroProfissional: nil, perfil: perfil, emDemonstracao: true)
        sessao.escolherUnidade(Semente.unidade, nome: "Vila Nova")
        return (contexto, sessao)
    }

    // MARK: - Equipamentos

    func testValidacaoDoEquipamentoIgualAoAndroid() {
        XCTAssertEqual(Repositorio.erroNoEquipamento(nome: " a ", minimo: 0, maximo: 5, turnos: [.manha]), "Informe o nome do equipamento.")
        XCTAssertEqual(Repositorio.erroNoEquipamento(nome: "Câmara", minimo: nil, maximo: 5, turnos: [.manha]),
                       "Informe o mínimo e o máximo da faixa, em °C.")
        XCTAssertEqual(Repositorio.erroNoEquipamento(nome: "Câmara", minimo: 6, maximo: 5, turnos: [.manha]),
                       "Informe uma faixa válida, com mínimo menor ou igual ao máximo.")
        XCTAssertEqual(Repositorio.erroNoEquipamento(nome: "Câmara", minimo: -101, maximo: 5, turnos: [.manha]),
                       "Informe uma faixa válida, com mínimo menor ou igual ao máximo.")
        XCTAssertEqual(Repositorio.erroNoEquipamento(nome: "Câmara", minimo: 0, maximo: 5, turnos: []),
                       "Selecione ao menos um turno obrigatório.")
        XCTAssertNil(Repositorio.erroNoEquipamento(nome: "Câmara fria 02", minimo: 0, maximo: 5, turnos: [.manha, .noite]))
    }

    func testGestaoCadastraEquipamentoComFilaNoContratoECozinhaNao() throws {
        let (contexto, sessao) = try preparar()
        let repositorio = Repositorio(contexto: contexto, sessao: sessao)
        let resultado = repositorio.salvarEquipamento(id: nil, unidadeId: Semente.unidade, nome: "  Câmara de peixes ",
                                                      minimo: -2, maximo: 2, turnos: [.noite, .manha], ativo: true,
                                                      autoria: sessao.autoria())
        guard case let .salvo(novo) = resultado else { return XCTFail("esperava salvo, veio \(resultado)") }
        XCTAssertEqual(novo.nome, "Câmara de peixes")
        XCTAssertEqual(repositorio.equipamento(novo.id)?.faixa.minimo, -2)
        let chave = novo.id.valor
        let pendente = try XCTUnwrap(contexto.fetch(FetchDescriptor<AlteracaoPendenteLocal>(predicate: #Predicate { $0.registroId == chave })).first)
        XCTAssertEqual(pendente.entidade, Entidade.equipamento.rawValue)
        let corpo = try CorpoDeSincronizacao.preparar(pendente.corpo, entidade: .equipamento)
        let b = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(corpo.utf8)) as? [String: Any])
        XCTAssertEqual(b["minimo"] as? Double, -2)
        XCTAssertEqual(b["maximo"] as? Double, 2)
        XCTAssertEqual(Set(b["turnos"] as? [String] ?? []), ["MANHA", "NOITE"])

        // Inativar mantém o equipamento na lista da gestão e o tira da tela de temperaturas.
        _ = repositorio.salvarEquipamento(id: novo.id, unidadeId: Semente.unidade, nome: "Câmara de peixes",
                                          minimo: -2, maximo: 2, turnos: [.manha], ativo: false, autoria: sessao.autoria())
        XCTAssertTrue(repositorio.equipamentosDaGestao(daUnidade: Semente.unidade).contains { $0.id == novo.id && !$0.ativo })
        XCTAssertFalse(repositorio.equipamentos(daUnidade: Semente.unidade).contains { $0.id == novo.id })

        let (contextoDaCozinha, cozinha) = try preparar(perfil: .equipeCozinha)
        let recusa = Repositorio(contexto: contextoDaCozinha, sessao: cozinha)
            .salvarEquipamento(id: nil, unidadeId: Semente.unidade, nome: "Freezer 03", minimo: -22, maximo: -18,
                               turnos: [.manha], ativo: true, autoria: cozinha.autoria())
        XCTAssertEqual(recusa, .semPermissao)
    }

    // MARK: - Recolhimento

    func testFichasAntigasDoMesmoNomeLigamAoProdutoDaVersaoNova() {
        let fichas = Repositorio.fichasNoRecall(fichas: [
            (id: "f2", unidadeId: "u1", nome: "Molho branco", versao: 2, insumoIds: ["i3"]),
            (id: "f1", unidadeId: "u1", nome: "Molho  Branco", versao: 1, insumoIds: ["i1", "i3"]),
            (id: "f9", unidadeId: "u2", nome: "Molho branco", versao: 1, insumoIds: ["i1"]),
            (id: "f5", unidadeId: "u1", nome: "Base de testes", versao: 1, insumoIds: ["i1"])
        ], produtoDaFicha: ["f2": "p1"])
        XCTAssertEqual(fichas.map(\.produtoId), ["p1", "p1", nil, nil])
        XCTAssertEqual(Repositorio.codigoDoMotivo("descartePorAvaria"), "DESCARTE_AVARIA")
        XCTAssertEqual(Repositorio.codigoDoMotivo("recolhimento"), Recall.motivo)
        XCTAssertNil(Repositorio.codigoDoMotivo(" "))
    }

    func testRecolhimentoAchaOLoteDoInsumoEDaBaixaComMotivoNoContrato() throws {
        let (contexto, sessao) = try preparar()
        let repositorio = Repositorio(contexto: contexto, sessao: sessao)
        let dados = repositorio.dadosDoRecolhimento()
        XCTAssertTrue(Recall.insumosRastreaveis(fichas: dados.fichas, insumos: dados.insumos).contains("Leite integral"))
        let atingidos = Recall.porInsumo("leite integral", de: nil, ate: nil, lotes: dados.lotes, fichas: dados.fichas,
                                         insumos: dados.insumos, hoje: DataCivil(.now))
        XCTAssertEqual(atingidos.map(\.lote.id), ["lote-pure"])
        XCTAssertEqual(atingidos.first?.fichas, ["Purê de batata rústico · v3"])

        let observacao = Recall.observacaoDaBaixa(referencia: "R-1", insumo: "Leite integral", fornecedor: nil, motivo: "Fabricante recolheu o lote")
        let feito = repositorio.recolher(atingidos.map(\.lote), observacao: observacao, autoria: sessao.autoria())
        XCTAssertEqual(feito.recolhidos.map(\.id), ["lote-pure"])
        XCTAssertTrue(feito.falhas.isEmpty)
        let lote = try XCTUnwrap(repositorio.lote(Id("lote-pure")))
        XCTAssertEqual(lote.baixa?.motivo, .recolhimento)
        XCTAssertEqual(lote.baixa?.observacao, observacao)
        let pendentes = try contexto.fetch(FetchDescriptor<AlteracaoPendenteLocal>(predicate: #Predicate { $0.registroId == "lote-pure" }))
        XCTAssertTrue(pendentes.contains { $0.entidade == Entidade.lote.rawValue && $0.corpo.contains("\"RECOLHIMENTO\"") },
                      pendentes.map(\.corpo).joined(separator: "\n"))

        // Recolhido não volta a ser selecionável, e repetir não grava de novo.
        let depois = repositorio.dadosDoRecolhimento()
        let deNovo = Recall.porInsumo("leite integral", de: nil, ate: nil, lotes: depois.lotes, fichas: depois.fichas,
                                      insumos: depois.insumos, hoje: DataCivil(.now))
        XCTAssertEqual(deNovo.first?.situacao, .recolhido)
        XCTAssertEqual(repositorio.recolher(deNovo.map(\.lote), observacao: observacao, autoria: sessao.autoria()).falhas.count, 1)
    }

    func testRelatorioDoRecolhimentoListaRecolhidosFalhasEForaDeUso() throws {
        let dia = try XCTUnwrap(DataCivil(iso: "2026-10-26"))
        func atingido(_ codigo: String, _ situacao: SituacaoNoRecall) -> LoteAtingido {
            LoteAtingido(lote: LoteNoRecall(id: codigo, unidadeId: "u1", nomeDaUnidade: "Cozinha Central", produtoId: "p1",
                                            nomeDoProduto: "Molho branco", codigo: codigo, manipuladoEm: dia, venceEm: dia.somandoDias(4)),
                         situacao: situacao, fichas: ["Molho branco · v1"])
        }
        let relatorio = RelatorioDeRecolhimento(
            referencia: "R-20261028-1430", insumo: " Leite integral ", fornecedor: "Laticínios Serra Azul", loteDoFornecedor: " ",
            periodo: "de 28/09/2026 até hoje", decididoPor: "Ana", registroProfissional: "CRN-3 12345", decididoEm: "28/10/2026 14:30",
            motivo: "Fabricante recolheu o lote 4471", recolhidos: [atingido("L-1", .ativo)], falhas: [atingido("L-2", .vencido)],
            naoMarcados: [], foraDeUso: [atingido("L-3", .baixado)])
        let texto = relatorio.texto
        XCTAssertTrue(texto.hasPrefix("Recolhimento R-20261028-1430\nInsumo: Leite integral\nFornecedor: Laticínios Serra Azul\n"), texto)
        XCTAssertTrue(texto.contains("1 lote recolhido:\n• L-1 · Molho branco · Cozinha Central · produzido 26/10/2026 · validade 30/10/2026"))
        XCTAssertTrue(texto.contains("Não gravados neste aparelho (refaça a baixa):\n• L-2"))
        XCTAssertTrue(texto.contains("Já fora de uso antes do recolhimento:\n• L-3 · Molho branco · Cozinha Central · produzido 26/10/2026 · validade 30/10/2026 · baixado"))
        XCTAssertFalse(texto.contains("deixados de fora"))
        XCTAssertTrue(texto.contains("Decidido por Ana (CRN-3 12345) em 28/10/2026 14:30"))
    }

    func testJanelaDoRecolhimentoComecaUmaSemanaAntesDoLoteDeOrigem() throws {
        let hoje = try XCTUnwrap(DataCivil(iso: "2026-11-05"))
        XCTAssertEqual(JanelaDoRecolhimento.inicio(janela: .trinta, desdeOLote: nil, hoje: hoje)?.iso, "2026-10-06")
        XCTAssertNil(JanelaDoRecolhimento.inicio(janela: .tudo, desdeOLote: nil, hoje: hoje))
        XCTAssertEqual(JanelaDoRecolhimento.inicio(janela: .tudo, desdeOLote: DataCivil(iso: "2026-10-20"), hoje: hoje)?.iso, "2026-10-20")
    }

    // MARK: - Insumos e alérgenos

    func testMatrizDaDemonstracaoMarcaLeiteNoPure() throws {
        let (contexto, sessao) = try preparar()
        let repositorio = Repositorio(contexto: contexto, sessao: sessao)
        let matriz = repositorio.matrizDeAlergenos(daUnidade: Semente.unidade)
        let pure = try XCTUnwrap(matriz.linhas.first { $0.nome == "Purê de batata rústico" })
        XCTAssertEqual(pure.marca("LEITE"), .contem)
        XCTAssertFalse(matriz.sem(["LEITE"]).contains(pure))
        let insumos = repositorio.listaDeInsumos(daUnidade: Semente.unidade)
        XCTAssertEqual(insumos.map(\.nome), insumos.map(\.nome).sorted { Recall.chave($0) < Recall.chave($1) })
    }

    // MARK: - Cópia local e entradas

    func testCopiaLocalPorContaVoltaIgualENaoVazaParaOutraConta() throws {
        let raiz = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: raiz) }
        var daA = CopiasDeGestao.fornecedores(escopo: BancoLocal.escopo(daConta: "a")); daA.raiz = raiz
        var daB = CopiasDeGestao.fornecedores(escopo: BancoLocal.escopo(daConta: "b")); daB.raiz = raiz
        let lista = [Fornecedor(id: "f1", nome: "Serra Azul", documentos: [.init(tipo: "Alvará", validade: "2026-12-01")])]
        let quando = Date(timeIntervalSince1970: 1_790_000_000)
        try daA.guardar(lista, em: quando)
        XCTAssertEqual(daA.ler()?.dados, lista)
        XCTAssertEqual(daA.ler()?.atualizadaEm, quando)
        XCTAssertNil(daB.ler())
        XCTAssertNotEqual(daA.arquivo, daB.arquivo)
    }

    func testSementeDeGestaoDaManutencaoEFornecedoresParaADemonstracao() throws {
        let raiz = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: raiz) }
        let (contexto, _) = try preparar()
        SementeDeGestao.plantar(em: contexto, escopo: "demonstracao", raiz: raiz)
        var manutencao = CopiasDeGestao.manutencao(escopo: "demonstracao"); manutencao.raiz = raiz
        var fornecedores = CopiasDeGestao.fornecedores(escopo: "demonstracao"); fornecedores.raiz = raiz
        let dados = try XCTUnwrap(manutencao.ler()?.dados)
        let pendencias = dados.pendencias(daUnidade: Semente.unidade.valor, hoje: DataCivil(.now))
        XCTAssertEqual(pendencias.first?.tipo, .chamadoUrgente)
        XCTAssertTrue(pendencias.contains { $0.tipo == .preventivaAtrasada })
        XCTAssertEqual(dados.chamados.first?.equipamentoNome, "Câmara fria")
        XCTAssertEqual(fornecedores.ler()?.dados.count, 3)
        var mural = CopiasDeGestao.mural(escopo: "demonstracao"); mural.raiz = raiz
        let avisos = try XCTUnwrap(mural.ler()?.dados)
        XCTAssertTrue(avisos.gestao)
        XCTAssertEqual(avisos.ordenados.first?.id, "aviso-higiene-maos")
    }

    func testEntradasDeGestaoSeguemOsPerfisDoAndroid() {
        XCTAssertEqual(Set(EntradasDeGestao.todas.map(\.destino)), Set(EntradaDeGestao.Destino.allCases))
        let gestao = Set(EntradasDeGestao.para(.responsavelTecnica).map(\.destino))
        XCTAssertEqual(gestao, Set(EntradaDeGestao.Destino.allCases))
        XCTAssertEqual(Set(EntradasDeGestao.para(.nutricionista).map(\.destino)), gestao)
        let cozinha = Set(EntradasDeGestao.para(.equipeCozinha).map(\.destino))
        XCTAssertEqual(cozinha, [.equipamentos, .fornecedores, .alergenos, .mural, .legislacao, .treinamentos])
        // Plano APPCC e Manual e POPs são da gestão (docs/perfis.md); o cliente não faz curso.
        XCTAssertEqual(Set(EntradasDeGestao.para(.cliente).map(\.destino)), cozinha.subtracting([.treinamentos]))
        for entrada in EntradasDeGestao.todas {
            XCTAssertFalse(entrada.titulo.isEmpty)
            XCTAssertFalse(entrada.subtitulo.isEmpty)
            XCTAssertNotNil(UIImage(systemName: entrada.simbolo), entrada.simbolo)
        }
    }

    func testCatalogoDeLegislacaoVemNoPacoteDoAplicativo() throws {
        // project.yml empacota site/portal/dados/legislacao.json; sem ele a tela abre em erro.
        let url = try XCTUnwrap(Bundle.main.url(forResource: "legislacao", withExtension: "json"))
        let catalogo = try Legislacao.decodificar(Data(contentsOf: url))
        XCTAssertFalse(catalogo.normas.isEmpty)
    }

    // MARK: - Plano APPCC, Manual e POPs, Treinamentos

    func testCatalogosDoPortalVemNoPacoteDoAplicativo() throws {
        // project.yml empacota appcc.json, boas-praticas.json e treinamentos.json; sem eles as telas abrem em erro.
        XCTAssertEqual(try CatalogosEmpacotados.appcc().etapas.count, 16)
        XCTAssertEqual(try CatalogosEmpacotados.boasPraticas().pops.count, 4)
        XCTAssertFalse(try CatalogosEmpacotados.treinamentos().cursos.isEmpty)
    }

    func testPlanoAppccDaDemonstracaoSaiDoCadastroLocal() throws {
        let (contexto, sessao) = try preparar()
        let plano = Repositorio(contexto: contexto, sessao: sessao)
            .planoAppcc(daUnidade: Semente.unidade, nome: "Vila Nova", catalogo: try CatalogosEmpacotados.appcc())
        XCTAssertEqual(plano.unidade.nome, "Vila Nova")
        XCTAssertNotNil(plano.normaSp, "a unidade da demonstração é de São Paulo")
        XCTAssertTrue(plano.produtos.contains { $0.nome == "Purê de batata rústico" })
        XCTAssertFalse(plano.pccs.isEmpty)
        XCTAssertFalse(plano.pendencias.contains { $0.codigo == "SEM_FICHAS" })
        XCTAssertTrue(plano.etapas.contains { $0.monitoramento.noBopra.contains("Câmara fria") })
        // Determinístico: abrir de novo dá o mesmo plano.
        XCTAssertEqual(plano.impressao, Repositorio(contexto: contexto, sessao: sessao)
            .planoAppcc(daUnidade: Semente.unidade, nome: "Vila Nova", catalogo: try CatalogosEmpacotados.appcc()).impressao)
    }

    func testManualDaDemonstracaoUsaCapitalPaulistaLaudosEFornecedores() throws {
        let (contexto, sessao) = try preparar()
        let fornecedores = [Fornecedor(id: "f1", nome: "Laticínios Serra Azul", categorias: ["Laticínios"],
                                       documentos: [.init(tipo: "Licença sanitária", validade: "2020-01-01")])]
        let manual = Repositorio(contexto: contexto, sessao: sessao).manualDeBoasPraticas(
            daUnidade: Semente.unidade, nome: "Vila Nova", catalogo: try CatalogosEmpacotados.boasPraticas(),
            fornecedores: fornecedores, responsavel: EntradaBoasPraticas.Responsavel(nome: "Ana Paula Ribeiro", registro: "CRN-3 12345"))
        XCTAssertEqual(manual.documentos.count, 5)
        XCTAssertEqual(manual.pops.map(\.numero), [1, 2, 3, 4])
        XCTAssertTrue(manual.normas.contains { $0.id == "SMS2619" }, "a Vila Nova fica na capital")
        XCTAssertTrue(manual.pendencias.contains { $0.codigo == "FORNECEDOR_DOCUMENTO_VENCIDO" && $0.alvoId == "f1" })
        XCTAssertTrue(manual.pendencias.contains { $0.codigo == "SEM_PLANO_APPCC" })
        XCTAssertFalse(manual.pendencias.contains { $0.codigo == "SEM_LAUDO_AGUA" }, "o laudo de água da demonstração está em Documentos")
        XCTAssertFalse(manual.pendencias.contains { $0.codigo == "RT_SEM_NOME" })
        let tabela = manual.manual?.secoes.flatMap { $0.tabela?.linhas ?? [] } ?? []
        XCTAssertTrue(tabela.contains { $0.first == "Câmara fria" })
    }

    func testTentativaGuardadaSemRedeEntraUmaVezESaiDepoisDeEnviada() throws {
        let raiz = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: raiz) }
        var local = CopiasDeGestao.treinamentos(escopo: BancoLocal.escopo(daConta: "a")); local.raiz = raiz
        XCTAssertEqual(local.estado(), TreinamentosNoAparelho())
        let tentativa = TentativaPendente(id: UUID().uuidString.lowercased(), cursoId: "higiene-das-maos", cursoVersao: 1,
                                          respostas: ["hm-q1": 1], respondidaEm: "2026-11-05T12:00:00Z")
        try local.guardar(local.estado().comPendente(tentativa))
        try local.guardar(local.estado().comPendente(tentativa))
        XCTAssertEqual(local.estado().pendentes, [tentativa])
        try local.guardar(local.estado().semPendente(tentativa.id))
        XCTAssertTrue(local.estado().pendentes.isEmpty)

        XCTAssertTrue(ApiSaniflow.valeTentarDepois(URLError(.notConnectedToInternet)))
        XCTAssertTrue(ApiSaniflow.valeTentarDepois(ApiSaniflow.FalhaComMensagem(status: 503, mensagem: nil)))
        XCTAssertFalse(ApiSaniflow.valeTentarDepois(ApiSaniflow.FalhaComMensagem(status: 400, mensagem: "Responda todas as perguntas antes de enviar.")))
    }

    func testSementeDeGestaoTrazASituacaoDosTreinamentos() throws {
        let raiz = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: raiz) }
        let (contexto, _) = try preparar()
        SementeDeGestao.plantar(em: contexto, escopo: "demonstracao", raiz: raiz)
        var local = CopiasDeGestao.treinamentos(escopo: "demonstracao"); local.raiz = raiz
        let meus = try XCTUnwrap(local.estado().ultima)
        let catalogo = try CatalogosEmpacotados.treinamentos()
        for situacao in meus.situacoes {
            XCTAssertNotNil(catalogo.curso(situacao.cursoId), "\(situacao.cursoId) não está no catálogo de cursos")
        }
        XCTAssertEqual(Treinamentos.pedemAcao(meus, hoje: DataCivil(.now)), 2)
    }

    func testNumeroDoFormularioAceitaVirgulaESinalTipografico() {
        XCTAssertEqual(FormatoDeGestao.numero("−18,5"), -18.5)
        XCTAssertEqual(FormatoDeGestao.numero(" 0,3 "), 0.3)
        XCTAssertNil(FormatoDeGestao.numero(""))
        XCTAssertNil(FormatoDeGestao.numero("abc"))
        XCTAssertEqual(FormatoDeGestao.campo(-18), "-18")
        XCTAssertEqual(FormatoDeGestao.campo(2.5), "2,5")
        XCTAssertEqual(FormatoDeGestao.campo(nil), "")
    }

    func testDataEHoraDoServidorViramTextoLegivel() {
        XCTAssertFalse(FormatoDeGestao.quando(iso: "2026-10-28T14:05:00Z").isEmpty)
        XCTAssertFalse(FormatoDeGestao.quando(iso: "2026-10-28T14:05:00.123Z").isEmpty)
        XCTAssertEqual(FormatoDeGestao.quando(iso: "ontem"), "")
        XCTAssertEqual(FormatoDeGestao.dataBr("2026-11-05"), "05/11/2026")
        XCTAssertEqual(FormatoDeGestao.dataBr(nil), "—")
    }

    func testFraseDeFalhaUsaAFraseDoServidorOuODaRede() {
        XCTAssertEqual(ApiSaniflow.fraseDeFalha(ApiSaniflow.FalhaComMensagem(status: 400, mensagem: "Descreva o problema."), semRede: "x"),
                       "Descreva o problema.")
        XCTAssertEqual(ApiSaniflow.fraseDeFalha(ApiSaniflow.FalhaComMensagem(status: 409, mensagem: nil), semRede: "x"),
                       "Outra pessoa alterou este registro. Recarregue antes de salvar.")
        XCTAssertEqual(ApiSaniflow.fraseDeFalha(URLError(.notConnectedToInternet), semRede: "Sem conexão."), "Sem conexão.")
    }
}
