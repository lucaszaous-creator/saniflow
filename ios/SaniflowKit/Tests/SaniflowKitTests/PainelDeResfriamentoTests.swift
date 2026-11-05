import XCTest
@testable import SaniflowKit

/// O texto da Live Activity do resfriamento.
///
/// O cenário é o mesmo de `AvisoDeResfriamentoTest` (Android) e das capturas:
/// frango desfiado, de 65 °C a 4 °C em duas horas, começando às 14:30 de
/// Brasília. O estado passa pela mesma análise que o `GerenteDeAtividades` usa.
final class PainelDeResfriamentoTests: XCTestCase {

    private var calendario: Calendar {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = TimeZone(identifier: "America/Sao_Paulo")!
        return calendario
    }

    private func as_(_ hora: Int, _ minuto: Int) -> Date {
        calendario.date(from: DateComponents(year: 2026, month: 11, day: 5, hour: hora, minute: minuto))!
    }

    private func resfriamento(
        _ leituras: [(Date, Double)] = [], concluidoEm: Date? = nil
    ) -> Resfriamento {
        Resfriamento(
            id: Id("resf-1"), unidadeId: Id("unidade-1"), loteId: Id("lote-1"),
            nomeDoProduto: "Frango desfiado", codigoDoLote: "L-2511-04",
            iniciadoEm: as_(14, 30), temperaturaInicial: 65, temperaturaAlvo: 4, limiteEmHoras: 2,
            leituras: leituras.map { LeituraDeResfriamento(em: $0.0, temperatura: $0.1) },
            concluidoEm: concluidoEm,
            autoria: Autoria(profissionalId: Id("prof-1"), nome: "Carla", em: as_(14, 30))
        )
    }

    /// O que o `GerenteDeAtividades` publica, desenhado no instante `agora`.
    private func painel(_ resfriamento: Resfriamento, publicadoEm: Date, agora: Date? = nil) -> PainelDeResfriamento {
        let analise = AnaliseDeResfriamento.estado(de: resfriamento, agora: publicadoEm)
        return PainelDeResfriamento(
            temperaturaAtual: analise.temperaturaAtual,
            temperaturaAlvo: resfriamento.temperaturaAlvo,
            progresso: analise.progresso,
            limite: resfriamento.iniciadoEm.addingTimeInterval(Double(resfriamento.limiteEmHoras) * 3600),
            estourado: analise.situacao == .estourado || analise.situacao == .concluidoForaDoPrazo,
            concluido: resfriamento.concluidoEm != nil,
            concluidoEm: resfriamento.concluidoEm,
            previsaoDeChegada: analise.previsaoDeChegada,
            agora: agora ?? publicadoEm,
            calendario: calendario
        )
    }

    func testNoPrazoDizAteQuandoComContagem() {
        let atual = painel(resfriamento([(as_(15, 43), 21)]), publicadoEm: as_(15, 43))

        XCTAssertEqual(atual.estagio, .noPrazo)
        XCTAssertEqual(atual.temperatura, "21 °C")
        XCTAssertEqual(atual.alvo, "4 °C")
        XCTAssertEqual(atual.prazo, "16:30")
        XCTAssertEqual(atual.frase, "Chegar a 4 °C até 16:30")
        XCTAssertTrue(atual.mostraContagem)
        XCTAssertEqual(atual.progresso, 44.0 / 61.0, accuracy: 0.001)
        XCTAssertEqual(atual.acao, "Registrar medição")
    }

    func testRitmoLentoMostraAPrevisao() {
        let atual = painel(resfriamento([(as_(16, 5), 30)]), publicadoEm: as_(16, 5))

        XCTAssertEqual(atual.estagio, .pertoDoLimite)
        XCTAssertEqual(atual.frase, "No ritmo atual, 4 °C às 17:15")
        XCTAssertTrue(atual.mostraContagem)
    }

    func testMeiaHoraAntesDoPrazoMudaDeEstagio() {
        let atual = painel(resfriamento([(as_(16, 10), 6)]), publicadoEm: as_(16, 10))

        XCTAssertEqual(atual.estagio, .pertoDoLimite)
        XCTAssertEqual(atual.frase, "Chegar a 4 °C até 16:30")
    }

    /// Sem medição nova, o sistema redesenha no prazo (`staleDate`) e a
    /// atividade já diz que estourou.
    func testRedesenhoDepoisDoPrazoSemMedicaoNovaDizQueEstourou() {
        let atual = painel(resfriamento([(as_(15, 43), 21)]), publicadoEm: as_(15, 43), agora: as_(16, 30))

        XCTAssertEqual(atual.estagio, .foraDoPrazo)
        XCTAssertEqual(atual.frase, "Prazo de 16:30 estourado")
        XCTAssertFalse(atual.mostraContagem)
        XCTAssertEqual(atual.acao, "Registrar medição")
    }

    func testConcluidoNoPrazoSemBotao() {
        let fim = as_(16, 18)
        let atual = painel(resfriamento([(as_(15, 43), 21), (fim, 3.8)], concluidoEm: fim), publicadoEm: fim)

        XCTAssertEqual(atual.estagio, .concluidoNoPrazo)
        XCTAssertEqual(atual.temperatura, "3,8 °C")
        XCTAssertEqual(atual.frase, "Chegou a 3,8 °C às 16:18, dentro do prazo")
        XCTAssertEqual(atual.progresso, 1)
        XCTAssertNil(atual.acao)
    }

    func testConcluidoDepoisDoPrazo() {
        let fim = as_(16, 50)
        let atual = painel(resfriamento([(fim, 4)], concluidoEm: fim), publicadoEm: fim)

        XCTAssertEqual(atual.estagio, .concluidoForaDoPrazo)
        XCTAssertEqual(atual.frase, "Chegou a 4 °C às 16:50, depois de 16:30")
    }

    func testRotuloDeAcessibilidadeLeTudoNumaFrase() {
        let atual = painel(resfriamento([(as_(15, 43), 21)]), publicadoEm: as_(15, 43))

        XCTAssertEqual(
            atual.rotuloDeAcessibilidade(produto: "Frango desfiado", lote: "L-2511-04"),
            "Resfriamento de Frango desfiado. lote L-2511-04. 21 °C, alvo 4 °C. No prazo. Chegar a 4 °C até 16:30"
        )
    }

    /// Os mesmos formatos de `AvisoDeResfriamentoTest` no Android.
    func testFormatosIguaisAosDoAndroid() {
        XCTAssertEqual(PainelDeResfriamento.temperatura(21), "21 °C")
        XCTAssertEqual(PainelDeResfriamento.temperatura(7.84), "7,8 °C")
        XCTAssertEqual(PainelDeResfriamento.temperatura(-18), "−18 °C")
        XCTAssertEqual(PainelDeResfriamento.temperatura(-0.04), "0 °C")
        XCTAssertEqual(PainelDeResfriamento.duracao(10), "1 min")
        XCTAssertEqual(PainelDeResfriamento.duracao(0), "1 min")
        XCTAssertEqual(PainelDeResfriamento.duracao(46 * 60 + 1), "47 min")
        XCTAssertEqual(PainelDeResfriamento.duracao(72 * 60), "1 h 12 min")
        XCTAssertEqual(PainelDeResfriamento.duracao(120 * 60), "2 h")
    }
}
