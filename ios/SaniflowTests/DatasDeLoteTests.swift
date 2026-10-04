import XCTest
import SwiftData
import Foundation
@testable import Saniflow
import SaniflowKit

@MainActor
final class DatasDeLoteTests: XCTestCase {
    private let unidade = "unit-a", pessoa = "pessoa-a", lote = "lote-android"

    func testLoteAndroidLocalImportaNoFusoMetadataEReimprimeMesmaData() throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao"), c = banco.mainContext
        try ImportadorDeSnapshot.aplicar(snapshot(manipulado: "2026-10-03T00:30", vence: "2026-10-04T23:59:00", versao: 1), em: c, profissionalId: pessoa)
        let local = try XCTUnwrap(c.fetch(FetchDescriptor<LoteLocal>()).first)
        let codigoOriginal = local.codigo
        XCTAssertEqual(local.manipuladoEm, try instante("2026-10-03T04:30:00Z"))
        XCTAssertEqual(local.venceEm, try instante("2026-10-05T03:59:00Z"))
        XCTAssertEqual(local.timeZone, "America/Manaus")
        let repo = Repositorio(contexto: c)
        let etiqueta = EtiquetaDeManipulado(lote: local.dominio, nomeDaUnidade: "U", timeZone: repo.fusoDoLoteImpresso(Id(lote), unidade: Id(unidade)))
        XCTAssertEqual(etiqueta.linhaDeManipulacao, "03/10/2026 · 00:30"); XCTAssertEqual(etiqueta.linhaDeValidade, "04/10/2026")
        try ImportadorDeSnapshot.aplicar(snapshot(manipulado: "2026-10-03T04:30:00Z", vence: "2026-10-05T03:59:00Z", versao: 2, baixa: true), em: c, profissionalId: pessoa)
        let atualizado = try XCTUnwrap(c.fetch(FetchDescriptor<LoteLocal>()).first)
        XCTAssertEqual(atualizado.identificador, lote); XCTAssertEqual(atualizado.codigo, codigoOriginal)
        XCTAssertEqual(atualizado.manipuladoEm, try instante("2026-10-03T04:30:00Z"))
        XCTAssertEqual(atualizado.venceEm, try instante("2026-10-05T03:59:00Z")); XCTAssertNotNil(atualizado.baixaEm)
    }

    func testDataCivilDoPortalEhMeiaNoiteNaUnidadeEInvalidoDesfazSnapshot() throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao"), c = banco.mainContext
        try ImportadorDeSnapshot.aplicar(snapshot(manipulado: "2026-10-03", vence: "2026-10-04", versao: 1), em: c, profissionalId: pessoa)
        XCTAssertEqual(try c.fetch(FetchDescriptor<LoteLocal>()).first?.manipuladoEm, try instante("2026-10-03T04:00:00Z"))
        for invalida in ["2026-02-30", "2026-10-03T25:00", "not-a-date", "2026-10-03T00:00:00+99:00"] {
            XCTAssertThrowsError(try ImportadorDeSnapshot.aplicar(snapshot(manipulado: invalida, vence: "2026-10-04", versao: 2), em: c, profissionalId: pessoa))
            XCTAssertEqual(try c.fetch(FetchDescriptor<LoteLocal>()).first?.manipuladoEm, try instante("2026-10-03T04:00:00Z"))
            XCTAssertEqual(try c.fetch(FetchDescriptor<VersaoDeRegistroLocal>()).first?.versao, 1)
        }
    }

    func testParserOffsetFracaoELocalPreservaInstante() throws {
        let offset = try DataHoraDoLote.interpretar("2026-10-03T02:30:15.123+02:00", timeZone: "America/Manaus")
        let utc = try DataHoraDoLote.interpretar("2026-10-03T00:30:15.123Z", timeZone: "Asia/Tokyo")
        XCTAssertEqual(offset.timeIntervalSince1970, utc.timeIntervalSince1970, accuracy: 0.000001)
        let local = try DataHoraDoLote.interpretar("2026-10-02T20:30:15.123", timeZone: "America/Manaus")
        XCTAssertEqual(local.timeIntervalSince1970, utc.timeIntervalSince1970, accuracy: 0.000001)
    }

    func testFixturesCompartilhadasImportamAndroidIosEPortalSemInventarRegra() throws {
        for nome in ["android-lot.snapshot", "ios-lot.snapshot", "portal-lot-manual.snapshot"] {
            let banco = try BancoLocal.abrir(escopo: "sem-sessao"), c = banco.mainContext
            let dados = try fixture(nome)
            try ImportadorDeSnapshot.aplicar(dados, em: c, profissionalId: "00000000-0000-0000-0000-000000000001")
            let local = try XCTUnwrap(c.fetch(FetchDescriptor<LoteLocal>()).first)
            XCTAssertEqual(local.unidadeDeMedida, "un.")
            if nome == "portal-lot-manual.snapshot" {
                XCTAssertNil(local.dominio.validade.regraAplicada); XCTAssertFalse(local.regraSugerida)
                XCTAssertEqual(local.manipuladoEm, try instante("2026-10-03T03:00:00Z"))
                XCTAssertEqual(local.venceEm, try instante("2026-10-06T03:00:00Z"))
            } else {
                XCTAssertEqual(local.dominio.validade.regraAplicada?.quantidade, 1)
                let esperado = nome.hasPrefix("android") ? "2026-10-03T04:30:00Z" : "2026-10-03T00:30:00Z"
                XCTAssertEqual(local.manipuladoEm, try instante(esperado))
            }
        }
    }

    func testFixtureIosEhProduzidaPeloContratoRealDoDominio() throws {
        let objeto = try XCTUnwrap(JSONSerialization.jsonObject(with: fixture("ios-lot.snapshot")) as? [String: Any])
        let registros = try XCTUnwrap(objeto["registros"] as? [String: [[String: Any]]])
        let esperado = try XCTUnwrap(registros["lote"]?.first?["corpo"] as? [String: Any])
        func texto(_ chave: String) throws -> String { try XCTUnwrap(esperado[chave] as? String) }
        let regra = try XCTUnwrap(RegraDeValidade(quantidade: 1, unidade: .dias))
        let lote = Lote(id: Id(try texto("id")), unidadeId: Id(try texto("unidadeId")), produtoId: Id(try texto("produtoId")),
            nomeDoProduto: try texto("nomeDoProduto"), codigo: try texto("codigo"),
            validade: ValidadeCalculada(manipuladoEm: try instante("2026-10-03T00:30:00Z"), venceEm: try instante("2026-10-04T03:59:00Z"), regraAplicada: regra, conservacao: .resfriado),
            quantidade: 1, unidadeDeMedida: "un.", autoria: Autoria(profissionalId: Id(try texto("autorId")), nome: try texto("autorNome"), em: Date(timeIntervalSince1970: 1791028800)))
        var origem = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(Serializacao.texto(lote).utf8)) as? [String: Any])
        origem["reservaId"] = try texto("reservaId")
        let real = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(CorpoDeSincronizacao.preparar(String(decoding: JSONSerialization.data(withJSONObject: origem), as: UTF8.self), entidade: .lote).utf8)) as? [String: Any])
        for chave in ["id","unidadeId","produtoId","codigo","reservaId","manipuladoEmIso","venceEmIso","unidadeDeMedida","conservacao","regra"] {
            XCTAssertEqual(try JSONSerialization.data(withJSONObject: ["valor": real[chave] ?? NSNull()], options: [.sortedKeys]), try JSONSerialization.data(withJSONObject: ["valor": esperado[chave] ?? NSNull()], options: [.sortedKeys]), chave)
        }
    }

    func testRegraAusenteNaoBloqueiaLegadoEMalformadaDesfazTransacao() throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao"), c = banco.mainContext
        let dados = try fixture("android-lot.snapshot")
        let raiz = try XCTUnwrap(JSONSerialization.jsonObject(with: dados) as? [String: Any])
        func mudanca(_ regra: Any?) throws -> Data {
            var nova = raiz; var registros = try XCTUnwrap(nova["registros"] as? [String: [[String: Any]]])
            var linha = try XCTUnwrap(registros["lote"]?.first); var corpo = try XCTUnwrap(linha["corpo"] as? [String: Any])
            corpo["regra"] = regra; corpo["regraSugerida"] = true; linha["corpo"] = corpo; registros["lote"] = [linha]; nova["registros"] = registros
            return try JSONSerialization.data(withJSONObject: nova)
        }
        let ator = "00000000-0000-0000-0000-000000000001"
        try ImportadorDeSnapshot.aplicar(mudanca(nil), em: c, profissionalId: ator)
        XCTAssertNil(try c.fetch(FetchDescriptor<LoteLocal>()).first?.dominio.validade.regraAplicada)
        XCTAssertEqual(try c.fetch(FetchDescriptor<LoteLocal>()).first?.regraSugerida, false)
        let invalidas: [Any] = ["manual", ["quantidade":0,"unidade":"DIAS","base":"MANIPULACAO","venceNoFimDoDia":true], ["quantidade":1,"unidade":"MESES","base":"MANIPULACAO","venceNoFimDoDia":true]]
        for regra in invalidas {
            XCTAssertThrowsError(try ImportadorDeSnapshot.aplicar(mudanca(regra), em: c, profissionalId: ator))
            XCTAssertNil(try c.fetch(FetchDescriptor<LoteLocal>()).first?.dominio.validade.regraAplicada)
        }
    }

    private func fixture(_ nome: String) throws -> Data {
        try Data(contentsOf: XCTUnwrap(Bundle(for: DatasDeLoteTests.self).url(forResource: nome, withExtension: "json")))
    }

    func testFixtureRealMinimalExigeTempoConfirmadoENaoInventaAutor() throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao"), c = banco.mainContext
        var raiz = try XCTUnwrap(JSONSerialization.jsonObject(with: fixture("lot-minimal-615.snapshot")) as? [String: Any])
        let pessoas = try XCTUnwrap(raiz["profissionais"] as? [[String: Any]])
        let ator = try XCTUnwrap(pessoas.first?["id"] as? String)
        // Captura real do615 não tinha metadado novo: rejeitar, nunca updatedAt.
        XCTAssertThrowsError(try ImportadorDeSnapshot.aplicar(JSONSerialization.data(withJSONObject: raiz), em: c, profissionalId: ator))
        var registros = try XCTUnwrap(raiz["registros"] as? [String: [[String: Any]]])
        var linha = try XCTUnwrap(registros["lote"]?.first)
        let corpoOriginal = try XCTUnwrap(linha["corpo"] as? [String: Any])
        // Metadado controlado somente neste teste; a próxima capturaRPC prova origem real.
        linha["registradoEmMillis"] = 1791028800000; registros["lote"] = [linha]; raiz["registros"] = registros
        try ImportadorDeSnapshot.aplicar(JSONSerialization.data(withJSONObject: raiz), em: c, profissionalId: ator)
        let local = try XCTUnwrap(c.fetch(FetchDescriptor<LoteLocal>()).first)
        XCTAssertEqual(local.autorId, "sem-atribuicao"); XCTAssertEqual(local.autorNome, "Atribuição indisponível")
        XCTAssertEqual(local.criadoEm, Date(timeIntervalSince1970: 1791028800))
        XCTAssertEqual(local.manipuladoEm, local.venceEm); XCTAssertNil(local.dominio.validade.regraAplicada)
        let etiqueta = EtiquetaDeManipulado(lote: local.dominio, nomeDaUnidade: "U", timeZone: try XCTUnwrap(local.timeZone))
        XCTAssertEqual(etiqueta.linhaDeValidade, "03/10/2026 · 00:00")
        XCTAssertNil(corpoOriginal["autorId"]); XCTAssertNil(corpoOriginal["criadoEmMillis"])
        XCTAssertTrue(try c.fetch(FetchDescriptor<AlteracaoPendenteLocal>()).isEmpty)
        var declarado = corpoOriginal; declarado["criadoEmMillis"] = 1000
        linha["corpo"] = declarado; linha["versao"] = 2; registros["lote"] = [linha]; raiz["registros"] = registros
        try ImportadorDeSnapshot.aplicar(JSONSerialization.data(withJSONObject: raiz), em: c, profissionalId: ator)
        XCTAssertEqual(try c.fetch(FetchDescriptor<LoteLocal>()).first?.criadoEm, Date(timeIntervalSince1970: 1))
    }

    func testPortalMesmoDiaPreservaVencimentoSemRecalcularNaReimpressao() throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao"), c = banco.mainContext
        var raiz = try XCTUnwrap(JSONSerialization.jsonObject(with: fixture("portal-lot-manual.snapshot")) as? [String: Any])
        var registros = try XCTUnwrap(raiz["registros"] as? [String: [[String: Any]]])
        var linha = try XCTUnwrap(registros["lote"]?.first); var corpo = try XCTUnwrap(linha["corpo"] as? [String: Any])
        corpo["venceEmIso"] = corpo["manipuladoEmIso"]; linha["corpo"] = corpo; registros["lote"] = [linha]; raiz["registros"] = registros
        let ator = "00000000-0000-0000-0000-000000000001"
        try ImportadorDeSnapshot.aplicar(JSONSerialization.data(withJSONObject: raiz), em: c, profissionalId: ator)
        let local = try XCTUnwrap(c.fetch(FetchDescriptor<LoteLocal>()).first)
        XCTAssertEqual(local.manipuladoEm, local.venceEm); XCTAssertNil(local.dominio.validade.regraAplicada)
        XCTAssertEqual(local.dominio.situacao(agora: local.venceEm.addingTimeInterval(60)), .vencido)
        let etiqueta = EtiquetaDeManipulado(lote: local.dominio, nomeDaUnidade: "U", timeZone: try XCTUnwrap(local.timeZone))
        XCTAssertEqual(etiqueta.linhaDeManipulacao, "03/10/2026 · 00:00"); XCTAssertEqual(etiqueta.linhaDeValidade, "03/10/2026 · 00:00")
        corpo["venceEmIso"] = "2026-10-02"; linha["corpo"] = corpo; linha["versao"] = 2; registros["lote"] = [linha]; raiz["registros"] = registros
        XCTAssertThrowsError(try ImportadorDeSnapshot.aplicar(JSONSerialization.data(withJSONObject: raiz), em: c, profissionalId: ator))
        let preservado = try XCTUnwrap(c.fetch(FetchDescriptor<LoteLocal>()).first)
        XCTAssertEqual(preservado.manipuladoEm, preservado.venceEm)
    }

    private func instante(_ texto: String) throws -> Date { try XCTUnwrap(ISO8601DateFormatter().date(from: texto)) }
    private func snapshot(manipulado: String, vence: String, versao: Int, baixa: Bool = false) throws -> Data {
        let regra = try JSONSerialization.jsonObject(with: Data(Serializacao.texto(RegraDeValidade.sugestao(para: .resfriado)).utf8))
        var corpo: [String: Any] = ["produtoId":"produto-a", "nomeDoProduto":"P", "codigo":"L-0310-01",
            "manipuladoEmIso":manipulado, "venceEmIso":vence, "conservacao":"RESFRIADO", "regra":regra,
            "regraSugerida":true, "quantidade":1, "unidadeDeMedida":"UNIDADE", "autorId":pessoa, "autorNome":"A", "criadoEmMillis":1000]
        if baixa { corpo["baixaMotivo"] = "CONSUMO"; corpo["baixaQuantidade"] = 1; corpo["baixaEmMillis"] = 2000 }
        return try JSONSerialization.data(withJSONObject: ["geradoEm":"2030-01-01T00:00:00Z",
            "unidades":[["id":unidade,"nome":"U","segmento":"RESTAURANTE","timeZone":"Asia/Tokyo"]],
            "profissionais":[["id":pessoa,"nome":"A","perfil":"NUTRICIONISTA","unidades":[unidade]]],
            "registros":["lote":[["id":lote,"unidadeId":unidade,"versao":versao,"atualizadoEm":"2030-01-01T00:00:00Z","timeZone":"America/Manaus","corpo":corpo]]]])
    }
}
