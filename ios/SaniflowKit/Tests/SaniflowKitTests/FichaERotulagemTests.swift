import XCTest
@testable import SaniflowKit

/// A ficha do purê de batata rústico é a que o site mostra na seção de receitas.
/// Os números conferidos aqui são exatamente os que aparecem no mockup — e os
/// mesmos que o teste equivalente do núcleo Kotlin verifica.
final class FichaTecnicaTests: XCTestCase {

    private var batata: Insumo!
    private var leite: Insumo!
    private var manteiga: Insumo!
    private var sal: Insumo!
    private var calculada: FichaCalculada!

    override func setUpWithError() throws {
        batata = Insumo(
            id: Id("insumo-batata"),
            nome: "Batata asterix",
            preco: try XCTUnwrap(Preco(valor: .deReais(4.50), por: Quantidade(1, .quilo))),
            composicaoPor100: ComposicaoNutricional(
                valorEnergeticoKcal: 77, carboidratosTotaisG: 17.5, acucaresTotaisG: 0.8,
                proteinasG: 2, gordurasTotaisG: 0.1, fibraAlimentarG: 2.2, sodioMg: 6
            )
        )
        leite = Insumo(
            id: Id("insumo-leite"),
            nome: "Leite integral",
            preco: try XCTUnwrap(Preco(valor: .deReais(7.00), por: Quantidade(1, .litro))),
            composicaoPor100: ComposicaoNutricional(
                valorEnergeticoKcal: 61, carboidratosTotaisG: 4.7, acucaresTotaisG: 4.7,
                proteinasG: 3.2, gordurasTotaisG: 3.3, gordurasSaturadasG: 1.9, sodioMg: 43
            ),
            densidade: 1.03,
            alergenicos: [.leite]
        )
        manteiga = Insumo(
            id: Id("insumo-manteiga"),
            nome: "Manteiga sem sal",
            preco: try XCTUnwrap(Preco(valor: .deReais(35.00), por: Quantidade(1, .quilo))),
            composicaoPor100: ComposicaoNutricional(
                valorEnergeticoKcal: 717, carboidratosTotaisG: 0.1, proteinasG: 0.9,
                gordurasTotaisG: 81, gordurasSaturadasG: 51, gordurasTransG: 3.3, sodioMg: 11
            ),
            alergenicos: [.leite]
        )
        sal = Insumo(
            id: Id("insumo-sal"),
            nome: "Sal refinado",
            preco: try XCTUnwrap(Preco(valor: .deReais(2.00), por: Quantidade(1, .quilo))),
            composicaoPor100: ComposicaoNutricional(sodioMg: 38_758)
        )

        calculada = FichaCalculada(
            ficha: try XCTUnwrap(fichaDoPure()),
            insumos: Dictionary(uniqueKeysWithValues: [batata, leite, manteiga, sal].map { ($0.id, $0) })
        )
    }

    private func fichaDoPure(gramasDeManteiga: Double = 400) -> FichaTecnica? {
        FichaTecnica(
            id: Id("ficha-pure"),
            unidadeId: Id("unidade-vila-nova"),
            nome: "Purê de batata rústico",
            tipo: "Acompanhamento",
            versao: 3,
            porcoes: 40,
            rendimento: Quantidade(8000, .grama),
            tempoDePreparoEmMinutos: 45,
            conservacao: .resfriado,
            validadeEmDias: 3,
            ingredientes: [
                IngredienteDaFicha(
                    insumoId: batata.id, nome: batata.nome,
                    quantidadeBruta: Quantidade(6000, .grama), fatorDeCorrecao: 1.18
                ),
                IngredienteDaFicha(
                    insumoId: leite.id, nome: leite.nome,
                    quantidadeBruta: Quantidade(1200, .mililitro)
                ),
                IngredienteDaFicha(
                    insumoId: manteiga.id, nome: manteiga.nome,
                    quantidadeBruta: Quantidade(gramasDeManteiga, .grama)
                ),
                IngredienteDaFicha(
                    insumoId: sal.id, nome: sal.nome,
                    quantidadeBruta: Quantidade(60, .grama)
                )
            ].compactMap { $0 }
        )
    }

    func testCustoDeCadaIngredienteConfereComOMockup() {
        let porNome = Dictionary(
            uniqueKeysWithValues: calculada.linhas.map { ($0.ingrediente.nome, $0) }
        )

        XCTAssertEqual(porNome["Batata asterix"]?.custo.formatado(), "R$ 27,00")
        XCTAssertEqual(porNome["Leite integral"]?.custo.formatado(), "R$ 8,40")
        XCTAssertEqual(porNome["Manteiga sem sal"]?.custo.formatado(), "R$ 14,00")
        XCTAssertEqual(porNome["Sal refinado"]?.custo.formatado(), "R$ 0,12")
    }

    func testCustoTotalEPorPorcaoConferemComOMockup() {
        XCTAssertEqual(calculada.custoTotal.formatado(), "R$ 49,52")
        XCTAssertEqual(calculada.custoPorPorcao.formatado(), "R$ 1,24")
    }

    func testPrecoSugeridoUsaOCmvAlvo() {
        XCTAssertEqual(calculada.precoSugerido(cmvAlvo: 0.30).formatado(), "R$ 4,13")
        XCTAssertEqual(calculada.precoSugerido(cmvAlvo: 0.40).formatado(), "R$ 3,10")
    }

    func testCustoIncideSobreOPesoBruto() throws {
        let linha = try XCTUnwrap(calculada.linhas.first { $0.ingrediente.nome == "Batata asterix" })

        XCTAssertEqual(linha.ingrediente.quantidadeBruta.valor, 6000)
        XCTAssertLessThan(linha.ingrediente.quantidadeLiquida.valor, 5100)
        XCTAssertEqual(linha.custo, .deReais(27))
    }

    func testFatorDeCorrecaoMedioEPonderado() {
        XCTAssertTrue(
            (1.10...1.15).contains(calculada.fatorDeCorrecaoMedio),
            "Fator médio inesperado: \(calculada.fatorDeCorrecaoMedio)"
        )
    }

    func testPesoDaPorcaoSaiDoRendimento() {
        XCTAssertEqual(calculada.ficha.pesoDaPorcao.valor, 200)
        XCTAssertEqual(calculada.ficha.pesoDaPorcao.unidade, .grama)
    }

    func testComposicaoPorCemGramasUsaORendimentoFinal() {
        let por100 = calculada.composicaoPor100

        XCTAssertEqual(por100.valorEnergeticoKcal, 93.9, accuracy: 1.5)
        XCTAssertGreaterThan(por100.sodioMg, 250)
    }

    func testComposicaoPorPorcaoEODobroDaDeCemGramas() {
        let por100 = calculada.composicaoPor100
        let porPorcao = calculada.composicaoPorPorcao

        XCTAssertEqual(porPorcao.valorEnergeticoKcal, por100.valorEnergeticoKcal * 2, accuracy: 0.01)
        XCTAssertEqual(porPorcao.sodioMg, por100.sodioMg * 2, accuracy: 0.01)
    }

    func testLeiteEManteigaFazemAFichaDeclararLeite() {
        XCTAssertEqual(calculada.alergenicos, [.leite])
    }

    func testInsumoApagadoNaoDerrubaAFichaMasFicaSinalizado() throws {
        var insumos = Dictionary(
            uniqueKeysWithValues: [batata, leite, manteiga, sal].map { ($0!.id, $0!) }
        )
        insumos.removeValue(forKey: manteiga.id)

        let semManteiga = FichaCalculada(ficha: try XCTUnwrap(fichaDoPure()), insumos: insumos)

        XCTAssertEqual(semManteiga.ingredientesSemInsumo.count, 1)
        XCTAssertLessThan(semManteiga.custoTotal, calculada.custoTotal)
    }

    func testConversaoDeVolumeParaMassaUsaADensidade() throws {
        let umLitro = Quantidade(1000, .mililitro)
        let emGramas = try XCTUnwrap(umLitro.convertida(para: .grama, densidade: leite.densidade))

        XCTAssertEqual(emGramas.valor, 1030, accuracy: 0.001)
    }

    func testFatorDeCorrecaoMenorQueUmERecusado() {
        XCTAssertNil(
            IngredienteDaFicha(
                insumoId: batata.id, nome: batata.nome,
                quantidadeBruta: Quantidade(1, .quilo), fatorDeCorrecao: 0.9
            )
        )
    }
}

final class RotulagemTests: XCTestCase {

    func testNutrienteAbaixoDeMeioGramaEZero() {
        XCTAssertEqual(ArredondamentoDeRotulo.gramas(0.4), 0)
        XCTAssertEqual(ArredondamentoDeRotulo.gramas(0.5), 0.5)
    }

    func testAteDezGramasUsaUmaCasaDecimal() {
        XCTAssertEqual(ArredondamentoDeRotulo.gramas(1.24), 1.2, accuracy: 0.0001)
        XCTAssertEqual(ArredondamentoDeRotulo.gramas(9.88), 9.9, accuracy: 0.0001)
        XCTAssertEqual(ArredondamentoDeRotulo.gramas(27.6), 28)
    }

    func testSodioArredondaEmDegraus() {
        XCTAssertEqual(ArredondamentoDeRotulo.sodio(4), 0)
        XCTAssertEqual(ArredondamentoDeRotulo.sodio(103), 105)
        XCTAssertEqual(ArredondamentoDeRotulo.sodio(417), 420)
    }

    func testNumeroDoRotuloUsaVirgulaDecimal() {
        XCTAssertEqual(ArredondamentoDeRotulo.formata(1.24), "1,2")
        XCTAssertEqual(ArredondamentoDeRotulo.formata(97), "97")
        XCTAssertEqual(ArredondamentoDeRotulo.formata(0), "0")
    }

    func testPercentualDiarioEInteiro() {
        let vd = ValoresDiariosDeReferencia.padrao

        XCTAssertEqual(ArredondamentoDeRotulo.percentualDiario(194, referencia: vd.valorEnergeticoKcal), 10)
        XCTAssertEqual(ArredondamentoDeRotulo.percentualDiario(28, referencia: vd.carboidratosTotaisG), 9)
        XCTAssertEqual(ArredondamentoDeRotulo.percentualDiario(4.8, referencia: vd.gordurasSaturadasG), 22)
        XCTAssertEqual(ArredondamentoDeRotulo.percentualDiario(3.6, referencia: vd.fibraAlimentarG), 14)
    }

    func testTabelaTrazAsDezLinhasNaOrdemDoRotulo() {
        let linhas = TabelaNutricional.linhas(por100: .zero, porPorcao: .zero, vd: .padrao)

        XCTAssertEqual(
            linhas.map(\.nutriente),
            [
                "Valor energético", "Carboidratos totais", "Açúcares totais",
                "Açúcares adicionados", "Proteínas", "Gorduras totais",
                "Gorduras saturadas", "Gorduras trans", "Fibra alimentar", "Sódio"
            ]
        )
    }

    func testNutrienteSemValorDiarioNaoMostraPercentual() {
        let linhas = TabelaNutricional.linhas(
            por100: ComposicaoNutricional(acucaresTotaisG: 1.2, gordurasTotaisG: 4),
            porPorcao: ComposicaoNutricional(acucaresTotaisG: 2.4, gordurasTotaisG: 8),
            vd: .padrao
        )

        let acucares = linhas.first { $0.nutriente == "Açúcares totais" }
        XCTAssertNil(acucares?.percentualDiario)
        XCTAssertEqual(acucares?.textoPercentual, "—")
    }

    func testSolidoUltrapassaOLimiarDeSodio() {
        let resultado = DeclaracaoFrontal.avaliar(
            por100: ComposicaoNutricional(sodioMg: 650), estado: .solido
        )

        XCTAssertEqual(resultado.selos, [.altoEmSodio])
        XCTAssertEqual(resultado.resumo, "1 selo aplicável · RDC 429/2020")
    }

    func testMesmoValorEmLiquidoPesaMais() {
        let composicao = ComposicaoNutricional(gordurasTotaisG: 10, gordurasSaturadasG: 4)

        XCTAssertTrue(DeclaracaoFrontal.avaliar(por100: composicao, estado: .solido).selos.isEmpty)
        XCTAssertEqual(
            DeclaracaoFrontal.avaliar(por100: composicao, estado: .liquido).selos,
            [.altoEmGorduraSaturada]
        )
    }

    func testExatamenteNoLimiarJaLevaSelo() {
        let resultado = DeclaracaoFrontal.avaliar(
            por100: ComposicaoNutricional(
                carboidratosTotaisG: 20, acucaresTotaisG: 15, acucaresAdicionadosG: 15
            ),
            estado: .solido
        )

        XCTAssertEqual(resultado.selos, [.altoEmAcucarAdicionado])
    }

    func testQuaseNoLimiteAvisaAntesDaImpressao() {
        let resultado = DeclaracaoFrontal.avaliar(
            por100: ComposicaoNutricional(sodioMg: 570), estado: .solido
        )

        XCTAssertTrue(resultado.selos.isEmpty)
        XCTAssertEqual(resultado.quaseNoLimite, [.altoEmSodio])
    }

    func testOsTresSelosSaemNaOrdemDoRegulamento() {
        let resultado = DeclaracaoFrontal.avaliar(
            por100: ComposicaoNutricional(
                carboidratosTotaisG: 40, acucaresTotaisG: 20, acucaresAdicionadosG: 20,
                gordurasTotaisG: 20, gordurasSaturadasG: 10, sodioMg: 900
            ),
            estado: .solido
        )

        XCTAssertEqual(
            resultado.selos,
            [.altoEmAcucarAdicionado, .altoEmGorduraSaturada, .altoEmSodio]
        )
    }

    func testVariosAlergenicosEntramEmListaComEAntesDoUltimo() {
        let resultado = DeclaracaoDeAlergenicos.Resultado(
            contem: [.leite, .ovos, .soja], podeConter: [],
            contemGluten: false, podeConterGluten: false
        )

        XCTAssertEqual(resultado.textoContem, "ALÉRGICOS: CONTÉM LEITE, OVOS E SOJA.")
    }

    func testTrigoDisparaAFraseDeGluten() {
        let resultado = DeclaracaoDeAlergenicos.Resultado(
            contem: [.trigo], podeConter: [], contemGluten: true, podeConterGluten: false
        )

        XCTAssertEqual(resultado.textoGluten, "CONTÉM GLÚTEN.")
        XCTAssertEqual(resultado.linhas.count, 2)
    }

    func testFraseDeGlutenApareceMesmoSemAlergenico() {
        let resultado = DeclaracaoDeAlergenicos.Resultado(
            contem: [], podeConter: [], contemGluten: false, podeConterGluten: false
        )

        XCTAssertEqual(resultado.linhas, ["NÃO CONTÉM GLÚTEN."])
    }
}
