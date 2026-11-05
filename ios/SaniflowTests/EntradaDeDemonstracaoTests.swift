import XCTest
@testable import Saniflow
import SaniflowKit

/// A versão da App Store (Release) não oferece a demonstração; os testes rodam
/// em Debug, onde ela continua existindo para a interface e as capturas.
@MainActor
final class EntradaDeDemonstracaoTests: XCTestCase {

    func testDebugDosTestesMantemADemonstracao() {
        XCTAssertTrue(EntradaDeDemonstracao.disponivel)
    }

    func testSemDemonstracaoASessaoAntigaVoltaParaAEntrada() throws {
        let suite = "teste-demonstracao-" + UUID().uuidString
        let armazenamento = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { armazenamento.removePersistentDomain(forName: suite) }
        Sessao(armazenamento: armazenamento, demonstracaoDisponivel: true)
            .entrar(profissionalId: Id("ana"), nome: "Ana", registroProfissional: nil, perfil: .nutricionista, emDemonstracao: true)

        let comDemonstracao = Sessao(armazenamento: armazenamento, demonstracaoDisponivel: true)
        XCTAssertTrue(comDemonstracao.emDemonstracao)
        XCTAssertTrue(comDemonstracao.autenticado)

        let semDemonstracao = Sessao(armazenamento: armazenamento, demonstracaoDisponivel: false)
        XCTAssertFalse(semDemonstracao.emDemonstracao)
        XCTAssertFalse(semDemonstracao.autenticado)
    }

    func testSemDemonstracaoAContaRealContinua() throws {
        let suite = "teste-demonstracao-conta-" + UUID().uuidString
        let armazenamento = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { armazenamento.removePersistentDomain(forName: suite) }
        Sessao(armazenamento: armazenamento, demonstracaoDisponivel: false)
            .entrar(profissionalId: Id("bia"), nome: "Bia", registroProfissional: nil, perfil: .nutricionista)

        let sessao = Sessao(armazenamento: armazenamento, demonstracaoDisponivel: false)
        XCTAssertTrue(sessao.autenticado)
        XCTAssertFalse(sessao.emDemonstracao)
    }

    func testQuemNaoTemContaVaiAoFormularioDoSite() throws {
        let producao = try XCTUnwrap(URL(string: "https://bopra.com.br"))
        XCTAssertEqual(PaginasDoSite.formularioDeContato(base: producao).absoluteString, "https://bopra.com.br/#contato")
        let local = try XCTUnwrap(URL(string: "http://localhost:4173/"))
        XCTAssertEqual(PaginasDoSite.formularioDeContato(base: local).absoluteString, "http://localhost:4173/#contato")
    }
}
