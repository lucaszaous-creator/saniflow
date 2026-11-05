import XCTest
@testable import SaniflowKit

/// O código do motivo é o mesmo do Kotlin e da API: o portal só conta como perda
/// os descartes que reconhece.
final class MotivoDeBaixaTests: XCTestCase {
    func testCodigosIguaisAosDoKotlin() {
        XCTAssertEqual(MotivoDeBaixa.allCases.map(\.codigoDaApi), [
            "CONSUMO", "TRANSFERENCIA", "DESCARTE_VENCIMENTO", "DESCARTE_AVARIA",
            "DESCARTE_TEMPERATURA", "DEVOLUCAO", "RECOLHIMENTO",
        ])
    }

    func testLeOCodigoDaApiEAGrafiaAntigaDoIos() {
        for motivo in MotivoDeBaixa.allCases {
            XCTAssertEqual(MotivoDeBaixa(codigoDaApi: motivo.codigoDaApi), motivo)
        }
        XCTAssertEqual(MotivoDeBaixa(codigoDaApi: "DESCARTE_POR_AVARIA"), .descartePorAvaria)
        XCTAssertNil(MotivoDeBaixa(codigoDaApi: "BAIXA"))
    }
}
