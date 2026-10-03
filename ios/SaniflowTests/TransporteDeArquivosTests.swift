import XCTest
import Foundation
@testable import Saniflow
import SaniflowKit

final class TransporteDeArquivosTests: XCTestCase {
    private let id = Id("22222222-2222-4222-8222-222222222222")
    private let unidade = Id("33333333-3333-4333-8333-333333333333")
    private let visita = Id("44444444-4444-4444-8444-444444444444")
    private let foto = Data([0xff, 0xd8, 0xff, 0xd9])

    func testReservaEnviaPedidoIdempotenteEValidaAck() async throws {
        let pedido = PedidoDeFaixa(unidadeId: unidade.valor, deviceId: visita.valor, data: "2026-10-03", requestId: id.valor)
        let api = cliente { requisicao in
            XCTAssertEqual(requisicao.url?.path, "/v1/lotes/faixa")
            XCTAssertEqual(requisicao.value(forHTTPHeaderField: "Authorization"), "Bearer token-local")
            let objeto = try JSONDecoder().decode(PedidoDeFaixa.self, from: ProtocoloDeArquivo.corpo(requisicao))
            XCTAssertEqual(objeto.requestId, pedido.requestId); XCTAssertEqual(objeto.deviceId, pedido.deviceId)
            return (201, ["Content-Type":"application/json"], try JSONEncoder().encode(ReservaDeFaixa(reservaId: pedido.requestId, unidadeId: pedido.unidadeId, data: pedido.data, inicio: 1, fim: 99)))
        }
        let faixa = try await api.reservarFaixa(pedido)
        XCTAssertEqual(faixa.inicio, 1); XCTAssertEqual(faixa.fim, 99)
        let errada = cliente { _ in (200, [:], try JSONEncoder().encode(ReservaDeFaixa(reservaId: pedido.requestId, unidadeId: pedido.deviceId, data: pedido.data, inicio: 1, fim: 99))) }
        do { _ = try await errada.reservarFaixa(pedido); XCTFail() } catch { XCTAssertTrue(error is FalhaDeFaixa) }
    }

    func testUploadEnviaSomenteBytesHashEIdsAutorizados() async throws {
        let hash = ApiSaniflow.sha256(foto)
        let id = id.valor, unidade = unidade.valor, visita = visita.valor, foto = foto
        let api = cliente { pedido in
            XCTAssertEqual(pedido.value(forHTTPHeaderField: "Authorization"), "Bearer token-local")
            let objeto = try XCTUnwrap(JSONSerialization.jsonObject(with: ProtocoloDeArquivo.corpo(pedido)) as? [String: Any])
            XCTAssertEqual(objeto["unidadeId"] as? String, unidade)
            XCTAssertEqual(objeto["visitaId"] as? String, visita)
            XCTAssertEqual(objeto["sha256"] as? String, hash)
            XCTAssertEqual(Data(base64Encoded: objeto["conteudo"] as? String ?? ""), foto)
            XCTAssertNil(objeto["caminhoLocal"])
            return (201, ["Content-Type":"application/json"], try JSONSerialization.data(withJSONObject: ["id":id,"sha256":hash,"caminho":"org/unit/image.jpg"]))
        }
        let confirmado = try await api.enviarFoto(self.id, unidade: self.unidade, visita: self.visita, capturadaEm: .now, dados: self.foto)
        XCTAssertEqual(confirmado.sha256, hash)
    }

    func testUploadComConfirmacaoDeOutroHashMantemFotoPendente() async throws {
        let id = id.valor
        let api = cliente { _ in (201, ["Content-Type":"application/json"], try JSONSerialization.data(withJSONObject: ["id":id,"sha256":String(repeating: "0", count: 64),"caminho":"org/unit/image.jpg"])) }
        do { _ = try await api.enviarFoto(self.id, unidade: unidade, visita: visita, capturadaEm: .now, dados: foto); XCTFail("Confirmação de outro arquivo deve falhar.") }
        catch { XCTAssertTrue(error is ApiSaniflow.FalhaDeArquivo) }
    }

    func testFotoBaixadaConfereHashDosBytes() async throws {
        let hash = ApiSaniflow.sha256(foto), foto = foto
        let api = cliente { _ in (200, ["Content-Type":"image/jpeg","X-Saniflow-File-Revision":hash], foto) }
        let baixada = try await api.baixarFoto(id, sha256: hash)
        XCTAssertEqual(baixada, foto)
        let adulterada = cliente { _ in (200, ["Content-Type":"image/jpeg","X-Saniflow-File-Revision":hash], foto + Data([1])) }
        do { _ = try await adulterada.baixarFoto(id, sha256: hash); XCTFail("Bytes adulterados devem falhar.") }
        catch { XCTAssertTrue(error is ApiSaniflow.FalhaDeArquivo) }
    }

    func testPdfConfereTipoAssinaturaERevisao() async throws {
        let revisao = String(repeating: "a", count: 64), pdf = Data("%PDF-1.7\nlocal".utf8)
        let api = cliente { _ in (200, ["Content-Type":"application/pdf","X-Saniflow-File-Revision":revisao], pdf) }
        let baixado = try await api.baixarPdfDocumento(id, revisao: revisao)
        XCTAssertEqual(baixado, pdf)
        let errado = cliente { _ in (200, ["Content-Type":"image/jpeg","X-Saniflow-File-Revision":revisao], pdf) }
        do { _ = try await errado.baixarPdfDocumento(id, revisao: revisao); XCTFail("MIME incorreto deve falhar.") }
        catch { XCTAssertTrue(error is ApiSaniflow.FalhaDeArquivo) }
    }

    private func cliente(_ tratar: @escaping @Sendable (URLRequest) throws -> (Int, [String: String], Data)) -> ApiSaniflow {
        ProtocoloDeArquivo.definir(tratar)
        let configuracao = URLSessionConfiguration.ephemeral
        configuracao.protocolClasses = [ProtocoloDeArquivo.self]
        return ApiSaniflow(base: URL(string: "http://localhost")!, token: { "token-local" }, sessaoDeRede: URLSession(configuration: configuracao))
    }
}

private final class ProtocoloDeArquivo: URLProtocol, @unchecked Sendable {
    private static let lock = NSLock()
    private static var tratar: (@Sendable (URLRequest) throws -> (Int, [String: String], Data))?
    static func definir(_ bloco: @escaping @Sendable (URLRequest) throws -> (Int, [String: String], Data)) {
        lock.lock(); tratar = bloco; lock.unlock()
    }
    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "localhost" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        Self.lock.lock(); let tratar = Self.tratar; Self.lock.unlock()
        do {
            guard let tratar else { throw URLError(.badServerResponse) }
            let (codigo, headers, dados) = try tratar(request)
            let resposta = HTTPURLResponse(url: request.url!, statusCode: codigo, httpVersion: "HTTP/1.1", headerFields: headers)!
            client?.urlProtocol(self, didReceive: resposta, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: dados)
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
    override func stopLoading() {}
    static func corpo(_ pedido: URLRequest) -> Data {
        if let dados = pedido.httpBody { return dados }
        guard let entrada = pedido.httpBodyStream else { return Data() }
        entrada.open(); defer { entrada.close() }
        var resultado = Data(), buffer = [UInt8](repeating: 0, count: 4096)
        while true { let lidos = entrada.read(&buffer, maxLength: buffer.count); if lidos <= 0 { break }; resultado.append(contentsOf: buffer.prefix(lidos)) }
        return resultado
    }
}
