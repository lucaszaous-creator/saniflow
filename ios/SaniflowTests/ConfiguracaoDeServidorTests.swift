import XCTest
@testable import Saniflow

final class ConfiguracaoDeServidorTests: XCTestCase {
    func testAceitaServidorLocalEBaseHTTPS() {
        XCTAssertEqual(ConfiguracaoDeServidor(valor: " http://localhost:8080 ").url?.absoluteString, "http://localhost:8080")
        XCTAssertNotNil(ConfiguracaoDeServidor(valor: "http://127.0.0.1:8080").url)
        XCTAssertNotNil(ConfiguracaoDeServidor(valor: "http://192.168.1.10:8080").url)
        XCTAssertNotNil(ConfiguracaoDeServidor(valor: "https://api.example.invalid/").url)
    }

    func testRecusaBaseAmbiguaOuComCredenciaisEmbutidas() {
        for valor in ["", "localhost:8080", "file:///tmp/test", "https://usuario:senha@example.invalid",
                      "https://example.invalid/v1", "https://example.invalid?token=segredo",
                      "https://example.invalid#fragmento", "http://localhost:99999"] {
            XCTAssertNil(ConfiguracaoDeServidor(valor: valor).url, valor)
        }
    }
}
