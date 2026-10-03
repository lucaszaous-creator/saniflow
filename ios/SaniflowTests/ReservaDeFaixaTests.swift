import XCTest
import SwiftData
import Foundation
@testable import Saniflow
import SaniflowKit

@MainActor
final class ReservaDeFaixaTests: XCTestCase {
    func testCriacaoRealEnfileiraOrigemECodigoNoFusoAprovado() async throws {
        let suite = "teste-etiqueta-reserva-" + UUID().uuidString
        let preferencias = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { preferencias.removePersistentDomain(forName: suite) }
        let sessao = Sessao(armazenamento: preferencias), pessoa = Id.novo(), produtoId = Id.novo()
        sessao.entrar(profissionalId: pessoa, nome: "A", registroProfissional: nil, perfil: .nutricionista)
        // O CI usa simulador sem assinatura: Keychain exige o alvo assinado.
        // A jornada exercita a mesma guarda com identidade/credencial injetadas.
        var credencialAtiva: Credencial? = Credencial(token: "fixture-local", expiraEm: .now.addingTimeInterval(3600), profissionalId: pessoa.valor)
        let banco = try BancoLocal.abrir(escopo: "sem-sessao"), c = banco.mainContext
        let u = UnidadeLocal(identificador: unidade, nome: "U", segmento: "restaurante", atualizadoEm: .now, timeZone: "America/Manaus")
        c.insert(u)
        c.insert(ProfissionalLocal(identificador: pessoa.valor, nome: "A", email: "local@example.invalid", perfil: "NUTRICIONISTA", unidades: [unidade]))
        c.insert(ProdutoLocal(identificador: produtoId.valor, unidadeId: unidade, nome: "P")); try c.save()
        let repo = Repositorio(contexto: c, sessao: sessao, lerCredencial: { credencialAtiva }, obterAparelho: { self.aparelho })
        let instante = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-10-03T02:30:00Z"))
        let reservaId = UUID().uuidString.lowercased()
        try await ReservadorDeFaixas(contexto: c, deviceId: { self.aparelho }, reservar: {
            ReservaDeFaixa(reservaId: reservaId, unidadeId: $0.unidadeId, data: $0.data, inicio: 1, fim: 99, timeZone: "America/Manaus")
        }, exigirContaAtiva: {}, timeZone: "America/Manaus").garantir(unidade: unidade, data: instante)
        u.timeZone = "Asia/Tokyo"; try c.save()
        let criado = try XCTUnwrap(repo.etiquetar(unidadeId: Id(unidade), nomeDaUnidade: "U", produto: try XCTUnwrap(repo.produto(produtoId)),
            conservacao: .resfriado, manipuladoEm: instante, quantidade: 1, autoria: sessao.autoria()))
        XCTAssertEqual(criado.lote.codigo, "L-0210-01"); XCTAssertEqual(criado.etiqueta.linhaDeManipulacao, "02/10/2026 · 22:30")
        let fila = try XCTUnwrap(repo.alteracoesPendentes().first { $0.entidade == .lote })
        let corpo = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(CorpoDeSincronizacao.preparar(fila.corpo, entidade: .lote).utf8)) as? [String: Any])
        XCTAssertEqual(corpo["reservaId"] as? String, reservaId); XCTAssertEqual(corpo["autorId"] as? String, pessoa.valor)
        XCTAssertEqual(try c.fetch(FetchDescriptor<LoteLocal>()).first?.timeZone, "America/Manaus")
        XCTAssertTrue(Repositorio.bloqueiosDeLotesSemReserva(repo.alteracoesPendentes()).isEmpty)
        repo.darBaixa(loteId: criado.lote.id, motivo: .consumo, observacao: "Baixa local", autoria: sessao.autoria())
        let baixa = try XCTUnwrap(repo.alteracoesPendentes().first { $0.entidade == .lote && $0.tipo == .atualizacao })
        let patch = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(CorpoDeSincronizacao.preparar(baixa.corpo, entidade: .lote).utf8)) as? [String: Any])
        XCTAssertEqual(patch["baixaAutorId"] as? String, pessoa.valor); XCTAssertEqual(patch["baixaMotivo"] as? String, "CONSUMO")
        for campo in ["manipuladoEmIso", "venceEmIso", "codigo", "reservaId", "autorId"] { XCTAssertNil(patch[campo]) }
        let baixado = try XCTUnwrap(c.fetch(FetchDescriptor<LoteLocal>()).first)
        XCTAssertEqual(baixado.identificador, criado.lote.id.valor); XCTAssertEqual(baixado.manipuladoEm, instante)
        XCTAssertEqual(baixado.codigo, "L-0210-01"); XCTAssertEqual(baixado.reservaId, reservaId)
        credencialAtiva = nil
        XCTAssertFalse(repo.podeRegistrar(em: Id(unidade), modulo: .validades, autoria: sessao.autoria()))
        credencialAtiva = Credencial(token: "outra-conta", expiraEm: .now.addingTimeInterval(3600), profissionalId: Id.novo().valor)
        XCTAssertFalse(repo.podeRegistrar(em: Id(unidade), modulo: .validades, autoria: sessao.autoria()))
    }
    func testMudancaDoFusoDaUnidadeMantemOrigemDaFaixaOffline() async throws {
        let instante = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-10-03T02:30:00Z"))
        let banco = try BancoLocal.abrir(escopo: "sem-sessao"), c = banco.mainContext
        let primeira = ReservadorDeFaixas(contexto: c, deviceId: { self.aparelho }, reservar: {
            XCTAssertEqual($0.data, "2026-10-02")
            return ReservaDeFaixa(reservaId: UUID().uuidString.lowercased(), unidadeId: $0.unidadeId, data: $0.data, inicio: 1, fim: 99, timeZone: "America/Manaus")
        }, exigirContaAtiva: {}, timeZone: "America/Manaus")
        try await primeira.garantir(unidade: unidade, data: instante)
        let linha = try faixa(c); linha.proximo = 7; try c.save()
        let alterada = ReservadorDeFaixas(contexto: c, deviceId: { self.aparelho }, reservar: { _ in XCTFail("Faixa antiga ainda válida não exige nova reserva"); throw FalhaDeFaixa.conexao }, exigirContaAtiva: {}, timeZone: "Asia/Tokyo")
        try await alterada.garantir(unidade: unidade, data: instante)
        XCTAssertEqual(linha.timeZone, "America/Manaus"); XCTAssertEqual(linha.proximo, 7)
        let consumida = try XCTUnwrap(FaixaDeSequencial(data: linha.data, inicio: linha.inicio, fim: linha.fim, proximo: linha.proximo)?.consumir(calendario: ReservadorDeFaixas.calendario(try XCTUnwrap(linha.timeZone))))
        XCTAssertEqual(consumida.codigo, "L-0210-07")
    }
    func testFilaLegadaMantemCorpoEVersaoSemEnviarLoteOuMovimento() {
        let autor = Autoria(profissionalId: .novo(), nome: "A", em: .now)
        func item(_ entidade: Entidade, _ id: String, _ corpo: String, _ tipo: TipoDeAlteracao = .criacao) -> AlteracaoPendente {
            AlteracaoPendente(entidade: entidade, registroId: Id(id), tipo: tipo, corpo: corpo, criadaEm: .now, autoria: autor, versaoBase: 7)
        }
        let legado = item(.lote, "legado", "{\"codigo\":\"L-0310-01\"}")
        let movimento = item(.movimentoDeLote, "mov", "{\"loteId\":{\"valor\":\"legado\"}}")
        let historico = item(.lote, "historico", "{}", .atualizacao)
        let aprovado = item(.lote, "novo", "{\"reservaId\":\"\(UUID().uuidString)\"}")
        XCTAssertEqual(Repositorio.bloqueiosDeLotesSemReserva([legado, movimento, historico, aprovado]), Set([legado.id.valor, movimento.id.valor]))
        XCTAssertEqual(legado.corpo, "{\"codigo\":\"L-0310-01\"}"); XCTAssertEqual(legado.versaoBase, 7)
    }
    func testMeiaNoiteReservaECodigoUsamFusoDaUnidade() async throws {
        let instante = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-10-03T00:30:00Z"))
        let fuso = "America/Manaus", calendario = ReservadorDeFaixas.calendario(fuso)
        XCTAssertEqual(ReservadorDeFaixas.dataCivil(instante, timeZone: fuso), "2026-10-02")
        XCTAssertEqual(ReservadorDeFaixas.dataCivil(instante, timeZone: "Asia/Tokyo"), "2026-10-03")
        let banco = try BancoLocal.abrir(escopo: "sem-sessao")
        let reserva = ReservadorDeFaixas(contexto: banco.mainContext, deviceId: { self.aparelho }, reservar: {
            XCTAssertEqual($0.data, "2026-10-02")
            return ReservaDeFaixa(reservaId: UUID().uuidString.lowercased(), unidadeId: $0.unidadeId, data: $0.data, inicio: 1, fim: 99, timeZone: fuso)
        }, exigirContaAtiva: {}, timeZone: fuso)
        try await reserva.garantir(unidade: unidade, data: instante)
        let linha = try faixa(banco.mainContext)
        let consumida = try XCTUnwrap(FaixaDeSequencial(data: linha.data, inicio: linha.inicio, fim: linha.fim, proximo: linha.proximo)?.consumir(calendario: calendario))
        XCTAssertEqual(consumida.codigo, "L-0210-01")
        let etiqueta = EtiquetaDeManipulado(loteId: .novo(), nomeDaUnidade: "U", nomeDoProduto: "P", manipuladoEm: instante,
            venceEm: instante.addingTimeInterval(86400), conservacao: .resfriado, codigoDoLote: consumida.codigo, responsavel: "A", urlDoQr: "local", timeZone: fuso)
        XCTAssertEqual(etiqueta.linhaDeManipulacao, "02/10/2026 · 20:30")
    }
    private let unidade = "33333333-3333-4333-8333-333333333333"
    private let aparelho = "44444444-4444-4444-8444-444444444444"
    private let data = Date(timeIntervalSince1970: 1_791_028_800)
    private func resposta(_ pedido: PedidoDeFaixa, inicio: Int = 1, fim: Int = 99) -> ReservaDeFaixa {
        ReservaDeFaixa(reservaId: UUID().uuidString.lowercased(), unidadeId: pedido.unidadeId, data: pedido.data, inicio: inicio, fim: fim)
    }
    private func faixa(_ c: ModelContext) throws -> FaixaDeSequencialLocal {
        try XCTUnwrap(c.fetch(FetchDescriptor<FaixaDeSequencialLocal>()).first)
    }

    func testRespostaPerdidaPersistePedidoParaRetryAposReabrir() async throws {
        let pasta = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: pasta) }
        let escopo = BancoLocal.escopo(daConta: "pessoa-teste-faixas")
        var original: String?
        do {
            let banco = try BancoLocal.abrir(escopo: escopo, pasta: pasta)
            let reserva = ReservadorDeFaixas(contexto: banco.mainContext, deviceId: { self.aparelho }, reservar: {
                original = $0.requestId; throw FalhaDeFaixa.conexao
            }, exigirContaAtiva: {})
            do { try await reserva.garantir(unidade: unidade, data: data); XCTFail() } catch { }
            XCTAssertEqual(try faixa(banco.mainContext).requestId, original)
            XCTAssertNil(try faixa(banco.mainContext).reservaId)
        }
        let banco = try BancoLocal.abrir(escopo: escopo, pasta: pasta)
        let reserva = ReservadorDeFaixas(contexto: banco.mainContext, deviceId: { self.aparelho }, reservar: {
            XCTAssertEqual($0.requestId, original); return self.resposta($0)
        }, exigirContaAtiva: {})
        try await reserva.garantir(unidade: unidade, data: data)
        XCTAssertNotNil(try faixa(banco.mainContext).reservaId)
        let linha = try faixa(banco.mainContext); linha.proximo = 4; try banco.mainContext.save()
        let offline = ReservadorDeFaixas(contexto: banco.mainContext, deviceId: { self.aparelho }, reservar: { _ in XCTFail("Reserva disponível deve funcionar offline"); throw FalhaDeFaixa.conexao }, exigirContaAtiva: {})
        try await offline.garantir(unidade: unidade, data: data)
        XCTAssertEqual(linha.proximo, 4)
    }

    func testDoisAparelhosRecebemFaixasDistintas() async throws {
        let a = try BancoLocal.abrir(escopo: "sem-sessao"), b = try BancoLocal.abrir(escopo: "sem-sessao")
        var inicio = 1
        let servidor: (PedidoDeFaixa) async throws -> ReservaDeFaixa = {
            defer { inicio += 99 }; return self.resposta($0, inicio: inicio, fim: inicio + 98)
        }
        try await ReservadorDeFaixas(contexto: a.mainContext, deviceId: { self.aparelho }, reservar: servidor, exigirContaAtiva: {}).garantir(unidade: unidade, data: data)
        try await ReservadorDeFaixas(contexto: b.mainContext, deviceId: { UUID().uuidString.lowercased() }, reservar: servidor, exigirContaAtiva: {}).garantir(unidade: unidade, data: data)
        XCTAssertEqual(try faixa(a.mainContext).proximo, 1); XCTAssertEqual(try faixa(b.mainContext).proximo, 100)
        XCTAssertLessThan(try faixa(a.mainContext).fim, try faixa(b.mainContext).inicio)
    }

    func testAckInvalidoNaoAutorizaFaixa() async throws {
        for caso in 0...2 {
            let banco = try BancoLocal.abrir(escopo: "sem-sessao")
            let reserva = ReservadorDeFaixas(contexto: banco.mainContext, deviceId: { self.aparelho }, reservar: {
                let r = self.resposta($0)
                return ReservaDeFaixa(reservaId: r.reservaId, unidadeId: caso == 0 ? UUID().uuidString : r.unidadeId,
                    data: r.data, inicio: caso == 1 ? 0 : 1, fim: caso == 2 ? 1000 : 99)
            }, exigirContaAtiva: {})
            do { try await reserva.garantir(unidade: unidade, data: data); XCTFail() } catch { }
            XCTAssertNil(try faixa(banco.mainContext).reservaId); XCTAssertEqual(try faixa(banco.mainContext).proximo, 0)
        }
    }

    func testFaixaLegadaExigeServidorEExaustaoNaoReutiliza999() async throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao"), c = banco.mainContext
        c.insert(FaixaDeSequencialLocal(chave: ReservadorDeFaixas.chave(unidade, data), unidadeId: unidade, data: ReservadorDeFaixas.dia(data), inicio: 1, fim: 99, proximo: 7))
        try c.save()
        let reserva = ReservadorDeFaixas(contexto: c, deviceId: { self.aparelho }, reservar: { self.resposta($0, inicio: 991, fim: 999) }, exigirContaAtiva: {})
        try await reserva.garantir(unidade: unidade, data: data)
        let linha = try faixa(c); XCTAssertEqual(linha.proximo, 991)
        linha.proximo = 1000; try c.save()
        let esgotada = ReservadorDeFaixas(contexto: c, deviceId: { self.aparelho }, reservar: { _ in throw FalhaDeFaixa.esgotada }, exigirContaAtiva: {})
        do { try await esgotada.garantir(unidade: unidade, data: data); XCTFail() } catch { }
        XCTAssertNil(linha.reservaId); XCTAssertEqual(linha.proximo, 0); XCTAssertNotNil(linha.requestId)
    }

    func testTrocaDeContaDuranteRedeNaoConfirmaFaixa() async throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao"); var ativa = true
        let reserva = ReservadorDeFaixas(contexto: banco.mainContext, deviceId: { self.aparelho }, reservar: {
            ativa = false; return self.resposta($0)
        }, exigirContaAtiva: { guard ativa else { throw FalhaDeFaixa.conta } })
        do { try await reserva.garantir(unidade: unidade, data: data); XCTFail() } catch { }
        XCTAssertNil(try faixa(banco.mainContext).reservaId)
    }

    func testAckDuplicadoConcorrenteNaoReiniciaSequencialConsumido() async throws {
        let banco = try BancoLocal.abrir(escopo: "sem-sessao"), c = banco.mainContext
        var continuacao: CheckedContinuation<ReservaDeFaixa, Error>?
        var resposta: ReservaDeFaixa?
        let lento = ReservadorDeFaixas(contexto: c, deviceId: { self.aparelho }, reservar: {
            resposta = self.resposta($0)
            return try await withCheckedThrowingContinuation { continuacao = $0 }
        }, exigirContaAtiva: {})
        let tarefa = Task { try await lento.garantir(unidade: unidade, data: data) }
        for _ in 0..<100 where continuacao == nil { await Task.yield() }
        guard continuacao != nil else { tarefa.cancel(); XCTFail("Reserva concorrente não iniciou"); return }
        let rapido = ReservadorDeFaixas(contexto: c, deviceId: { self.aparelho }, reservar: { _ in try XCTUnwrap(resposta) }, exigirContaAtiva: {})
        try await rapido.garantir(unidade: unidade, data: data)
        let linha = try faixa(c); linha.proximo = 2; try c.save()
        continuacao?.resume(returning: try XCTUnwrap(resposta)); try await tarefa.value
        XCTAssertEqual(linha.proximo, 2)
    }
}
