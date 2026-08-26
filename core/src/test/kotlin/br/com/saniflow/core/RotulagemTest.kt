package br.com.saniflow.core

import br.com.saniflow.core.ficha.Alergenico
import br.com.saniflow.core.ficha.ComposicaoNutricional
import br.com.saniflow.core.ficha.FichaCalculada
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.IngredienteDaFicha
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.modelo.Dinheiro
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Preco
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.UnidadeDeMedida
import br.com.saniflow.core.rotulagem.ArredondamentoDeRotulo
import br.com.saniflow.core.rotulagem.DeclaracaoDeAlergenicos
import br.com.saniflow.core.rotulagem.DeclaracaoFrontal
import br.com.saniflow.core.rotulagem.EstadoFisico
import br.com.saniflow.core.rotulagem.SeloFrontal
import br.com.saniflow.core.rotulagem.TabelaNutricional
import br.com.saniflow.core.rotulagem.ValoresDiariosDeReferencia
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RotulagemTest {

    // ── Arredondamento ────────────────────────────────────────────────────

    @Test
    fun `nutriente abaixo de meio grama e declarado como zero`() {
        assertEquals(0.0, ArredondamentoDeRotulo.gramas(0.4))
        assertEquals(0.5, ArredondamentoDeRotulo.gramas(0.5))
    }

    @Test
    fun `ate dez gramas usa uma casa decimal e acima disso vira inteiro`() {
        assertEquals(1.2, ArredondamentoDeRotulo.gramas(1.24))
        assertEquals(9.9, ArredondamentoDeRotulo.gramas(9.88))
        assertEquals(28.0, ArredondamentoDeRotulo.gramas(27.6))
    }

    @Test
    fun `sodio arredonda em degraus para nao dar falsa precisao`() {
        assertEquals(0.0, ArredondamentoDeRotulo.sodio(4.0))
        assertEquals(105.0, ArredondamentoDeRotulo.sodio(103.0))
        assertEquals(420.0, ArredondamentoDeRotulo.sodio(417.0))
    }

    @Test
    fun `numero do rotulo usa virgula decimal`() {
        assertEquals("1,2", ArredondamentoDeRotulo.formata(1.24))
        assertEquals("97", ArredondamentoDeRotulo.formata(97.0))
        assertEquals("0", ArredondamentoDeRotulo.formata(0.0))
    }

    @Test
    fun `percentual diario e inteiro e usa a tabela informada`() {
        val vd = ValoresDiariosDeReferencia.PADRAO
        assertEquals(10, ArredondamentoDeRotulo.percentualDiario(194.0, vd.valorEnergeticoKcal))
        assertEquals(9, ArredondamentoDeRotulo.percentualDiario(28.0, vd.carboidratosTotaisG))
        assertEquals(22, ArredondamentoDeRotulo.percentualDiario(4.8, vd.gordurasSaturadasG))
        assertEquals(14, ArredondamentoDeRotulo.percentualDiario(3.6, vd.fibraAlimentarG))
    }

    @Test
    fun `nutriente sem valor diario nao mostra percentual`() {
        val linhas = TabelaNutricional.linhas(
            ComposicaoNutricional(acucaresTotaisG = 1.2, gordurasTotaisG = 4.0, gordurasTransG = 0.0),
            ComposicaoNutricional(acucaresTotaisG = 2.4, gordurasTotaisG = 8.0, gordurasTransG = 0.0),
            ValoresDiariosDeReferencia.PADRAO
        )

        val acucaresTotais = linhas.first { it.nutriente == "Açúcares totais" }
        val trans = linhas.first { it.nutriente == "Gorduras trans" }

        assertNull(acucaresTotais.percentualDiario)
        assertEquals("—", acucaresTotais.textoPercentual())
        assertNull(trans.percentualDiario)
    }

    // ── Tabela ────────────────────────────────────────────────────────────

    @Test
    fun `tabela traz as dez linhas obrigatorias na ordem do rotulo`() {
        val linhas = TabelaNutricional.linhas(
            ComposicaoNutricional.ZERO, ComposicaoNutricional.ZERO, ValoresDiariosDeReferencia.PADRAO
        )

        assertEquals(
            listOf(
                "Valor energético", "Carboidratos totais", "Açúcares totais",
                "Açúcares adicionados", "Proteínas", "Gorduras totais",
                "Gorduras saturadas", "Gorduras trans", "Fibra alimentar", "Sódio"
            ),
            linhas.map { it.nutriente }
        )
    }

    @Test
    fun `cabecalho da tabela descreve porcao e medida caseira`() {
        val tabela = TabelaNutricional.de(fichaDoPure(), medidaCaseira = "1 concha")

        assertEquals("Porções por embalagem: 40 porções", tabela.cabecalhoDasPorcoes())
        assertEquals("Porção de 200 g (1 concha)", tabela.cabecalhoDaPorcao())
    }

    @Test
    fun `tabela sai da ficha e acompanha a versao dela`() {
        val tabela = TabelaNutricional.de(fichaDoPure())

        assertEquals("Purê de batata rústico", tabela.nomeDaPreparacao)
        assertEquals(3, tabela.versaoDaFicha)
        assertEquals(ValoresDiariosDeReferencia.PADRAO.versao, tabela.valoresDiarios.versao)
    }

    @Test
    fun `trocar um ingrediente muda a tabela sem ninguem digitar nada`() {
        val original = TabelaNutricional.de(fichaDoPure())
        val comMaisManteiga = TabelaNutricional.de(fichaDoPure(gramasDeManteiga = 1200.0))

        val saturadaOriginal = original.linhas.first { it.nutriente == "Gorduras saturadas" }.por100
        val saturadaDepois = comMaisManteiga.linhas.first { it.nutriente == "Gorduras saturadas" }.por100

        assertTrue(saturadaDepois > saturadaOriginal)
    }

    // ── Declaração frontal ────────────────────────────────────────────────

    @Test
    fun `solido ultrapassa o limiar de sodio e recebe o selo`() {
        val resultado = DeclaracaoFrontal.avaliar(
            ComposicaoNutricional(sodioMg = 650.0), EstadoFisico.SOLIDO
        )

        assertEquals(listOf(SeloFrontal.ALTO_EM_SODIO), resultado.selos)
        assertEquals("1 selo aplicável · RDC 429/2020", resultado.resumo())
    }

    @Test
    fun `mesmo valor em liquido pesa mais porque o limiar e metade`() {
        val composicao = ComposicaoNutricional(gordurasSaturadasG = 4.0, gordurasTotaisG = 10.0)

        assertTrue(DeclaracaoFrontal.avaliar(composicao, EstadoFisico.SOLIDO).selos.isEmpty())
        assertEquals(
            listOf(SeloFrontal.ALTO_EM_GORDURA_SATURADA),
            DeclaracaoFrontal.avaliar(composicao, EstadoFisico.LIQUIDO).selos
        )
    }

    @Test
    fun `exatamente no limiar ja leva selo`() {
        val resultado = DeclaracaoFrontal.avaliar(
            ComposicaoNutricional(
                acucaresTotaisG = 15.0,
                acucaresAdicionadosG = 15.0,
                carboidratosTotaisG = 20.0
            ),
            EstadoFisico.SOLIDO
        )

        assertEquals(listOf(SeloFrontal.ALTO_EM_ACUCAR_ADICIONADO), resultado.selos)
    }

    @Test
    fun `quase no limite avisa antes de a arte ir para impressao`() {
        val resultado = DeclaracaoFrontal.avaliar(
            ComposicaoNutricional(sodioMg = 570.0), EstadoFisico.SOLIDO
        )

        assertTrue(resultado.selos.isEmpty())
        assertEquals(listOf(SeloFrontal.ALTO_EM_SODIO), resultado.quaseNoLimite())
    }

    @Test
    fun `os tres selos saem na ordem do regulamento`() {
        val resultado = DeclaracaoFrontal.avaliar(
            ComposicaoNutricional(
                carboidratosTotaisG = 40.0,
                acucaresTotaisG = 20.0,
                acucaresAdicionadosG = 20.0,
                gordurasTotaisG = 20.0,
                gordurasSaturadasG = 10.0,
                sodioMg = 900.0
            ),
            EstadoFisico.SOLIDO
        )

        assertEquals(
            listOf(
                SeloFrontal.ALTO_EM_ACUCAR_ADICIONADO,
                SeloFrontal.ALTO_EM_GORDURA_SATURADA,
                SeloFrontal.ALTO_EM_SODIO
            ),
            resultado.selos
        )
        assertEquals("3 selos aplicáveis · RDC 429/2020", resultado.resumo())
    }

    @Test
    fun `o pure do mockup nao atinge nenhum limiar da lupa`() {
        // O site desenha dois selos nesta preparação; o cálculo pela norma diz
        // que nenhum se aplica. O dado do site é ilustrativo — a regra é esta.
        val resultado = DeclaracaoFrontal.avaliar(fichaDoPure())

        assertFalse(resultado.temSelo)
    }

    // ── Alergênicos ───────────────────────────────────────────────────────

    @Test
    fun `declaracao de alergenicos e montada a partir dos insumos`() {
        val resultado = DeclaracaoDeAlergenicos.de(fichaDoPure())

        assertEquals("ALÉRGICOS: CONTÉM LEITE.", resultado.textoContem())
        assertEquals("NÃO CONTÉM GLÚTEN.", resultado.textoGluten())
        assertNull(resultado.textoPodeConter())
    }

    @Test
    fun `varios alergenicos entram em lista com e antes do ultimo`() {
        val resultado = DeclaracaoDeAlergenicos.Resultado(
            contem = listOf(Alergenico.LEITE, Alergenico.OVOS, Alergenico.SOJA),
            podeConter = emptyList(),
            contemGluten = false,
            podeConterGluten = false
        )

        assertEquals("ALÉRGICOS: CONTÉM LEITE, OVOS E SOJA.", resultado.textoContem())
    }

    @Test
    fun `trigo dispara a frase de gluten obrigatoria`() {
        val resultado = DeclaracaoDeAlergenicos.Resultado(
            contem = listOf(Alergenico.TRIGO),
            podeConter = emptyList(),
            contemGluten = true,
            podeConterGluten = false
        )

        assertEquals("CONTÉM GLÚTEN.", resultado.textoGluten())
        assertEquals(2, resultado.linhas().size)
    }

    @Test
    fun `a frase de gluten aparece mesmo quando nao ha alergenico nenhum`() {
        val resultado = DeclaracaoDeAlergenicos.Resultado(emptyList(), emptyList(), false, false)

        assertEquals(listOf("NÃO CONTÉM GLÚTEN."), resultado.linhas())
    }

    @Test
    fun `pode conter nao repete o que ja esta em contem`() {
        val leite = Insumo(
            id = Id("i1"),
            nome = "Creme de leite",
            preco = Preco(Dinheiro.deReais(10.0), Quantidade(1.0, UnidadeDeMedida.QUILO)),
            alergenicos = setOf(Alergenico.LEITE),
            podeConter = setOf(Alergenico.LEITE, Alergenico.SOJA)
        )
        val ficha = FichaTecnica(
            unidadeId = Id("u"),
            nome = "Teste",
            porcoes = 1,
            rendimento = Quantidade(100.0, UnidadeDeMedida.GRAMA),
            ingredientes = listOf(
                IngredienteDaFicha(leite.id, leite.nome, Quantidade(100.0, UnidadeDeMedida.GRAMA))
            )
        )
        val resultado = DeclaracaoDeAlergenicos.de(FichaCalculada(ficha, mapOf(leite.id to leite)))

        assertEquals(listOf(Alergenico.LEITE), resultado.contem)
        assertEquals(listOf(Alergenico.SOJA), resultado.podeConter)
        assertNotNull(resultado.textoPodeConter())
    }

    // ── Apoio ─────────────────────────────────────────────────────────────

    private fun fichaDoPure(gramasDeManteiga: Double = 400.0): FichaCalculada {
        val batata = Insumo(
            id = Id("batata"),
            nome = "Batata asterix",
            preco = Preco(Dinheiro.deReais(4.50), Quantidade(1.0, UnidadeDeMedida.QUILO)),
            composicaoPor100 = ComposicaoNutricional(
                valorEnergeticoKcal = 77.0, carboidratosTotaisG = 17.5,
                acucaresTotaisG = 0.8, proteinasG = 2.0, gordurasTotaisG = 0.1,
                fibraAlimentarG = 2.2, sodioMg = 6.0
            )
        )
        val leite = Insumo(
            id = Id("leite"),
            nome = "Leite integral",
            preco = Preco(Dinheiro.deReais(7.00), Quantidade(1.0, UnidadeDeMedida.LITRO)),
            composicaoPor100 = ComposicaoNutricional(
                valorEnergeticoKcal = 61.0, carboidratosTotaisG = 4.7, acucaresTotaisG = 4.7,
                proteinasG = 3.2, gordurasTotaisG = 3.3, gordurasSaturadasG = 1.9, sodioMg = 43.0
            ),
            densidade = 1.03,
            alergenicos = setOf(Alergenico.LEITE)
        )
        val manteiga = Insumo(
            id = Id("manteiga"),
            nome = "Manteiga sem sal",
            preco = Preco(Dinheiro.deReais(35.00), Quantidade(1.0, UnidadeDeMedida.QUILO)),
            composicaoPor100 = ComposicaoNutricional(
                valorEnergeticoKcal = 717.0, carboidratosTotaisG = 0.1, proteinasG = 0.9,
                gordurasTotaisG = 81.0, gordurasSaturadasG = 51.0, gordurasTransG = 3.3, sodioMg = 11.0
            ),
            alergenicos = setOf(Alergenico.LEITE)
        )
        val sal = Insumo(
            id = Id("sal"),
            nome = "Sal refinado",
            preco = Preco(Dinheiro.deReais(2.00), Quantidade(1.0, UnidadeDeMedida.QUILO)),
            composicaoPor100 = ComposicaoNutricional(sodioMg = 38_758.0)
        )

        val ficha = FichaTecnica(
            id = Id("ficha-pure"),
            unidadeId = Id("unidade"),
            nome = "Purê de batata rústico",
            versao = 3,
            porcoes = 40,
            rendimento = Quantidade(8000.0, UnidadeDeMedida.GRAMA),
            ingredientes = listOf(
                IngredienteDaFicha(batata.id, batata.nome, Quantidade(6000.0, UnidadeDeMedida.GRAMA), 1.18),
                IngredienteDaFicha(leite.id, leite.nome, Quantidade(1200.0, UnidadeDeMedida.MILILITRO)),
                IngredienteDaFicha(manteiga.id, manteiga.nome, Quantidade(gramasDeManteiga, UnidadeDeMedida.GRAMA)),
                IngredienteDaFicha(sal.id, sal.nome, Quantidade(60.0, UnidadeDeMedida.GRAMA))
            )
        )
        return FichaCalculada(
            ficha,
            listOf(batata, leite, manteiga, sal).associateBy { it.id }
        )
    }
}
