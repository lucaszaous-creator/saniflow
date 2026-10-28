import XCTest
@testable import SaniflowKit

/// Os mesmos casos de `ModelosDeVisitaTest.kt`.
final class ModelosDeVisitaTests: XCTestCase {

    private let agora = Date(timeIntervalSince1970: 1_793_000_000)

    private func item(_ ordem: Int, _ tipo: TipoDeItem = .conformidade, bloco: String = "Geral") -> ItemDeRoteiro {
        ItemDeRoteiro(id: Id("item-\(ordem)"), ordem: ordem, bloco: bloco, titulo: "Item \(ordem)", texto: "Texto \(ordem)", tipo: tipo)
    }

    private func visita(_ roteiro: Roteiro, _ respostas: [String: RespostaDeItem], encerrada: Bool = true) -> Visita {
        Visita(
            unidadeId: Id("u"), nomeDaUnidade: "Unidade", roteiroId: roteiro.id, nomeDoRoteiro: roteiro.nome,
            donoId: Id("p"), iniciadaEm: agora, encerradaEm: encerrada ? agora : nil,
            respostas: Dictionary(uniqueKeysWithValues: respostas.map { id, r in
                (Id(id), RespostaDeVisita(itemId: Id(id), resposta: r, respondidoEm: agora))
            })
        )
    }

    func testRdc216EModeloDoSistemaPublicadoEVigente() {
        let rdc = RoteiroRdc216.roteiro()
        XCTAssertTrue(rdc.doSistema)
        XCTAssertEqual(rdc.situacao, .publicado)
        XCTAssertEqual(ModelosDeVisita.vigentes([rdc]), [rdc])
        XCTAssertFalse(ModelosDeVisita.podeMudar(rdc, para: .arquivado))
    }

    func testDuplicarARdc216GeraIdsNovosEGuardaAOrigem() throws {
        let rdc = RoteiroRdc216.roteiro()
        let copia = RascunhoDeRoteiro.duplicar(rdc)
        XCTAssertEqual(copia.versao, 1)
        XCTAssertNil(copia.substituiVersao)
        XCTAssertEqual(copia.origemId, rdc.id)
        XCTAssertEqual(copia.itens.count, 48)
        XCTAssertFalse(copia.itens.contains { $0.id.valor.hasPrefix("rdc216-") })
        let convertido = try XCTUnwrap(ValidacaoDeRoteiro.converter(copia))
        XCTAssertEqual(convertido.situacao, .rascunho)
        XCTAssertEqual(convertido.blocos, rdc.blocos)
    }

    func testVigenteEOUltimoPublicadoDaLinhagem() {
        let v1 = Roteiro(id: Id("v1"), nome: "A", itens: [item(1)])
        let v2 = Roteiro(id: Id("v2"), nome: "A", versao: 2, itens: [item(1)], substituiVersao: v1.id)
        XCTAssertEqual(ModelosDeVisita.vigentes([v1, v2]), [v2])
        XCTAssertEqual(ModelosDeVisita.linhagem(v1, [v1, v2]), [v1.id, v2.id])
        XCTAssertEqual(ModelosDeVisita.raiz(v2.id, [v1, v2]), v1.id)
        XCTAssertFalse(ModelosDeVisita.podeCriarNovaVersao(v1, [v1, v2]))
    }

    func testValidacaoRecusaFaixaInvertidaOpcoesInsuficientesETituloRepetido() {
        let rascunho = RascunhoDeRoteiro(nome: "Câmaras", itens: [
            RascunhoDeItem(bloco: "Frio", titulo: "Câmara 1", tipo: .numero, minimo: "5", maximo: "0"),
            RascunhoDeItem(bloco: "Frio", titulo: "Câmara 1"),
            RascunhoDeItem(bloco: "Frio", titulo: "Porta", tipo: .multiplaEscolha, opcoes: "Fechada"),
            RascunhoDeItem(bloco: "Frio", titulo: "Sonda", tipo: .numero)
        ])
        XCTAssertEqual(
            ValidacaoDeRoteiro.validar(rascunho).map(\.campo),
            ["item:0:faixa", "item:1:titulo", "item:2:opcoes", "item:3:faixa"]
        )
    }

    func testConverterLeFaixaComVirgulaEOpcoesMarcadas() throws {
        let roteiro = try XCTUnwrap(ValidacaoDeRoteiro.converter(RascunhoDeRoteiro(nome: "Equipamentos", itens: [
            RascunhoDeItem(bloco: "Frio", titulo: "Geladeira", tipo: .numero, maximo: "5,0", unidade: "°C"),
            RascunhoDeItem(bloco: "Frio", titulo: "Câmara", tipo: .multiplaEscolha, opcoes: "Funcionando\nDesligada *")
        ])))
        XCTAssertEqual(roteiro.itens[0].faixa, FaixaNumerica(minimo: nil, maximo: 5, unidade: "°C"))
        XCTAssertEqual(roteiro.itens[0].faixa?.rotulo(), "até 5 °C")
        XCTAssertEqual(roteiro.itens[1].opcoes, [OpcaoDeEscolha(rotulo: "Funcionando", conforme: true), OpcaoDeEscolha(rotulo: "Desligada", conforme: false)])
        XCTAssertEqual(RascunhoDeRoteiro.editar(roteiro).itens[1].opcoes, "Funcionando\nDesligada *")
    }

    func testRespostaTipadaClassificaCadaTipo() {
        let numero = ItemDeRoteiro(id: Id("n"), ordem: 1, bloco: "B", titulo: "T", texto: "T", tipo: .numero,
                                   faixa: FaixaNumerica(minimo: 0, maximo: 5, unidade: "°C"))
        XCTAssertEqual(RespostaTipada.classificar(numero, "5,0"), .valida(.conforme, valor: "5"))
        XCTAssertEqual(RespostaTipada.classificar(numero, "5,1"), .valida(.naoConforme, valor: "5.1"))
        XCTAssertEqual(RespostaTipada.rotuloDoValor(numero, "5.1"), "5,1 °C")

        let simRuim = ItemDeRoteiro(ordem: 2, bloco: "B", titulo: "T", texto: "T", tipo: .simNao, naoConformeQuandoSim: true)
        XCTAssertEqual(RespostaTipada.classificar(simRuim, "sim"), .valida(.naoConforme, valor: "sim"))

        let texto = item(4, .texto)
        XCTAssertEqual(RespostaTipada.classificar(texto, " Tudo limpo "), .valida(.registrado, valor: "Tudo limpo"))
        XCTAssertTrue(RespostaTipada.coerente(numero, .naoConforme, "7"))
        XCTAssertFalse(RespostaTipada.coerente(numero, .conforme, "7"))
    }

    func testItensInformativosFicamForaDaNota() {
        let roteiro = Roteiro(nome: "A", itens: [item(1), item(2), item(3, .texto)])
        let score = ScoreDeConformidade.de(
            visita: visita(roteiro, ["item-1": .conforme, "item-2": .naoConforme, "item-3": .registrado]), roteiro: roteiro
        )
        XCTAssertEqual(score.percentual, 50)
        XCTAssertEqual(score.respondidos, 3)
        XCTAssertTrue(score.completo)
    }

    func testItemExtraNoRelatorioSemMudarANota() {
        let roteiro = Roteiro(nome: "A", itens: [item(1)])
        let extra = ItemDeRoteiro(id: Id("extra-1"), ordem: 1, bloco: blocoDeExtras, titulo: "Extra", texto: "Extra")
        var v = visita(roteiro, ["item-1": .conforme, "extra-1": .naoConforme])
        v.itensExtras = [extra]
        let relatorio = RelatorioDeVisita.montar(visita: v, roteiro: roteiro, profissional: "Ana", registroProfissional: nil)
        XCTAssertEqual(relatorio.score.percentual, 100)
        XCTAssertEqual(relatorio.blocos.last?.extra, true)
        XCTAssertTrue(EncerramentoDaVisita.pendencias(visita: visita(roteiro, [:], encerrada: false), roteiro: roteiro)
            .contains { $0.itemId == Id("item-1") })
    }

    func testComparativoEntreVersoesSoComparaItensEmComum() {
        let v1 = Roteiro(id: Id("v1"), nome: "A", itens: [item(1), item(2)])
        let v2 = Roteiro(id: Id("v2"), nome: "A", versao: 2, itens: [item(1), item(3, bloco: "Novo")], substituiVersao: v1.id)
        let antes = visita(v1, ["item-1": .naoConforme, "item-2": .naoConforme])
        let depois = visita(v2, ["item-1": .naoConforme, "item-3": .conforme])
        let comparativo = Comparativo.entre(anterior: antes, roteiroAnterior: v1, atual: depois, roteiro: v2)
        XCTAssertEqual(comparativo.reincidentes.map(\.itemId), [Id("item-1")])
        XCTAssertTrue(comparativo.resolvidos.isEmpty)
        XCTAssertNil(comparativo.blocos.first { $0.bloco == "Novo" }?.antes)
    }
}
