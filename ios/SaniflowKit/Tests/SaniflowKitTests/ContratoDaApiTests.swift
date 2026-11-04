import XCTest
@testable import SaniflowKit

final class ContratoDaApiTests: XCTestCase {
    func testUnidadeAbreviadaDaEtiquetaSegueEnumNoServidor() throws {
        for (medida, esperado) in ["un.": "UNIDADE", "porções": "UNIDADE", "g": "GRAMA", "kg": "QUILO", "ml": "MILILITRO", "L": "LITRO"] {
            let corpo = "{\"unidadeDeMedida\":\"\(medida)\"}"
            let preparado = try CorpoDeSincronizacao.preparar(corpo, entidade: .lote)
            let b = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(preparado.utf8)) as? [String: Any])
            XCTAssertEqual(b["unidadeDeMedida"] as? String, esperado)
        }
        XCTAssertThrowsError(try CorpoDeSincronizacao.preparar("{\"unidadeDeMedida\":\"balde\"}", entidade: .lote))
    }
    func testUuidMantemFormaCanonicaEntreCodableESnapshotDoPostgres() throws {
        let maiusculo = "ABCDEFAB-1234-4234-8234-123456789ABC"
        XCTAssertEqual(Id(maiusculo).valor, maiusculo.lowercased())
        XCTAssertEqual(try JSONDecoder().decode(Id.self, from: Data("{\"valor\":\"\(maiusculo)\"}".utf8)), Id(maiusculo.lowercased()))
        XCTAssertEqual(Id("rdc216-01").valor, "rdc216-01")
    }
    func testPerfisDaApiPreservamPermissoesEValorNovoFicaSomenteLeitura() {
        XCTAssertEqual(Perfil.recebidoDaApi("RESPONSAVEL_TECNICA"), .responsavelTecnica)
        XCTAssertEqual(Perfil.recebidoDaApi("NUTRICIONISTA"), .nutricionista)
        XCTAssertEqual(Perfil.recebidoDaApi("EQUIPE_COZINHA"), .equipeCozinha)
        XCTAssertEqual(Perfil.recebidoDaApi("CLIENTE"), .cliente)
        XCTAssertTrue(Perfil.recebidoDaApi("ADMIN_NOVO").somenteLeitura)
        XCTAssertFalse(Perfil.recebidoDaApi("ADMIN_NOVO").cadastraProduto)
    }

    func testLoteDoCodableViraContratoCompartilhadoSemPerderValidadeOuAutor() throws {
        let corpo = #"{"id":{"valor":"lote"},"unidadeId":{"valor":"unidade"},"produtoId":{"valor":"produto"},"validade":{"manipuladoEm":1791025200000,"venceEm":1791111600000,"conservacao":"resfriado","regraAplicada":{"prazo":24,"unidade":"horas","criterio":"manipulacao"},"regraSugerida":false},"autoria":{"profissionalId":{"valor":"autor"},"nome":"Pessoa","em":1791025200000}}"#
        let preparado = try CorpoDeSincronizacao.preparar(corpo, entidade: .lote)
        let objeto = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(preparado.utf8)) as? [String: Any])
        XCTAssertEqual(objeto["unidadeId"] as? String, "unidade")
        XCTAssertEqual(objeto["autorId"] as? String, "autor")
        XCTAssertEqual(objeto["conservacao"] as? String, "RESFRIADO")
        XCTAssertNotNil(objeto["manipuladoEmIso"])
        XCTAssertNotNil(objeto["venceEmIso"])
        XCTAssertNil(objeto["validade"])
        XCTAssertEqual((objeto["regra"] as? [String: Any])?["unidade"] as? String, "HORAS")
        XCTAssertEqual(preparado, try CorpoDeSincronizacao.preparar(corpo, entidade: .lote), "Reenvio precisa ter corpo estável para idempotência.")
    }

    func testEquipamentoDaIosMantemFaixaETurnosNoAndroid() throws {
        let corpo = #"{"id":{"valor":"equipamento"},"unidadeId":{"valor":"unidade"},"nome":"Câmara","faixa":{"minimo":0,"maximo":5},"turnosObrigatorios":["manha","tarde"]}"#
        let preparado = try CorpoDeSincronizacao.preparar(corpo, entidade: .equipamento)
        let objeto = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(preparado.utf8)) as? [String: Any])
        XCTAssertEqual(objeto["minimo"] as? Int, 0)
        XCTAssertEqual(objeto["maximo"] as? Int, 5)
        XCTAssertEqual(objeto["turnos"] as? [String], ["MANHA", "TARDE"])
        XCTAssertNil(objeto["faixa"])
    }

    func testRespostaDeVisitaEnviaIdsEDataComoApiEspera() throws {
        let corpo = #"{"visitaId":{"valor":"visita"},"itemId":{"valor":"item"},"resposta":"naoConforme","respondidoEm":1791025200000,"anexos":[{"id":{"valor":"foto"},"caminhoLocal":"/privado/foto.jpg"}]}"#
        let objeto = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(CorpoDeSincronizacao.preparar(corpo, entidade: .respostaDeVisita).utf8)) as? [String: Any])
        XCTAssertEqual(objeto["resposta"] as? String, "NAO_CONFORME")
        XCTAssertEqual(objeto["anexos"] as? [String], ["foto"])
        XCTAssertEqual(objeto["respondidoEmMillis"] as? Int, 1791025200000)
    }

    func testCorpoInvalidoNaoViraAlteracaoVazia() {
        XCTAssertThrowsError(try CorpoDeSincronizacao.preparar("[]", entidade: .produto))
        XCTAssertThrowsError(try CorpoDeSincronizacao.preparar("não é JSON", entidade: .produto))
    }

    func testProdutoCodableEnviaCadastroCompletoComRegrasComoObjeto() throws {
        let regra = try XCTUnwrap(RegraDeValidade(quantidade: 24, unidade: .horas))
        let produto = Produto(unidadeId: Id("unidade"), nome: "Arroz", regras: [.resfriado: regra])
        let dados = try JSONEncoder().encode(produto)
        let preparado = try CorpoDeSincronizacao.preparar(String(decoding: dados, as: UTF8.self), entidade: .produto)
        let objeto = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(preparado.utf8)) as? [String: Any])
        XCTAssertEqual(objeto["nome"] as? String, "Arroz")
        XCTAssertEqual(objeto["unidadeId"] as? String, "unidade")
        XCTAssertEqual(objeto["ativo"] as? Bool, true)
        let regras = try XCTUnwrap(objeto["regras"] as? [String: [String: Any]])
        XCTAssertEqual(regras["RESFRIADO"]?["quantidade"] as? Int, 24)
        XCTAssertEqual(regras["RESFRIADO"]?["unidade"] as? String, "HORAS")
    }
}
