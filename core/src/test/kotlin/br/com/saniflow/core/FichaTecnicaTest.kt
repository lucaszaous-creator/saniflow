package br.com.saniflow.core

import br.com.saniflow.core.ficha.Alergenico
import br.com.saniflow.core.ficha.ComposicaoNutricional
import br.com.saniflow.core.ficha.FichaCalculada
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.IngredienteDaFicha
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Dinheiro
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Preco
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.UnidadeDeMedida
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * A ficha do purê de batata rústico é a que o site mostra na seção de receitas.
 * Os números conferidos aqui são exatamente os que aparecem no mockup — se o
 * cálculo mudar, o site vira promessa quebrada e o teste avisa antes.
 */
class FichaTecnicaTest {

    private val batata = Insumo(
        id = Id("insumo-batata"),
        nome = "Batata asterix",
        preco = Preco(Dinheiro.deReais(4.50), Quantidade(1.0, UnidadeDeMedida.QUILO)),
        composicaoPor100 = ComposicaoNutricional(
            valorEnergeticoKcal = 77.0,
            carboidratosTotaisG = 17.5,
            acucaresTotaisG = 0.8,
            proteinasG = 2.0,
            gordurasTotaisG = 0.1,
            fibraAlimentarG = 2.2,
            sodioMg = 6.0
        )
    )

    private val leite = Insumo(
        id = Id("insumo-leite"),
        nome = "Leite integral",
        preco = Preco(Dinheiro.deReais(7.00), Quantidade(1.0, UnidadeDeMedida.LITRO)),
        composicaoPor100 = ComposicaoNutricional(
            valorEnergeticoKcal = 61.0,
            carboidratosTotaisG = 4.7,
            acucaresTotaisG = 4.7,
            proteinasG = 3.2,
            gordurasTotaisG = 3.3,
            gordurasSaturadasG = 1.9,
            sodioMg = 43.0
        ),
        densidade = 1.03,
        alergenicos = setOf(Alergenico.LEITE)
    )

    private val manteiga = Insumo(
        id = Id("insumo-manteiga"),
        nome = "Manteiga sem sal",
        preco = Preco(Dinheiro.deReais(35.00), Quantidade(1.0, UnidadeDeMedida.QUILO)),
        composicaoPor100 = ComposicaoNutricional(
            valorEnergeticoKcal = 717.0,
            carboidratosTotaisG = 0.1,
            proteinasG = 0.9,
            gordurasTotaisG = 81.0,
            gordurasSaturadasG = 51.0,
            gordurasTransG = 3.3,
            sodioMg = 11.0
        ),
        alergenicos = setOf(Alergenico.LEITE)
    )

    private val sal = Insumo(
        id = Id("insumo-sal"),
        nome = "Sal refinado",
        preco = Preco(Dinheiro.deReais(2.00), Quantidade(1.0, UnidadeDeMedida.QUILO)),
        composicaoPor100 = ComposicaoNutricional(sodioMg = 38_758.0)
    )

    private val insumos = listOf(batata, leite, manteiga, sal).associateBy { it.id }

    private val pure = FichaTecnica(
        id = Id("ficha-pure"),
        unidadeId = Id("unidade-vila-nova"),
        nome = "Purê de batata rústico",
        tipo = "Acompanhamento",
        versao = 3,
        porcoes = 40,
        rendimento = Quantidade(8000.0, UnidadeDeMedida.GRAMA),
        tempoDePreparoEmMinutos = 45,
        conservacao = Conservacao.RESFRIADO,
        validadeEmDias = 3,
        ingredientes = listOf(
            IngredienteDaFicha(batata.id, batata.nome, Quantidade(6000.0, UnidadeDeMedida.GRAMA), 1.18),
            IngredienteDaFicha(leite.id, leite.nome, Quantidade(1200.0, UnidadeDeMedida.MILILITRO)),
            IngredienteDaFicha(manteiga.id, manteiga.nome, Quantidade(400.0, UnidadeDeMedida.GRAMA)),
            IngredienteDaFicha(sal.id, sal.nome, Quantidade(60.0, UnidadeDeMedida.GRAMA))
        )
    )

    private val calculada = FichaCalculada(pure, insumos)

    @Test
    fun `custo de cada ingrediente confere com o mockup`() {
        val porNome = calculada.linhas.associateBy { it.ingrediente.nome }

        assertEquals("R$ 27,00", porNome.getValue("Batata asterix").custo.formatado())
        assertEquals("R$ 8,40", porNome.getValue("Leite integral").custo.formatado())
        assertEquals("R$ 14,00", porNome.getValue("Manteiga sem sal").custo.formatado())
        assertEquals("R$ 0,12", porNome.getValue("Sal refinado").custo.formatado())
    }

    @Test
    fun `custo total e custo por porcao conferem com o mockup`() {
        assertEquals("R$ 49,52", calculada.custoTotal.formatado())
        assertEquals("R$ 1,24", calculada.custoPorPorcao.formatado())
    }

    @Test
    fun `preco sugerido usa o cmv alvo`() {
        assertEquals("R$ 4,13", calculada.precoSugerido(cmvAlvo = 0.30).formatado())
        assertEquals("R$ 3,10", calculada.precoSugerido(cmvAlvo = 0.40).formatado())
    }

    @Test
    fun `custo incide sobre o peso bruto porque e o peso bruto que se compra`() {
        val comPerda = calculada.linhas.first { it.ingrediente.nome == "Batata asterix" }

        // 6 kg entram no processo; a parte comestível é menor por causa da casca.
        assertEquals(6000.0, comPerda.ingrediente.quantidadeBruta.valor)
        assertTrue(comPerda.ingrediente.quantidadeLiquida.valor < 5100.0)
        assertEquals(Dinheiro.deReais(27.0), comPerda.custo)
    }

    @Test
    fun `fator de correcao medio e ponderado pelo peso bruto`() {
        // Só a batata tem perda de limpeza, então a média fica entre 1,0 e 1,18.
        assertTrue(calculada.fatorDeCorrecaoMedio in 1.10..1.15,
            "Fator médio inesperado: ${calculada.fatorDeCorrecaoMedio}")
    }

    @Test
    fun `peso da porcao sai do rendimento e nao do somatorio de ingredientes`() {
        assertEquals(200.0, pure.pesoDaPorcao.valor)
        assertEquals(UnidadeDeMedida.GRAMA, pure.pesoDaPorcao.unidade)
    }

    @Test
    fun `composicao por cem gramas usa o rendimento final`() {
        val por100 = calculada.composicaoPor100

        // Confere contra o cálculo manual da parte comestível sobre 8 kg de rendimento.
        assertTrue(abs(por100.valorEnergeticoKcal - 93.9) < 1.5,
            "Energia por 100 g fora do esperado: ${por100.valorEnergeticoKcal}")
        assertTrue(por100.sodioMg > 250.0, "Sódio subdeclarado: ${por100.sodioMg}")
    }

    @Test
    fun `composicao por porcao e o dobro da de cem gramas quando a porcao e de duzentos gramas`() {
        val por100 = calculada.composicaoPor100
        val porPorcao = calculada.composicaoPorPorcao

        assertTrue(abs(porPorcao.valorEnergeticoKcal - por100.valorEnergeticoKcal * 2) < 0.01)
        assertTrue(abs(porPorcao.sodioMg - por100.sodioMg * 2) < 0.01)
    }

    @Test
    fun `leite e manteiga fazem a ficha declarar leite`() {
        assertEquals(setOf(Alergenico.LEITE), calculada.alergenicos)
    }

    @Test
    fun `insumo apagado do cadastro nao derruba a ficha mas fica sinalizado`() {
        val semManteiga = FichaCalculada(pure, insumos - manteiga.id)

        assertEquals(1, semManteiga.ingredientesSemInsumo.size)
        assertTrue(semManteiga.custoTotal < calculada.custoTotal)
    }

    @Test
    fun `energia declarada inconsistente com os macronutrientes e sinalizada`() {
        val suspeito = batata.copy(
            id = Id("insumo-suspeito"),
            composicaoPor100 = batata.composicaoPor100.copy(valorEnergeticoKcal = 400.0)
        )
        val ficha = pure.copy(
            ingredientes = listOf(
                IngredienteDaFicha(suspeito.id, suspeito.nome, Quantidade(1000.0, UnidadeDeMedida.GRAMA))
            )
        )
        val resultado = FichaCalculada(ficha, mapOf(suspeito.id to suspeito))

        assertEquals(1, resultado.insumosParaRevisar.size)
    }

    @Test
    fun `conversao de volume para massa usa a densidade do insumo`() {
        val umLitroDeLeite = Quantidade(1000.0, UnidadeDeMedida.MILILITRO)
        val emGramas = umLitroDeLeite.convertidaPara(UnidadeDeMedida.GRAMA, leite.densidade)

        assertEquals(1030.0, emGramas.valor)
    }

    @Test
    fun `fator de correcao menor que um e recusado`() {
        val erro = runCatching {
            IngredienteDaFicha(batata.id, batata.nome, Quantidade(1.0, UnidadeDeMedida.QUILO), 0.9)
        }.exceptionOrNull()

        assertTrue(erro is IllegalArgumentException)
    }
}
