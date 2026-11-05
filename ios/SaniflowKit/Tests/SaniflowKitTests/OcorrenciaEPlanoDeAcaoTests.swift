import XCTest
@testable import SaniflowKit

/// Casos compartilhados com o núcleo Kotlin e a API: o iPhone lê os mesmos
/// arquivos de `core/src/test/resources`, então uma regra que mudar só de um
/// lado quebra aqui também.
final class OcorrenciaEPlanoDeAcaoTests: XCTestCase {

    private func casos(_ nome: String, file: StaticString = #filePath, line: UInt = #line) throws -> [String: Any] {
        // Tests/SaniflowKitTests/<arquivo> → raiz do repositório.
        let raiz = URL(fileURLWithPath: "\(#filePath)")
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let url = raiz.appendingPathComponent("core/src/test/resources/\(nome)")
        let dados = try Data(contentsOf: url)
        return try XCTUnwrap(JSONSerialization.jsonObject(with: dados) as? [String: Any], file: file, line: line)
    }

    // MARK: - Ocorrências

    func testRegistroSegueOsCasosCompartilhados() throws {
        let raiz = try casos("ocorrencias-casos.json")
        let agora = try XCTUnwrap((raiz["agoraMillis"] as? NSNumber)?.int64Value)
        for caso in try XCTUnwrap(raiz["registros"] as? [[String: Any]]) {
            let motivo = RegraDaOcorrencia.erroNoRegistro(
                categoria: caso["categoria"] as? String,
                descricao: caso["descricao"] as? String ?? "",
                ocorridoEmMillis: (caso["ocorridoEmMillis"] as? NSNumber)?.int64Value ?? 0,
                agoraMillis: agora,
                lotes: caso["lotes"] as? [String] ?? []
            )
            XCTAssertEqual(motivo, caso["motivo"] as? String, caso["nome"] as? String ?? "")
        }
    }

    func testTransicoesEProximasSeguemOsCasos() throws {
        let raiz = try casos("ocorrencias-casos.json")
        for caso in try XCTUnwrap(raiz["transicoes"] as? [[String: Any]]) {
            let antes = try XCTUnwrap(SituacaoDaOcorrencia(rawValue: caso["antes"] as? String ?? ""))
            let depois = try XCTUnwrap(SituacaoDaOcorrencia(rawValue: caso["depois"] as? String ?? ""))
            XCTAssertEqual(
                RegraDaOcorrencia.erroNaMudanca(antes: antes, depois: depois, gestao: caso["gestao"] as? Bool ?? false,
                                                conclusao: caso["conclusao"] as? String),
                caso["motivo"] as? String, "\(antes) → \(depois)"
            )
        }
        for caso in try XCTUnwrap(raiz["proximas"] as? [[String: Any]]) {
            let atual = try XCTUnwrap(SituacaoDaOcorrencia(rawValue: caso["atual"] as? String ?? ""))
            XCTAssertEqual(
                RegraDaOcorrencia.proximas(atual, gestao: caso["gestao"] as? Bool ?? false).map(\.rawValue),
                caso["situacoes"] as? [String]
            )
        }
    }

    func testCategoriasEMensagensSaoAsMesmasDoPortal() throws {
        let raiz = try casos("ocorrencias-casos.json")
        let categorias = try XCTUnwrap(raiz["categorias"] as? [String: String])
        XCTAssertEqual(categorias.count, CategoriaDeOcorrencia.allCases.count)
        for categoria in CategoriaDeOcorrencia.allCases {
            XCTAssertEqual(categorias[categoria.rawValue], categoria.rotulo)
        }
        for (motivo, frase) in try XCTUnwrap(raiz["mensagens"] as? [String: String]) {
            XCTAssertEqual(RegraDaOcorrencia.mensagem(motivo), frase, motivo)
        }
        XCTAssertTrue(CategoriaDeOcorrencia.suspeitaDta.grave)
        XCTAssertFalse(CategoriaDeOcorrencia.outro.grave)
    }

    func testNotaVaziaNaoValeENotaDoServidorViraLinhaDoTempo() {
        XCTAssertFalse(RegraDaOcorrencia.notaValida("   "))
        XCTAssertTrue(RegraDaOcorrencia.notaValida("Lote descartado"))
        let notas = NotaDeOcorrencia.lista(de: [
            ["texto": "Cliente contatado", "autorNome": "Ana", "emMillis": 1_793_268_000_000],
            ["situacao": "EM_INVESTIGACAO", "autorNome": "Ana", "pendente": true],
            ["lotesIds": ["a"], "autorNome": "Ana"],
            ["acaoCorretiva": "Trocar o filtro"]
        ])
        XCTAssertEqual(notas.map(\.texto), ["Cliente contatado", nil, "Lotes envolvidos atualizados", "Ação corretiva definida: Trocar o filtro"])
        XCTAssertEqual(notas[1].situacao, .emInvestigacao)
        XCTAssertTrue(notas[1].pendente)
        XCTAssertEqual(notas[3].autorNome, "Equipe")
        XCTAssertNotNil(notas[0].em)
    }

    func testOcorrenciaSobeDepoisDoLoteEModeloComOsCadastros() {
        XCTAssertGreaterThan(Entidade.ocorrencia.ordemDeEnvio, Entidade.lote.ordemDeEnvio)
        XCTAssertEqual(Entidade.roteiro.ordemDeEnvio, Entidade.produto.ordemDeEnvio)
        let autoria = Autoria(profissionalId: Id("p"), nome: "Ana", em: Date(timeIntervalSince1970: 1))
        let duas = [1, 2].map { i in
            AlteracaoPendente(entidade: .roteiro, registroId: Id("r"), tipo: .atualizacao, corpo: "{\"v\":\(i)}",
                              criadaEm: Date(timeIntervalSince1970: TimeInterval(i)), autoria: autoria)
        }
        XCTAssertEqual(FilaDeSaida.colapsarCadastros(duas).map(\.corpo), ["{\"v\":2}"])
    }

    // MARK: - 5W2H e plano de ação

    func testCustoSegueOsCasosCompartilhados() throws {
        let raiz = try casos("acao-5w2h-casos.json")
        for caso in try XCTUnwrap(raiz["custo"] as? [[String: Any]]) {
            let centavos = try XCTUnwrap((caso["centavos"] as? NSNumber)?.int64Value)
            XCTAssertEqual(Acao5W2H.custo(centavos), caso["tela"] as? String)
            XCTAssertEqual(Acao5W2H.custoNoCsv(centavos), caso["csv"] as? String)
        }
        for caso in try XCTUnwrap(raiz["leitura"] as? [[String: Any]]) {
            let texto = caso["texto"] as? String ?? ""
            if caso["erro"] as? Bool == true {
                XCTAssertThrowsError(try Acao5W2H.lerCusto(texto), texto)
            } else {
                XCTAssertEqual(try Acao5W2H.lerCusto(texto), (caso["centavos"] as? NSNumber)?.int64Value, texto)
            }
        }
        let limites = try XCTUnwrap(raiz["limites"] as? [String: NSNumber])
        XCTAssertEqual(limites["porQue"]?.intValue, Acao5W2H.limitePorQue)
        XCTAssertEqual(limites["onde"]?.intValue, Acao5W2H.limiteOnde)
        XCTAssertEqual(limites["como"]?.intValue, Acao5W2H.limiteComo)
        XCTAssertEqual(limites["custoMaximoCentavos"]?.int64Value, Acao5W2H.custoMaximoCentavos)
    }

    func testProblemaDoDetalheEResumoNaOrdemDo5W2H() {
        XCTAssertNil(Acao5W2H.Detalhes(porQue: String(repeating: "a", count: 500)).problema())
        XCTAssertEqual(Acao5W2H.Detalhes(onde: String(repeating: "a", count: 201)).problema(), "O onde aceita até 200 caracteres.")
        XCTAssertEqual(Acao5W2H.Detalhes(porQue: "  ", onde: " Câmara 2 ").normalizado(), Acao5W2H.Detalhes(onde: "Câmara 2"))

        var nc = apontamento(prazo: 10)
        XCTAssertFalse(Acao5W2H.temDetalhes(nc))
        nc.acaoCorretiva = "Trocar a borracha"
        nc.como = "Pedir ao fornecedor"
        nc.custoEstimadoCentavos = 15090
        XCTAssertTrue(Acao5W2H.temDetalhes(nc))
        XCTAssertEqual(Acao5W2H.resumo(nc).map(\.rotulo), ["O quê", "Quem", "Quando", "Como", "Quanto"])
        XCTAssertEqual(Acao5W2H.resumo(nc).last?.valor, "R$ 150,90")
    }

    func testRegistroAntigoSemCicloEAcaoPendenteEFechadoEConcluido() throws {
        let antigo = #"{"id":{"valor":"nc"},"visitaId":{"valor":"v"},"descricao":"Ralo","gravidade":"alta","prazo":0,"responsavel":"Ana","anexos":[],"abertaEm":0}"#
        let decodificador = JSONDecoder()
        decodificador.dateDecodingStrategy = .millisecondsSince1970
        var nc = try decodificador.decode(NaoConformidade.self, from: Data(antigo.utf8))
        XCTAssertEqual(nc.situacaoAcao, .pendente)
        nc.situacaoDaAcao = .emVerificacao
        XCTAssertEqual(nc.situacaoAcao, .emVerificacao)
        nc.fechadaEm = Date(timeIntervalSince1970: 0)
        XCTAssertEqual(nc.situacaoAcao, .concluida)
        // O corpo de criação continua sem os campos do ciclo.
        let codificado = String(decoding: try JSONEncoder().encode(apontamento(prazo: 1)), as: UTF8.self)
        XCTAssertFalse(codificado.contains("situacaoDaAcao"))
    }

    func testFiltrosDoPlano() {
        let hoje = Date(timeIntervalSince1970: 1_793_000_000)
        let atrasada = apontamento(prazo: -2, hoje: hoje)
        var emVerificacao = apontamento(prazo: 5, hoje: hoje)
        emVerificacao.situacaoDaAcao = .emVerificacao
        var concluida = apontamento(prazo: -9, hoje: hoje)
        concluida.fechadaEm = hoje
        let todas = [concluida, emVerificacao, atrasada]

        func ids(_ filtro: FiltroDoPlano) -> [NaoConformidade] { todas.filter { filtro.aceita($0, hoje: hoje) } }
        XCTAssertEqual(ids(.abertas), [emVerificacao, atrasada])
        XCTAssertEqual(ids(.atrasadas), [atrasada])
        XCTAssertEqual(ids(.emVerificacao), [emVerificacao])
        XCTAssertEqual(ids(.concluidas), [concluida])
        XCTAssertEqual(ids(.todas).count, 3)
        XCTAssertEqual(FiltroDoPlano.ordenar(todas), [atrasada, emVerificacao, concluida])
        XCTAssertEqual(FiltroDoPlano.allCases.map(\.rotulo), ["Abertas", "Atrasadas", "Em verificação", "Concluídas", "Todas"])
    }

    private func apontamento(prazo dias: Int, hoje: Date = Date(timeIntervalSince1970: 1_793_000_000)) -> NaoConformidade {
        NaoConformidade(
            id: Id("nc-\(dias)"), visitaId: Id("v"), descricao: "Ralo sem tampa", gravidade: .alta,
            prazo: Calendar.brasileiro.date(byAdding: .day, value: dias, to: hoje) ?? hoje,
            responsavel: "Carlos", abertaEm: hoje
        )
    }

    // MARK: - Recuperação de senha

    func testValidacaoDaRecuperacao() {
        XCTAssertEqual(ValidacaoDeRecuperacao.validarEmail("  "), [.emailVazio])
        XCTAssertEqual(ValidacaoDeRecuperacao.validarEmail("ana@"), [.emailSemFormato])
        XCTAssertEqual(ValidacaoDeRecuperacao.validarEmail(" Ana@Bopra.com.br "), [])
        XCTAssertEqual(ValidacaoDeRecuperacao.validarNovaSenha("Curta1!", confirmacao: "Curta1!"), [.senhaCurta])
        XCTAssertEqual(ValidacaoDeRecuperacao.validarNovaSenha("semmaiuscula1!", confirmacao: "semmaiuscula1!"), [.senhaFraca])
        XCTAssertEqual(ValidacaoDeRecuperacao.validarNovaSenha("ComTudo123456!", confirmacao: "Outra"), [.confirmacaoDiferente])
        XCTAssertEqual(ValidacaoDeRecuperacao.validarNovaSenha("ComTudo123456!", confirmacao: "ComTudo123456!"), [])
        XCTAssertEqual(ErroDeRecuperacao.emailVazio.mensagem, ErroDeEntrada.emailVazio.mensagem)
        XCTAssertEqual(ErroDeRecuperacao.confirmacaoDiferente.campo, .confirmacao)
    }

    func testLinkDeRecuperacao() {
        let token = String(repeating: "a", count: 24)
        XCTAssertEqual(LinkDeRecuperacao.token(de: "https://bopra.com.br/redefinir-senha/#recovery_token=\(token)"), token)
        XCTAssertEqual(LinkDeRecuperacao.token(de: "https://bopra.com.br/redefinir-senha/?x=1#a=1&recovery_token=\(token)"), token)
        XCTAssertNil(LinkDeRecuperacao.token(de: "http://bopra.com.br/redefinir-senha/#recovery_token=\(token)"))
        XCTAssertNil(LinkDeRecuperacao.token(de: "https://bopra.com.br/outra/#recovery_token=\(token)"))
        XCTAssertNil(LinkDeRecuperacao.token(de: "https://bopra.com.br/redefinir-senha/#recovery_token=curto"))
    }

    // MARK: - Modelos de visita

    func testCorpoDoRoteiroNoFormatoDoContrato() throws {
        let roteiro = Roteiro(
            id: Id("r1"), nome: "Abertura", segmento: .alimentacaoEscolar, versao: 2,
            itens: [
                ItemDeRoteiro(id: Id("i2"), ordem: 2, bloco: "Câmara", titulo: "Temperatura", texto: "Leitura", tipo: .numero,
                              faixa: FaixaNumerica(minimo: 0, maximo: 5, unidade: "°C")),
                ItemDeRoteiro(id: Id("i1"), ordem: 1, bloco: "Geral", titulo: "Pia", texto: "Pia limpa", tipo: .simNao,
                              naoConformeQuandoSim: true)
            ],
            substituiVersao: Id("r0"), situacao: .rascunho
        )
        let corpo = CorpoDoRoteiro.dicionario(roteiro, unidadeId: Id("u"))
        XCTAssertEqual(corpo["segmento"] as? String, "ALIMENTACAO_ESCOLAR")
        XCTAssertEqual(corpo["situacao"] as? String, "rascunho")
        XCTAssertEqual(corpo["substituiVersao"] as? String, "r0")
        XCTAssertEqual(corpo["unidadeId"] as? String, "u")
        let itens = try XCTUnwrap(corpo["itens"] as? [[String: Any]])
        XCTAssertEqual(itens.map { $0["id"] as? String }, ["i1", "i2"])
        XCTAssertEqual(itens[0]["naoConformeQuando"] as? String, "sim")
        XCTAssertEqual(itens[0]["gravidadePadrao"] as? String, "MEDIA")
        XCTAssertNil(itens[0]["faixa"])
        XCTAssertEqual((itens[1]["faixa"] as? [String: Any])?["maximo"] as? Double, 5)
        // O texto passa pelo mesmo preparo da fila sem perder campo.
        let preparado = try CorpoDeSincronizacao.preparar(CorpoDoRoteiro.texto(roteiro), entidade: .roteiro)
        XCTAssertTrue(preparado.contains("\"naoConformeQuando\":\"sim\""))
    }

    func testRegrasDeGravacaoDoModelo() {
        let publicado = Roteiro(id: Id("p1"), nome: "Abertura", versao: 1,
                                itens: [ItemDeRoteiro(id: Id("i"), ordem: 1, bloco: "B", titulo: "T", texto: "T")],
                                situacao: .publicado)
        XCTAssertEqual(RegrasDeModelo.conferirGravacao(.editar(publicado), anterior: publicado, todos: [publicado]),
                       "Modelo publicado não muda. Crie uma nova versão para alterar os itens.")
        XCTAssertNil(RegrasDeModelo.conferirGravacao(.novaVersao(publicado), anterior: nil, todos: [publicado]))
        XCTAssertEqual(RegrasDeModelo.conferirGravacao(.novaVersao(publicado), anterior: nil, todos: []),
                       "A versão anterior não está disponível neste aparelho. Sincronize e tente novamente.")
        XCTAssertNil(RegrasDeModelo.conferirGravacao(.novo(), anterior: nil, todos: []))
        XCTAssertEqual(RegrasDeModelo.conferirMudanca(RoteiroRdc216.roteiro(), para: .arquivado), "O modelo do sistema não pode ser alterado.")
        XCTAssertNil(RegrasDeModelo.conferirMudanca(publicado, para: .arquivado))
        XCTAssertEqual(RegrasDeModelo.conferirMudanca(publicado, para: .rascunho), "Um modelo publicado não pode passar para rascunho.")
    }
}
