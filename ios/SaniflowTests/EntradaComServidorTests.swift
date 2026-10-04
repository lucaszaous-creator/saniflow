import Foundation
import XCTest
@testable import Saniflow
import SaniflowKit

@MainActor
final class EntradaComServidorTests: XCTestCase {
    func testLoginPelaApiImportaSnapshotAntesDeAbrirSessao() async throws {
        let pessoa = UUID().uuidString.lowercased()
        let corpo: [String: Any] = [
            "unidades": [["id": "unit-local", "nome": "Cozinha local", "segmento": "RESTAURANTE"]],
            "profissionais": [["id": pessoa, "nome": "Cliente local", "perfil": "CLIENTE", "unidades": ["unit-local"]]],
            "registros": [:]
        ]
        let snapshot = try JSONSerialization.data(withJSONObject: corpo)
        let ambiente = AmbienteDeEntrada()
        defer { ambiente.limpar() }
        guard ambiente.cofre.guardar(Credencial(token: "probe-local", expiraEm: .now.addingTimeInterval(60), profissionalId: pessoa)) else {
            XCTFail("O host de testes precisa de assinatura e entitlements válidos para gravar no Keychain. Consulte o OSStatus no log Debug.")
            return
        }
        ambiente.cofre.limpar()
        let pedidos = PedidosDeEntrada()
        let api = cliente { pedido in
            pedidos.registrar(pedido.url?.path ?? "")
            switch pedido.url?.path {
            case "/v1/acesso/entrar":
                XCTAssertEqual(pedido.httpMethod, "POST")
                XCTAssertEqual(pedido.value(forHTTPHeaderField: "X-Saniflow-Cliente"), "ios")
                return (200, try Self.respostaDeEntrada(pessoa))
            case "/v1/sincronizacao/snapshot":
                XCTAssertEqual(pedido.value(forHTTPHeaderField: "Authorization"), "Bearer token-local")
                return (200, snapshot)
            default: throw URLError(.unsupportedURL)
            }
        }
        let resultado = await ambiente.acesso(api).entrar(PedidoDeEntrada(email: "teste@example.invalid", senha: "LocalTeste123!"))
        XCTAssertEqual(resultado, .entrou)
        XCTAssertTrue(ambiente.sessao.autenticado)
        XCTAssertEqual(ambiente.cofre.ler()?.profissionalId, pessoa)
        XCTAssertEqual(Repositorio(contexto: ambiente.banco.contêiner.mainContext).unidades().first?.nome, "Cozinha local")
        XCTAssertEqual(ambiente.sessao.perfil, .cliente)
        XCTAssertEqual(pedidos.caminhos, ["/v1/acesso/entrar", "/v1/sincronizacao/snapshot"])
    }

    func testSnapshotIndisponivelNaoDeixaSessaoMeioAberta() async throws {
        let pessoa = UUID().uuidString.lowercased()
        let ambiente = AmbienteDeEntrada()
        defer { ambiente.limpar() }
        let pedidos = PedidosDeEntrada()
        let api = cliente { pedido in
            pedidos.registrar(pedido.url?.path ?? "")
            if pedido.url?.path == "/v1/acesso/entrar" { return (200, try Self.respostaDeEntrada(pessoa)) }
            return (503, Data())
        }
        let resultado = await ambiente.acesso(api).entrar(PedidoDeEntrada(email: "teste@example.invalid", senha: "LocalTeste123!"))
        XCTAssertEqual(resultado, .recusado([.servidorIndisponivel]))
        XCTAssertFalse(ambiente.sessao.autenticado)
        XCTAssertNil(ambiente.cofre.ler())
        XCTAssertEqual(ambiente.banco.escopo, "sem-sessao")
        XCTAssertEqual(pedidos.caminhos, ["/v1/acesso/entrar", "/v1/sincronizacao/snapshot"])
    }

    func testSenhaIncorretaNaoAbreBancoDaConta() async {
        let ambiente = AmbienteDeEntrada()
        defer { ambiente.limpar() }
        let api = cliente { pedido in
            XCTAssertEqual(pedido.url?.path, "/v1/acesso/entrar")
            return (401, Data())
        }
        let resultado = await ambiente.acesso(api).entrar(PedidoDeEntrada(email: "teste@example.invalid", senha: "OutraSenha123!"))
        XCTAssertEqual(resultado, .recusado([.credencialRecusada]))
        XCTAssertFalse(ambiente.sessao.autenticado)
        XCTAssertNil(ambiente.cofre.ler())
        XCTAssertEqual(ambiente.banco.escopo, "sem-sessao")
    }

    func testSnapshotDeOutraPessoaNaoAutorizaAEntrada() async throws {
        let pessoa = UUID().uuidString.lowercased()
        let ambiente = AmbienteDeEntrada()
        defer { ambiente.limpar() }
        let snapshot: [String: Any] = ["unidades": [], "profissionais": [["id": "outra-pessoa", "nome": "Outra", "perfil": "CLIENTE"]], "registros": [:]]
        let dados = try JSONSerialization.data(withJSONObject: snapshot)
        let pedidos = PedidosDeEntrada()
        let api = cliente { pedido in
            pedidos.registrar(pedido.url?.path ?? "")
            if pedido.url?.path == "/v1/acesso/entrar" { return (200, try Self.respostaDeEntrada(pessoa)) }
            return (200, dados)
        }
        let resultado = await ambiente.acesso(api).entrar(PedidoDeEntrada(email: "teste@example.invalid", senha: "LocalTeste123!"))
        XCTAssertEqual(resultado, .recusado([.servidorIndisponivel]))
        XCTAssertFalse(ambiente.sessao.autenticado)
        XCTAssertNil(ambiente.cofre.ler())
        XCTAssertEqual(ambiente.banco.escopo, "sem-sessao")
        XCTAssertEqual(pedidos.caminhos, ["/v1/acesso/entrar", "/v1/sincronizacao/snapshot"])
    }

    nonisolated private static func respostaDeEntrada(_ pessoa: String) throws -> Data {
        try JSONSerialization.data(withJSONObject: ["token": "token-local", "expiraEmMillis": Date.now.addingTimeInterval(3600).timeIntervalSince1970 * 1000,
            "profissionalId": pessoa, "nome": "Cliente local", "perfil": "CLIENTE"])
    }

    private func cliente(_ tratar: @escaping @Sendable (URLRequest) throws -> (Int, Data)) -> ApiSaniflow {
        ProtocoloDeEntrada.definir(tratar)
        let configuracao = URLSessionConfiguration.ephemeral
        configuracao.protocolClasses = [ProtocoloDeEntrada.self]
        return ApiSaniflow(base: URL(string: "http://entrada.local")!, sessaoDeRede: URLSession(configuration: configuracao))
    }
}

private final class PedidosDeEntrada: @unchecked Sendable {
    private let lock = NSLock()
    private var valores: [String] = []
    func registrar(_ caminho: String) {
        lock.lock(); defer { lock.unlock() }
        valores.append(caminho)
    }
    var caminhos: [String] {
        lock.lock(); defer { lock.unlock() }
        return valores
    }
}

@MainActor
private final class AmbienteDeEntrada {
    let suite = "entrada-" + UUID().uuidString
    let preferencias: UserDefaults
    let pasta = FileManager.default.temporaryDirectory.appending(path: "entrada-" + UUID().uuidString)
    let sessao: Sessao
    let banco: BancoLocal
    let cofre = Cofre(servico: "teste-entrada-" + UUID().uuidString)

    init() {
        preferencias = UserDefaults(suiteName: suite)!
        sessao = Sessao(armazenamento: preferencias)
        banco = BancoLocal(sessao: sessao, pasta: pasta)
    }

    func acesso(_ api: ApiSaniflow) -> RepositorioDeAcesso {
        RepositorioDeAcesso(api: api, cofre: cofre, sessao: sessao,
            repositorio: Repositorio(contexto: banco.contêiner.mainContext), banco: banco)
    }

    func limpar() {
        cofre.limpar()
        preferencias.removePersistentDomain(forName: suite)
        try? banco.fecharSessao()
        try? FileManager.default.removeItem(at: pasta)
    }
}

private final class ProtocoloDeEntrada: URLProtocol, @unchecked Sendable {
    private static let lock = NSLock()
    private static var tratar: (@Sendable (URLRequest) throws -> (Int, Data))?
    static func definir(_ bloco: @escaping @Sendable (URLRequest) throws -> (Int, Data)) {
        lock.lock(); tratar = bloco; lock.unlock()
    }
    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "entrada.local" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        Self.lock.lock(); let tratar = Self.tratar; Self.lock.unlock()
        do {
            guard let tratar else { throw URLError(.badServerResponse) }
            let (codigo, dados) = try tratar(request)
            let resposta = HTTPURLResponse(url: request.url!, statusCode: codigo, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: resposta, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: dados)
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
    override func stopLoading() {}
}
