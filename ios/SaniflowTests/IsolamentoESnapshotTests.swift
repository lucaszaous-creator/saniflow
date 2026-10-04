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

    func testEtiquetaEnfileiraLoteEMovimentoComAutoriaEUnidade() throws {
        let suite = "teste-lote-" + UUID().uuidString
        let preferencias = UserDefaults(suiteName: suite)!
        defer { preferencias.removePersistentDomain(forName: suite) }
        let sessao = Sessao(armazenamento: preferencias)
        sessao.entrar(profissionalId: Id("pessoa-a"), nome: "A", registroProfissional: nil, perfil: .nutricionista, emDemonstracao: true)
        let banco = try BancoLocal.abrir(escopo: "sem-sessao")
        try ImportadorDeSnapshot.aplicar(snapshot(produto: "Produto local", versao: 1), em: banco.mainContext, profissionalId: "pessoa-a")
        let repo = Repositorio(contexto: banco.mainContext, sessao: sessao)
        let produto = try XCTUnwrap(repo.produto(Id("produto-a")))
        let criado = try XCTUnwrap(repo.etiquetar(unidadeId: Id("unit-a"), nomeDaUnidade: "A", produto: produto,
            conservacao: .resfriado, manipuladoEm: .now, quantidade: 1, autoria: sessao.autoria()))
        XCTAssertEqual(criado.lote.etiquetasImpressas, 0)
        XCTAssertEqual(try banco.mainContext.fetchCount(FetchDescriptor<TrabalhoDeImpressaoLocal>()), 0)
        let fila = repo.alteracoesPendentes()
        XCTAssertEqual(Set(fila.map(\.entidade)), Set([.lote, .movimentoDeLote]))
        let evento = try XCTUnwrap(fila.first { $0.entidade == .movimentoDeLote })
        XCTAssertEqual(evento.versaoBase, 0)
        let preparado = try CorpoDeSincronizacao.preparar(evento.corpo, entidade: evento.entidade)
        let corpo = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(preparado.utf8)) as? [String: Any])
        XCTAssertEqual(corpo["loteId"] as? String, criado.lote.id.valor)
        XCTAssertEqual(corpo["autorId"] as? String, "pessoa-a")
        let trilha = try banco.mainContext.fetch(FetchDescriptor<EventoDeTrilhaLocal>())
        XCTAssertTrue(trilha.allSatisfy { $0.unidadeId == "unit-a" })
        sessao.entrar(profissionalId: Id("cliente"), nome: "Cliente", registroProfissional: nil, perfil: .cliente, emDemonstracao: true)
        repo.registrarMovimento(loteId: criado.lote.id, tipo: .transferido, detalhe: "Tentativa sem acesso", autoria: sessao.autoria())
        XCTAssertEqual(repo.alteracoesPendentes().count, 2)
    }

    func testRecuperaFotoLegadaDaFilaDaContaSemLerPastaDeOutraPessoa() throws {
        let suite = "teste-legado-" + UUID().uuidString
        let preferencias = UserDefaults(suiteName: suite)!
        defer { preferencias.removePersistentDomain(forName: suite) }
        let sessao = Sessao(armazenamento: preferencias)
        let pessoa = Id.novo(), visita = Id.novo(), unidade = Id.novo(), idFoto = Id.novo(), idOutra = Id.novo()
        sessao.entrar(profissionalId: pessoa, nome: "A", registroProfissional: nil, perfil: .nutricionista)
        let banco = try BancoLocal.abrir(escopo: "sem-sessao")
        let c = banco.mainContext
        c.insert(UnidadeLocal(identificador: unidade.valor, nome: "A", segmento: "restaurante", atualizadoEm: .now))
        c.insert(VisitaLocal(identificador: visita.valor, unidadeId: unidade.valor, nomeDaUnidade: "A", roteiroId: "roteiro-rdc216", nomeDoRoteiro: "RDC", donoId: pessoa.valor, iniciadaEm: .now, situacao: "emAndamento"))
        let raiz = URL.documentsDirectory.appending(path: "evidencias")
        let legado = raiz.appending(path: "\(idFoto.valor).jpg")
        let propria = raiz.appending(path: "\(BancoLocal.escopo(daConta: pessoa.valor))/\(idFoto.valor).jpg")
        let outraPasta = raiz.appending(path: "\(BancoLocal.escopo(daConta: Id.novo().valor))")
        let outra = outraPasta.appending(path: "\(idOutra.valor).jpg")
        defer { try? FileManager.default.removeItem(at: legado); try? FileManager.default.removeItem(at: propria); try? FileManager.default.removeItem(at: outraPasta) }
        try FileManager.default.createDirectory(at: raiz, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: outraPasta, withIntermediateDirectories: true)
        let bytes = Data([0xff, 0xd8, 0xff, 0xd9])
        try bytes.write(to: legado); try bytes.write(to: outra)
        func enfileirar(_ id: Id, _ caminho: URL) throws {
            let objeto = try JSONSerialization.jsonObject(with: Data(Serializacao.texto(Anexo(id: id, caminhoLocal: caminho.path, capturadoEm: .now)).utf8))
            let corpo = try JSONSerialization.data(withJSONObject: ["visitaId":visita.valor, "anexos":[objeto]])
            c.insert(AlteracaoPendenteLocal(identificador: Id.novo().valor, entidade: "respostaDeVisita", registroId: "rdc216-01", tipo: "criacao", corpo: String(decoding: corpo, as: UTF8.self), criadaEm: .now, autorId: pessoa.valor, autorNome: "A"))
            try c.save()
        }
        let repo = Repositorio(contexto: c, sessao: sessao)
        let arquivos = SincronizadorDeAnexos(repositorio: repo, sessao: sessao, api: ApiSaniflow())
        try enfileirar(idFoto, legado)
        XCTAssertTrue(arquivos.recuperarLegados(profissionalId: pessoa.valor))
        XCTAssertEqual(try Data(contentsOf: propria), bytes)
        XCTAssertEqual(try c.fetch(FetchDescriptor<AnexoLocal>()).first?.visitaId, visita.valor)
        try enfileirar(idOutra, outra)
        XCTAssertFalse(arquivos.recuperarLegados(profissionalId: pessoa.valor))
        XCTAssertEqual(try c.fetchCount(FetchDescriptor<AnexoLocal>()), 1)
        XCTAssertEqual(try c.fetchCount(FetchDescriptor<AlteracaoPendenteLocal>()), 2)
    }

    func testIdsLegadosDaContaContinuamConsultaveisSemAlterarFilaOuVersao() throws {
        let pasta = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: pasta) }
        let pessoa = Id.novo(), unidade = Id.novo(), produto = Id.novo(), fila = Id.novo()
        let escopo = BancoLocal.escopo(daConta: pessoa.valor)
        let banco = try BancoLocal.abrir(escopo: escopo, pasta: pasta)
        let c = banco.mainContext
        c.insert(UnidadeLocal(identificador: unidade.valor.uppercased(), nome: "Legada", segmento: "restaurante", atualizadoEm: .now))
        c.insert(ProdutoLocal(identificador: produto.valor.uppercased(), unidadeId: unidade.valor.uppercased(), nome: "Edição offline", regrasJson: "{}"))
        let corpo = "{\"id\":\"\(produto.valor.uppercased())\",\"unidadeId\":\"\(unidade.valor.uppercased())\",\"nome\":\"Edição offline\"}"
        c.insert(AlteracaoPendenteLocal(identificador: fila.valor.uppercased(), entidade: "produto", registroId: produto.valor.uppercased(), tipo: "atualizacao", corpo: corpo, criadaEm: .now, autorId: pessoa.valor.uppercased(), autorNome: "A", tentativas: 3, ultimoErro: "VERSAO_CONFLITANTE", versaoBase: 7))
        c.insert(VersaoDeRegistroLocal(chave: "produto:" + produto.valor.uppercased(), versao: 7))
        try c.save()
        let reaberto = try BancoLocal.abrir(escopo: escopo, pasta: pasta)
        let repo = Repositorio(contexto: reaberto.mainContext)
        XCTAssertEqual(repo.unidade(unidade)?.nome, "Legada")
        XCTAssertEqual(repo.produto(produto)?.nome, "Edição offline")
        XCTAssertEqual(repo.produtos(daUnidade: unidade).count, 1)
        let pendente = try XCTUnwrap(repo.alteracoesPendentes().first)
        XCTAssertEqual(pendente.id, fila); XCTAssertEqual(pendente.autoria.profissionalId, pessoa)
        XCTAssertEqual(pendente.corpo, corpo); XCTAssertEqual(pendente.versaoBase, 7); XCTAssertEqual(pendente.tentativas, 3)
        let dados = try JSONSerialization.data(withJSONObject: [
            "unidades": [["id":unidade.valor,"nome":"Legada","segmento":"RESTAURANTE"]],
            "profissionais": [["id":pessoa.valor,"nome":"A","perfil":"NUTRICIONISTA","unidades":[unidade.valor]]],
            "registros": ["produto": [["id":produto.valor,"unidadeId":unidade.valor,"versao":99,"atualizadoEm":"2026-10-03T12:00:00Z","corpo":["nome":"Remoto","regras":[:]]]]]
        ])
        try ImportadorDeSnapshot.aplicar(dados, em: reaberto.mainContext, profissionalId: pessoa.valor)
        XCTAssertEqual(repo.produto(produto)?.nome, "Edição offline")
        XCTAssertEqual(repo.alteracoesPendentes().first?.versaoBase, 7)
        XCTAssertEqual(try reaberto.mainContext.fetch(FetchDescriptor<VersaoDeRegistroLocal>()).first?.versao, 7)
    }

    func testIdsDuplicadosPorMaiusculasDesfazemNormalizacaoSemMesclarDados() throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao")
        let c = banco.mainContext, unidade = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
        c.insert(UnidadeLocal(identificador: unidade.uppercased(), nome: "A", segmento: "restaurante", atualizadoEm: .now))
        c.insert(UnidadeLocal(identificador: unidade, nome: "B", segmento: "restaurante", atualizadoEm: .now))
        try c.save()
        XCTAssertThrowsError(try NormalizacaoDeIdsLegados.aplicar(c))
        let linhas = try c.fetch(FetchDescriptor<UnidadeLocal>())
        XCTAssertEqual(linhas.count, 2)
        XCTAssertEqual(Set(linhas.map(\.nome)), Set(["A", "B"]))
        XCTAssertEqual(Set(linhas.map(\.identificador)), Set([unidade, unidade.uppercased()]))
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
