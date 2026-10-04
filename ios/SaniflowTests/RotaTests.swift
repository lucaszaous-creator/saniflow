import XCTest
@testable import Saniflow
import SaniflowKit

/// Rotas abertas por origem externa.
///
/// Três coisas fora do aplicativo abrem tela: o QR da etiqueta, a Live Activity e
/// o widget. Se a conversão de URL quebrar, a etiqueta colada no pote deixa de
/// levar a lugar nenhum — e é essa a promessa impressa nela.
@MainActor
final class RotaTests: XCTestCase {

    func testQrDaEtiquetaAbreORastreio() {
        let rota = Rota()
        rota.abrir(URL(string: "https://app.saniflow.com.br/l/lote-1")!)

        XCTAssertEqual(rota.aba, .validades)
        XCTAssertEqual(rota.pilha, [.rastreio(Id("lote-1"))])
    }

    func testQrBopraAbreORastreioPreservandoLeituraLegada() {
        let rota = Rota()
        rota.abrir(URL(string: "https://app.bopra.example/l/lote-bopra")!)
        XCTAssertEqual(rota.aba, .validades)
        XCTAssertEqual(rota.pilha, [.rastreio(Id("lote-bopra"))])
        rota.abrir(URL(string: "https://app.saniflow.com.br/l/lote-antigo")!)
        XCTAssertEqual(rota.pilha, [.rastreio(Id("lote-antigo"))])
    }

    func testSchemeBopraAbreResfriamento() {
        let rota = Rota()
        rota.abrir(URL(string: "bopra://resfriamento/resf-bopra")!)
        XCTAssertEqual(rota.aba, .temperaturas)
        XCTAssertEqual(rota.pilha, [.resfriamento(Id("resf-bopra"))])
    }

    func testLiveActivityDeResfriamentoAbreATelaDoProcesso() {
        let rota = Rota()
        rota.abrir(URL(string: "saniflow://resfriamento/resf-1")!)

        XCTAssertEqual(rota.aba, .temperaturas)
        XCTAssertEqual(rota.pilha, [.resfriamento(Id("resf-1"))])
    }

    func testLinkLegadoDeImpressaoNaoAbreNenhumaTela() {
        let rota = Rota()
        rota.aba = .visitas
        rota.pilha = [.checklist(Id("visita-1"))]
        rota.abrir(URL(string: "saniflow://impressao/trab-1")!)

        XCTAssertEqual(rota.aba, .visitas)
        XCTAssertEqual(rota.pilha, [.checklist(Id("visita-1"))])
    }

    func testTrocaDeAbaPreservaHistoricoIndependente() {
        let rota = Rota()
        rota.pilha = [.documentos]
        rota.aba = .visitas
        rota.pilha = [.checklist(Id("visita-1"))]
        rota.aba = .inicio
        XCTAssertEqual(rota.pilha, [.documentos])
        rota.aba = .visitas
        XCTAssertEqual(rota.pilha, [.checklist(Id("visita-1"))])
    }

    func testLinkExternoAtualizaSomenteAHistoriaDaAbaEscolhida() {
        let rota = Rota()
        rota.pilha = [.documentos]
        rota.abrir(URL(string: "saniflow://resfriamento/resf-1")!)
        XCTAssertEqual(rota.pilha, [.resfriamento(Id("resf-1"))])
        rota.aba = .inicio
        XCTAssertEqual(rota.pilha, [.documentos])
    }

    func testReiniciarLimpaTodasAsAbasNaTrocaDeContaOuUnidade() {
        let rota = Rota()
        rota.pilha = [.agenda]
        rota.aba = .visitas
        rota.pilha = [.checklist(Id("visita-1"))]
        rota.reiniciar()
        XCTAssertEqual(rota.aba, .inicio)
        XCTAssertTrue(rota.pilha.isEmpty)
        rota.aba = .visitas
        XCTAssertTrue(rota.pilha.isEmpty)
    }

    func testWidgetDeValidadesAbreAAbaSemEmpilhar() {
        let rota = Rota()
        rota.pilha = [.rastreio(Id("antigo"))]
        rota.abrir(URL(string: "saniflow://validades")!)

        XCTAssertEqual(rota.aba, .validades)
        XCTAssertTrue(rota.pilha.isEmpty)
    }

    func testUrlDesconhecidaNaoMexeNaNavegacao() {
        let rota = Rota()
        rota.aba = .visitas
        rota.abrir(URL(string: "https://exemplo.com/l/lote-1")!)

        XCTAssertEqual(rota.aba, .visitas)
        XCTAssertTrue(rota.pilha.isEmpty)
    }
}

/// Leitura do QR.
final class QrTests: XCTestCase {

    func testUrlCompletaDevolveOLote() {
        XCTAssertEqual(
            Qr.lote(de: "https://app.saniflow.com.br/l/lote-1"),
            Id("lote-1")
        )
    }

    func testIdCruTambemEAceito() {
        XCTAssertEqual(Qr.lote(de: "lote-1"), Id("lote-1"))
    }

    func testTextoComEspacoNaoEUmLote() {
        XCTAssertNil(Qr.lote(de: "etiqueta de outro sistema"))
    }

    func testGeraImagemDoQr() {
        XCTAssertNotNil(Qr.imagem(de: "https://app.saniflow.com.br/l/lote-1", lado: 128))
    }
}
