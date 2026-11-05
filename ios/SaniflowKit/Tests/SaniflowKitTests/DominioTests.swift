import XCTest
@testable import SaniflowKit

/// Os mesmos casos verificados no núcleo Kotlin.
///
/// Não é duplicação por descuido: é o mecanismo que impede as duas
/// implementações de divergirem. Se a regra de validade, o score ou o custo por
/// porção mudarem em um lado e não no outro, um destes testes quebra antes de a
/// mesma cozinha receber respostas diferentes conforme o aparelho.
final class ValidadeTests: XCTestCase {

    private let calendario = Calendar.brasileiro

    private func data(_ ano: Int, _ mes: Int, _ dia: Int, _ hora: Int = 0, _ minuto: Int = 0) -> Date {
        calendario.date(from: DateComponents(year: ano, month: mes, day: dia, hour: hora, minute: minuto))!
    }

    func testPrazoEmDiasVenceNoFimDoDia() throws {
        let regra = try XCTUnwrap(RegraDeValidade(quantidade: 3, unidade: .dias))
        let resultado = CalculadoraDeValidade.calcular(
            manipuladoEm: data(2026, 8, 26, 14, 20), conservacao: .resfriado, regraDoProduto: regra
        )

        XCTAssertEqual(resultado.venceEm, data(2026, 8, 29, 23, 59))
    }

    func testPrazoEmHorasVenceNaHoraExata() throws {
        let regra = try XCTUnwrap(RegraDeValidade(quantidade: 4, unidade: .horas))
        let resultado = CalculadoraDeValidade.calcular(
            manipuladoEm: data(2026, 8, 26, 14, 20), conservacao: .ambiente, regraDoProduto: regra
        )

        XCTAssertEqual(resultado.venceEm, data(2026, 8, 26, 18, 20))
    }

    func testSemRegraCadastradaAplicaSugestaoMarcada() {
        let resultado = CalculadoraDeValidade.calcular(
            manipuladoEm: data(2026, 8, 26, 14, 20), conservacao: .congelado, regraDoProduto: nil
        )

        XCTAssertTrue(resultado.regraSugerida, "A tela precisa saber que a regra não foi confirmada")
        XCTAssertEqual(resultado.regraAplicada?.quantidade, 90)
        XCTAssertEqual(resultado.venceEm, data(2026, 11, 24, 23, 59))
    }

    func testDescongelamentoContaDoFimDoProcesso() {
        let regra = RegraDeValidade.sugestao(para: .descongelamento)
        XCTAssertEqual(regra.base, .fimDoDescongelamento)

        let resultado = CalculadoraDeValidade.calcular(
            manipuladoEm: data(2026, 8, 27, 8, 0), conservacao: .descongelamento, regraDoProduto: regra
        )
        XCTAssertEqual(resultado.venceEm, data(2026, 8, 28, 8, 0))
    }

    func testPrazoZeroNaoEAceito() {
        XCTAssertNil(RegraDeValidade(quantidade: 0, unidade: .dias))
    }

    func testSemaforoSeparaAsQuatroFaixas() {
        let agora = data(2026, 8, 26, 12, 0)

        XCTAssertEqual(SituacaoDeValidade.de(venceEm: agora.addingTimeInterval(-60), agora: agora), .vencido)
        XCTAssertEqual(SituacaoDeValidade.de(venceEm: agora.addingTimeInterval(47 * 3600), agora: agora), .venceEm48h)
        XCTAssertEqual(SituacaoDeValidade.de(venceEm: agora.addingTimeInterval(49 * 3600), agora: agora), .venceEm7Dias)
        XCTAssertEqual(SituacaoDeValidade.de(venceEm: agora.addingTimeInterval(30 * 86400), agora: agora), .noPrazo)
    }

    func testVencimentoExatamenteAgoraContaComoVencido() {
        let agora = data(2026, 8, 26, 12, 0)
        XCTAssertEqual(SituacaoDeValidade.de(venceEm: agora, agora: agora), .vencido)
    }

    func testResumoContaCadaLoteEmUmaUnicaFaixa() {
        let agora = data(2026, 8, 26, 12, 0)
        let resumo = ResumoDeValidades.de(
            vencimentos: [
                agora.addingTimeInterval(-86400),
                agora.addingTimeInterval(10 * 3600),
                agora.addingTimeInterval(30 * 3600),
                agora.addingTimeInterval(4 * 86400),
                agora.addingTimeInterval(60 * 86400)
            ],
            agora: agora
        )

        XCTAssertEqual(resumo.vencidos, 1)
        XCTAssertEqual(resumo.vencemEm48h, 2)
        XCTAssertEqual(resumo.vencemEm7Dias, 1)
        XCTAssertEqual(resumo.noPrazo, 1)
        XCTAssertEqual(resumo.total, 5)
        XCTAssertEqual(resumo.criticos, 3)
    }

    func testAlertaEscalonadoNaoRepeteDegrauEnviado() {
        let agora = data(2026, 8, 26, 8, 0)
        let vence = agora.addingTimeInterval(3 * 86400)

        XCTAssertEqual(Set(DegrauDeAlerta.pendentes(venceEm: vence, agora: agora)), [.d3, .d7])
        XCTAssertEqual(
            DegrauDeAlerta.pendentes(venceEm: vence, agora: agora, jaEnviados: [.d7]),
            [.d3]
        )
    }

    func testLoteVencidoCobraBaixaUmaUnicaVez() {
        let agora = data(2026, 8, 26, 8, 0)
        let vencido = agora.addingTimeInterval(-2 * 86400)

        XCTAssertEqual(DegrauDeAlerta.pendentes(venceEm: vencido, agora: agora), [.d0])
        XCTAssertTrue(DegrauDeAlerta.pendentes(venceEm: vencido, agora: agora, jaEnviados: [.d0]).isEmpty)
    }
}

final class LoteTests: XCTestCase {

    private let calendario = Calendar.brasileiro

    private func data(_ ano: Int, _ mes: Int, _ dia: Int) -> Date {
        calendario.date(from: DateComponents(year: ano, month: mes, day: dia))!
    }

    func testCodigoDeLoteNoFormatoImpresso() {
        XCTAssertEqual(GeradorDeLote.gerar(data: data(2026, 8, 26), sequencial: 7), "L-2608-07")
        XCTAssertEqual(GeradorDeLote.gerar(data: data(2026, 1, 1), sequencial: 1), "L-0101-01")
        XCTAssertEqual(GeradorDeLote.gerar(data: data(2026, 8, 26), sequencial: 107), "L-2608-107")
    }

    func testSequencialELidoDeVolta() {
        XCTAssertEqual(GeradorDeLote.sequencial(de: "L-2608-07"), 7)
        XCTAssertEqual(GeradorDeLote.sequencial(de: "L-2608-107"), 107)
        XCTAssertNil(GeradorDeLote.sequencial(de: "QR-DE-OUTRO-SISTEMA"))
        XCTAssertFalse(GeradorDeLote.valido("L-260807"))
    }

    func testProximoSequencialContinuaDeOndeODiaParou() {
        XCTAssertEqual(GeradorDeLote.proximoSequencial(codigosDoDia: ["L-2608-05", "L-2608-07"]), 8)
        XCTAssertEqual(GeradorDeLote.proximoSequencial(codigosDoDia: []), 1)
    }

    func testFaixaEvitaColisaoEntreAparelhos() throws {
        let aparelhoA = try XCTUnwrap(FaixaDeSequencial(data: data(2026, 8, 26), inicio: 1, fim: 2))
        let aparelhoB = try XCTUnwrap(FaixaDeSequencial(data: data(2026, 8, 26), inicio: 100, fim: 101))

        let a = try XCTUnwrap(aparelhoA.consumir())
        let b = try XCTUnwrap(aparelhoB.consumir())

        XCTAssertEqual(a.codigo, "L-2608-01")
        XCTAssertEqual(b.codigo, "L-2608-100")
        XCTAssertEqual(a.restante.restantes, 1)
    }

    func testFaixaEsgotadaDevolveNilEmVezDeRepetir() throws {
        let faixa = try XCTUnwrap(FaixaDeSequencial(data: data(2026, 8, 26), inicio: 1, fim: 1))
        let consumida = try XCTUnwrap(faixa.consumir()).restante

        XCTAssertTrue(consumida.esgotada)
        XCTAssertNil(consumida.consumir())
    }
}

final class VisitaTests: XCTestCase {

    private let roteiro = RoteiroRdc216.roteiro()
    private let agora = Date(timeIntervalSince1970: 1_787_000_000)
    private let ana = Id("prof-ana")
    private let marina = Id("prof-marina")

    func testRoteiroTemQuarentaEOitoItensEmDozeBlocos() {
        XCTAssertEqual(roteiro.itens.count, 48)
        XCTAssertEqual(roteiro.blocos.count, 12)
        XCTAssertEqual(Set(roteiro.itens.map(\.ordem)).count, roteiro.itens.count)
    }

    func testItemNaoSeAplicaSaiDoDenominador() {
        let score = ScoreDeConformidade.de(
            respostas: [.conforme, .conforme, .naoConforme, .naoSeAplica, .naoSeAplica]
        )

        XCTAssertEqual(score.avaliados, 3)
        XCTAssertEqual(score.respondidos, 5)
        XCTAssertEqual(score.percentual, 67)
    }

    func testRoteiroSoComNaoSeAplicaDevolveCem() {
        XCTAssertEqual(ScoreDeConformidade.de(respostas: [.naoSeAplica]).percentual, 100)
    }

    func testScoreDeNoventaEDoisCaiNaFaixaAdequada() {
        let score = ScoreDeConformidade(
            conformes: 44, naoConformes: 4, naoSeAplica: 0, naoRespondidos: 0
        )

        XCTAssertEqual(score.percentual, 92)
        XCTAssertEqual(score.faixa, .adequada)
        XCTAssertEqual(score.variacao(contra: 78), 14)
    }

    func testFaixasDeConformidadeSeparamPorCorte() {
        XCTAssertEqual(FaixaDeConformidade.de(percentual: 61), .critica)
        XCTAssertEqual(FaixaDeConformidade.de(percentual: 74), .atencao)
        XCTAssertEqual(FaixaDeConformidade.de(percentual: 92), .adequada)
        XCTAssertEqual(FaixaDeConformidade.de(percentual: 96), .excelente)
    }

    func testVisitaIncompletaNaoPodeSerEncerrada() {
        let visita = visitaCom(respondidos: 34)
        let pendencias = EncerramentoDaVisita.pendencias(visita: visita, roteiro: roteiro)

        XCTAssertFalse(EncerramentoDaVisita.podeEncerrar(visita: visita, roteiro: roteiro))
        XCTAssertEqual(pendencias.filter { $0.descricao.hasPrefix("Item sem resposta") }.count, 14)
    }

    func testNaoConformidadeSemFotoBarraOEncerramento() {
        let item = roteiro.itens[0]
        var visita = visitaCompleta()
        visita.respostas[item.id] = RespostaDeVisita(
            itemId: item.id, resposta: .naoConforme, respondidoEm: agora
        )

        let pendencias = EncerramentoDaVisita.pendencias(visita: visita, roteiro: roteiro)
        XCTAssertTrue(pendencias.contains { $0.descricao.hasPrefix("Não conformidade sem foto") })
    }

    func testNaoConformidadeComFotoLiberaOEncerramento() {
        let item = roteiro.itens[0]
        var visita = visitaCompleta()
        visita.respostas[item.id] = RespostaDeVisita(
            itemId: item.id,
            resposta: .naoConforme,
            anexos: [Anexo(caminhoLocal: "/dados/foto.jpg", capturadoEm: agora)],
            respondidoEm: agora
        )

        XCTAssertTrue(EncerramentoDaVisita.podeEncerrar(visita: visita, roteiro: roteiro))
    }

    func testSemAssinaturaNaoHaEncerramento() {
        var visita = visitaCompleta()
        visita.assinatura = nil

        XCTAssertTrue(
            EncerramentoDaVisita.pendencias(visita: visita, roteiro: roteiro)
                .contains { $0.descricao.contains("Assinatura") }
        )
    }

    func testSoODonoEscreveNaVisita() {
        let visita = visitaCom(respondidos: 5)

        XCTAssertTrue(visita.podeEditar(ana))
        XCTAssertFalse(visita.podeEditar(marina))
    }

    func testVisitaEncerradaNaoAceitaEscritaNemDoDono() {
        var visita = visitaCom(respondidos: 48)
        visita.situacao = .encerrada

        XCTAssertFalse(visita.podeEditar(ana))
    }

    func testConflitoDeDonoNaoMesclaEmSilencio() {
        let local = visitaCom(respondidos: 10)
        var noServidor = local
        noServidor = Visita(
            id: local.id, unidadeId: local.unidadeId, nomeDaUnidade: local.nomeDaUnidade,
            roteiroId: local.roteiroId, nomeDoRoteiro: local.nomeDoRoteiro, donoId: marina,
            iniciadaEm: local.iniciadaEm
        )

        guard case .perguntarAoUsuario = ResolucaoDeConflito.paraVisita(local: local, noServidor: noServidor) else {
            return XCTFail("Conflito de dono precisa ir para decisão da pessoa")
        }
    }

    func testRelatorioAgrupaPorBlocoECalculaScore() {
        let relatorio = RelatorioDeVisita.montar(
            visita: visitaCompleta(), roteiro: roteiro,
            profissional: "Ana Paula Ribeiro", registroProfissional: "CRN-3 12345"
        )

        XCTAssertEqual(relatorio.blocos.count, 12)
        XCTAssertEqual(relatorio.blocos.reduce(0) { $0 + $1.itens.count }, 48)
        XCTAssertEqual(relatorio.score.percentual, 100)
    }

    func testPrimeiraVisitaNaoInventaComparacao() {
        let relatorio = RelatorioDeVisita.montar(
            visita: visitaCompleta(), roteiro: roteiro,
            profissional: "Ana Paula Ribeiro", registroProfissional: nil
        )

        XCTAssertEqual(relatorio.variacao, "primeira visita")
    }

    // MARK: Apoio

    private func visitaCom(respondidos: Int, conformes: Int? = nil) -> Visita {
        let limite = conformes ?? respondidos
        var respostas: [Id: RespostaDeVisita] = [:]
        for (indice, item) in roteiro.itens.prefix(respondidos).enumerated() {
            respostas[item.id] = RespostaDeVisita(
                itemId: item.id,
                resposta: indice < limite ? .conforme : .naoConforme,
                respondidoEm: agora
            )
        }

        return Visita(
            id: Id("visita-1"),
            unidadeId: Id("unidade-bom-prato"),
            nomeDaUnidade: "Restaurante Bom Prato",
            roteiroId: roteiro.id,
            nomeDoRoteiro: roteiro.nome,
            donoId: ana,
            iniciadaEm: agora,
            respostas: respostas
        )
    }

    private func visitaCompleta() -> Visita {
        var visita = visitaCom(respondidos: 48)
        visita.assinatura = Assinatura(
            nomeDeQuemRecebeu: "C. Nogueira", cargo: "Gerente", coletadaEm: agora
        )
        return visita
    }
}

/// A coluna de prazo da fila de ações — os mesmos casos do Kotlin.
///
/// `rotuloDeDias` é o vocabulário que a tela inicial e a lista de validades
/// dividem: duas grafias para «venceu ontem» fariam a pessoa parar para
/// traduzir. Os números escritos aqui são os mesmos do `TemperaturaTest.kt`, e é
/// isso que faz deste um espelho e não um segundo teste.
final class ColunaDePrazoTests: XCTestCase {

    func testRotuloDeDiasFalaAMesmaLinguaDaListaDeValidades() {
        XCTAssertEqual(rotuloDeDias(-1), "−1d")
        XCTAssertEqual(rotuloDeDias(0), "hoje")
        XCTAssertEqual(rotuloDeDias(21), "21d")
    }

    func testLeituraDoDesvioSaiFormatadaComoNaEtiqueta() {
        XCTAssertEqual(FormatoBr.temperatura(58.0, casas: 1), "58,0°C")
        XCTAssertEqual(FormatoBr.temperatura(-17.1, casas: 1), "−17,1°C")
    }

    /// Medir no turno da manhã é o turno inteiro: prazo nenhum é mais honesto
    /// que um número inventado.
    func testAcaoSemNumeroNaoInventaPrazo() {
        let medir = AcaoPendente(
            tipo: .medir,
            titulo: "Medir geladeira 01",
            detalhe: "turno da manhã",
            referencia: Id("eq-1"),
            urgente: false
        )

        XCTAssertNil(medir.prazo)
        XCTAssertEqual(medir.horizonte, .estaSemana)
    }

    func testAcaoUrgenteEntraNoHorizonteDeAgora() {
        let descartar = AcaoPendente(
            tipo: .descartar,
            titulo: "Descartar molho bechamel",
            detalhe: "L-2408-02 · Geladeira 2",
            referencia: Id("lote-1"),
            urgente: true,
            prazo: "−1d"
        )

        XCTAssertEqual(descartar.prazo, "−1d")
        XCTAssertEqual(descartar.horizonte, .agora)
    }
}

/// O motivo da reimpressão entrou no item da fila em 05/11/2026: a fila gravada
/// antes, sem o campo, continua sendo lida, e o motivo vai e volta pelo JSON.
final class ItemDeImpressaoTests: XCTestCase {
    func testFilaGravadaSemMotivoContinuaLegivel() throws {
        let item = ItemDeImpressao(loteId: Id("lote-1"), descricao: "Molho · 2 etiquetas", quantidade: 2)
        var objeto = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode([item])) as? [[String: Any]])
        objeto[0].removeValue(forKey: "motivo")
        let antigo = try JSONDecoder().decode([ItemDeImpressao].self, from: JSONSerialization.data(withJSONObject: objeto))
        XCTAssertEqual(antigo.first?.motivo, nil)
        XCTAssertEqual(antigo.first?.quantidade, 2)
    }

    func testMotivoDaReimpressaoVaiEVoltaPeloJson() throws {
        let item = ItemDeImpressao(loteId: Id("lote-1"), descricao: "Molho", quantidade: 1,
                                   motivo: MotivoDeReimpressao.etiquetaDanificada.rawValue)
        let lido = try JSONDecoder().decode(ItemDeImpressao.self, from: JSONEncoder().encode(item))
        XCTAssertEqual(lido.motivo.flatMap(MotivoDeReimpressao.init(rawValue:)), .etiquetaDanificada)
    }
}
