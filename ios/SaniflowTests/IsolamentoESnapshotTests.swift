import XCTest
import SwiftData
@testable import Saniflow
import SaniflowKit

@MainActor
final class IsolamentoESnapshotTests: XCTestCase {
    func testContaDemoEBNaoLeemFilaOuUnidadeDaContaA() throws {
        let pasta = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: pasta) }
        let contaA = try BancoLocal.abrir(escopo: BancoLocal.escopo(daConta: "pessoa-a"), pasta: pasta)
        contaA.mainContext.insert(UnidadeLocal(identificador: "unidade-a", nome: "A", segmento: "restaurante", atualizadoEm: .now))
        contaA.mainContext.insert(AlteracaoPendenteLocal(identificador: "alteracao-a", entidade: "produto", registroId: "produto-a", tipo: "criacao", corpo: "{}", criadaEm: .now, autorId: "pessoa-a", autorNome: "A"))
        try contaA.mainContext.save()
        for escopo in [BancoLocal.escopo(daConta: "pessoa-b"), "demonstracao", "sem-sessao"] {
            let outro = try BancoLocal.abrir(escopo: escopo, pasta: pasta)
            XCTAssertEqual(try outro.mainContext.fetchCount(FetchDescriptor<UnidadeLocal>()), 0)
            XCTAssertEqual(try outro.mainContext.fetchCount(FetchDescriptor<AlteracaoPendenteLocal>()), 0)
        }
        let retornoA = try BancoLocal.abrir(escopo: BancoLocal.escopo(daConta: "pessoa-a"), pasta: pasta)
        XCTAssertEqual(try retornoA.mainContext.fetchCount(FetchDescriptor<AlteracaoPendenteLocal>()), 1)
        XCTAssertNotEqual(BancoLocal.escopo(daConta: "../a"), BancoLocal.escopo(daConta: "a"))
        XCTAssertFalse(BancoLocal.escopo(daConta: "../a").contains("/"))
    }

    func testSnapshotPreservaEdicaoOfflineEAVersaoQueAPessoaLeu() throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao")
        let c = banco.mainContext
        try ImportadorDeSnapshot.aplicar(snapshot(produto: "Servidor", versao: 7), em: c, profissionalId: "pessoa-a")
        let produto = try XCTUnwrap(c.fetch(FetchDescriptor<ProdutoLocal>()).first)
        produto.nome = "Edição offline"
        Repositorio(contexto: c).registrar(entidade: .produto, registroId: Id("produto-a"), tipo: .atualizacao, acao: .alteracao,
            descricao: "Nome alterado", corpo: "{}", autoria: Autoria(profissionalId: Id("pessoa-a"), nome: "A", em: .now))
        XCTAssertEqual(try c.fetch(FetchDescriptor<AlteracaoPendenteLocal>()).first?.versaoBase, 7)
        try ImportadorDeSnapshot.aplicar(snapshot(produto: "Mudou remotamente", versao: 8), em: c, profissionalId: "pessoa-a")
        XCTAssertEqual(try c.fetch(FetchDescriptor<ProdutoLocal>()).first?.nome, "Edição offline")
        XCTAssertEqual(try c.fetch(FetchDescriptor<VersaoDeRegistroLocal>()).first?.versao, 7)
        XCTAssertEqual(try c.fetchCount(FetchDescriptor<AlteracaoPendenteLocal>()), 1)
    }

    func testSnapshotDeOutraUnidadeOuInvalidoDesfazSubstituicao() throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao")
        let c = banco.mainContext
        try ImportadorDeSnapshot.aplicar(snapshot(produto: "Original", versao: 1), em: c, profissionalId: "pessoa-a")
        XCTAssertThrowsError(try ImportadorDeSnapshot.aplicar(snapshot(produto: "Outra conta", versao: 2, unidade: "unit-b"), em: c, profissionalId: "pessoa-a"))
        XCTAssertEqual(try c.fetch(FetchDescriptor<ProdutoLocal>()).first?.nome, "Original")
        XCTAssertThrowsError(try ImportadorDeSnapshot.aplicar(snapshot(produto: "", versao: 2), em: c, profissionalId: "pessoa-a"))
        XCTAssertEqual(try c.fetch(FetchDescriptor<ProdutoLocal>()).first?.nome, "Original")
    }

    func testTrocaDePessoaSoltaUnidadeEEstadoDaFila() {
        let suite = "teste-sessao-" + UUID().uuidString
        let armazenamento = UserDefaults(suiteName: suite)!
        defer { armazenamento.removePersistentDomain(forName: suite) }
        let sessao = Sessao(armazenamento: armazenamento)
        sessao.entrar(profissionalId: Id("a"), nome: "A", registroProfissional: nil, perfil: .nutricionista)
        sessao.escolherUnidade(Id("unit-a"), nome: "A")
        sessao.registrarSincronizacao(em: .now)
        sessao.entrar(profissionalId: Id("b"), nome: "B", registroProfissional: nil, perfil: .cliente)
        XCTAssertNil(sessao.unidadeAtual)
        XCTAssertNil(sessao.ultimaSincronizacao)
        XCTAssertTrue(sessao.perfil.somenteLeitura)
    }

    func testVersaoSeguePredecessoraLocalSemRebaseDeConflito() {
        let primeiro = AlteracaoPendenteLocal(identificador: "1", entidade: "visita", registroId: "v", tipo: "criacao", corpo: "{}", criadaEm: .now, autorId: "a", autorNome: "A", versaoBase: 0)
        XCTAssertEqual(PlanejamentoDeVersao.proxima(tipo: .atualizacao, cadastro: false, versaoLida: nil, anteriores: [primeiro]), 1)
        primeiro.tipo = "atualizacao"; primeiro.versaoBase = 7
        XCTAssertEqual(PlanejamentoDeVersao.proxima(tipo: .atualizacao, cadastro: false, versaoLida: 99, anteriores: [primeiro]), 8)
        XCTAssertEqual(PlanejamentoDeVersao.proxima(tipo: .atualizacao, cadastro: true, versaoLida: 99, anteriores: [primeiro]), 7)
        primeiro.versaoBase = nil
        XCTAssertNil(PlanejamentoDeVersao.proxima(tipo: .atualizacao, cadastro: false, versaoLida: 99, anteriores: [primeiro]))
    }

    func testAceiteColapsadoPreservaEdicaoCriadaDuranteOEnvio() throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao")
        let repositorio = Repositorio(contexto: banco.mainContext)
        let autoria = Autoria(profissionalId: Id("a"), nome: "A", em: .now)
        for _ in 0..<2 { repositorio.registrar(entidade: .produto, registroId: Id("p"), tipo: .atualizacao, acao: .alteracao, descricao: "Edição", corpo: "{}", autoria: autoria) }
        let antes = repositorio.alteracoesPendentes()
        let enviada = try XCTUnwrap(antes.last)
        repositorio.registrar(entidade: .produto, registroId: Id("p"), tipo: .atualizacao, acao: .alteracao, descricao: "Edição posterior", corpo: "{}", autoria: autoria)
        repositorio.confirmarAlteracoes([enviada.id.valor], enviadas: [enviada], filaAntes: antes)
        XCTAssertEqual(repositorio.alteracoesPendentes().count, 1)
        XCTAssertFalse(repositorio.alteracoesPendentes().contains { $0.id == enviada.id })
    }

    func testClienteNaoGravaTemperaturaNemEnfileiraEvento() throws {
        let suite = "teste-permissao-" + UUID().uuidString
        let armazenamento = UserDefaults(suiteName: suite)!
        defer { armazenamento.removePersistentDomain(forName: suite) }
        let sessao = Sessao(armazenamento: armazenamento)
        sessao.entrar(profissionalId: Id("pessoa-a"), nome: "A", registroProfissional: nil, perfil: .cliente, emDemonstracao: true)
        let banco = try BancoLocal.abrir(escopo: "sem-sessao")
        let contexto = banco.mainContext
        contexto.insert(UnidadeLocal(identificador: "unit-a", nome: "A", segmento: "restaurante", atualizadoEm: .now))
        contexto.insert(ProfissionalLocal(identificador: "pessoa-a", nome: "A", email: "", perfil: "cliente"))
        let faixa = try XCTUnwrap(FaixaTemperatura(minimo: 0, maximo: 5))
        let equipamento = Equipamento(id: Id("equipamento"), unidadeId: Id("unit-a"), nome: "Câmara", faixa: faixa)
        let registrado = Repositorio(contexto: contexto, sessao: sessao).registrarMedicao(unidadeId: Id("unit-a"), equipamento: equipamento, leitura: 4,
            autoria: Autoria(profissionalId: Id("pessoa-a"), nome: "A", em: .now))
        XCTAssertNil(registrado)
        XCTAssertEqual(try contexto.fetchCount(FetchDescriptor<MedicaoLocal>()), 0)
        XCTAssertEqual(try contexto.fetchCount(FetchDescriptor<AlteracaoPendenteLocal>()), 0)
        XCTAssertEqual(try contexto.fetchCount(FetchDescriptor<EventoDeTrilhaLocal>()), 0)
    }

    private func snapshot(produto: String, versao: Int, unidade: String = "unit-a") throws -> Data {
        try JSONSerialization.data(withJSONObject: [
            "geradoEm": "2026-10-03T12:00:00Z",
            "unidades": [["id":"unit-a", "nome":"A", "segmento":"RESTAURANTE"]],
            "profissionais": [["id":"pessoa-a", "nome":"A", "email":"teste@example.invalid", "perfil":"NUTRICIONISTA", "unidades":["unit-a"], "modulos":["validades"]]],
            "registros": ["produto": [["id":"produto-a", "unidadeId":unidade, "versao":versao, "atualizadoEm":"2026-10-03T12:00:00Z", "corpo":["nome":produto, "regras":[:]]]]]
        ])
    }
}
