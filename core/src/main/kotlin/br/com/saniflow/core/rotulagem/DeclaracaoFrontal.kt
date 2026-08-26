package br.com.saniflow.core.rotulagem

import br.com.saniflow.core.ficha.Alergenico
import br.com.saniflow.core.ficha.ComposicaoNutricional
import br.com.saniflow.core.ficha.FichaCalculada

/** Os três selos de advertência da rotulagem frontal. */
enum class SeloFrontal(val texto: String) {
    ALTO_EM_ACUCAR_ADICIONADO("ALTO EM AÇÚCAR ADICIONADO"),
    ALTO_EM_GORDURA_SATURADA("ALTO EM GORDURA SATURADA"),
    ALTO_EM_SODIO("ALTO EM SÓDIO")
}

/**
 * Declaração frontal (a "lupa") conforme a RDC nº 429/2020.
 *
 * O limiar é por 100 g em alimento sólido e por 100 ml em líquido — a mesma
 * preparação pode levar selo como creme e não levar como bebida, então o estado
 * físico é obrigatório na entrada e não é adivinhado a partir do nome.
 *
 * Escopo: a regra vale para alimento embalado na ausência do consumidor.
 * Preparação porcionada na frente de quem vai comer costuma ficar fora dela. O
 * produto calcula o selo sempre e deixa a decisão de aplicá-lo com quem assina —
 * calcular e não aplicar é reversível, o contrário não é.
 */
object DeclaracaoFrontal {

    /** Limiares por 100 g de alimento sólido. */
    data class Limiares(
        val acucaresAdicionadosG: Double,
        val gordurasSaturadasG: Double,
        val sodioMg: Double
    ) {
        companion object {
            val SOLIDO = Limiares(
                acucaresAdicionadosG = 15.0,
                gordurasSaturadasG = 6.0,
                sodioMg = 600.0
            )
            val LIQUIDO = Limiares(
                acucaresAdicionadosG = 7.5,
                gordurasSaturadasG = 3.0,
                sodioMg = 300.0
            )

            fun de(estado: EstadoFisico) = when (estado) {
                EstadoFisico.SOLIDO -> SOLIDO
                EstadoFisico.LIQUIDO -> LIQUIDO
            }
        }
    }

    data class Resultado(
        val selos: List<SeloFrontal>,
        val estado: EstadoFisico,
        val limiares: Limiares,
        val margens: Map<SeloFrontal, Double>
    ) {
        val temSelo: Boolean get() = selos.isNotEmpty()

        /** `2 selos aplicáveis · RDC 429/2020` */
        fun resumo(): String = when (selos.size) {
            0 -> "Nenhum selo aplicável · RDC 429/2020"
            1 -> "1 selo aplicável · RDC 429/2020"
            else -> "${selos.size} selos aplicáveis · RDC 429/2020"
        }

        /**
         * Nutrientes que estão a menos de 10% do limiar sem ultrapassá-lo.
         *
         * Serve de aviso na tela: uma alteração pequena na receita coloca o selo
         * na embalagem, e é melhor a nutricionista saber disso antes de mandar a
         * arte para impressão.
         */
        fun quaseNoLimite(): List<SeloFrontal> =
            margens.filter { (selo, razao) -> selo !in selos && razao >= 0.9 }.keys.toList()
    }

    fun avaliar(por100: ComposicaoNutricional, estado: EstadoFisico): Resultado {
        val limiares = Limiares.de(estado)
        val margens = mapOf(
            SeloFrontal.ALTO_EM_ACUCAR_ADICIONADO to
                por100.acucaresAdicionadosG / limiares.acucaresAdicionadosG,
            SeloFrontal.ALTO_EM_GORDURA_SATURADA to
                por100.gordurasSaturadasG / limiares.gordurasSaturadasG,
            SeloFrontal.ALTO_EM_SODIO to
                por100.sodioMg / limiares.sodioMg
        )
        val selos = margens.filterValues { it >= 1.0 }.keys
            .sortedBy { SeloFrontal.entries.indexOf(it) }
        return Resultado(selos, estado, limiares, margens)
    }

    fun avaliar(ficha: FichaCalculada): Resultado =
        avaliar(ficha.composicaoPor100, EstadoFisico.de(ficha.ficha.rendimento))
}

/**
 * Declaração de alergênicos conforme a RDC nº 26/2015, somada à declaração de
 * glúten exigida pela Lei nº 10.674/2003.
 *
 * O texto é montado a partir dos insumos da ficha. Ninguém digita a frase —
 * digitar é onde o erro acontece, e um erro aqui é o mais grave que este produto
 * pode cometer.
 */
object DeclaracaoDeAlergenicos {

    data class Resultado(
        val contem: List<Alergenico>,
        val podeConter: List<Alergenico>,
        val contemGluten: Boolean,
        val podeConterGluten: Boolean
    ) {
        /** `ALÉRGICOS: CONTÉM LEITE.` */
        fun textoContem(): String? {
            if (contem.isEmpty()) return null
            return "ALÉRGICOS: CONTÉM " + lista(contem) + "."
        }

        /** `ALÉRGICOS: PODE CONTER SOJA.` */
        fun textoPodeConter(): String? {
            if (podeConter.isEmpty()) return null
            return "ALÉRGICOS: PODE CONTER " + lista(podeConter) + "."
        }

        /** Frase obrigatória de glúten, sempre presente — em um sentido ou no outro. */
        fun textoGluten(): String = when {
            contemGluten -> "CONTÉM GLÚTEN."
            podeConterGluten -> "PODE CONTER GLÚTEN."
            else -> "NÃO CONTÉM GLÚTEN."
        }

        /** As frases na ordem em que vão para o rótulo. */
        fun linhas(): List<String> = listOfNotNull(textoContem(), textoPodeConter(), textoGluten())

        private fun lista(alergenicos: List<Alergenico>): String {
            val nomes = alergenicos.map { it.rotulo.uppercase() }.distinct().sorted()
            return when (nomes.size) {
                1 -> nomes.first()
                else -> nomes.dropLast(1).joinToString(", ") + " E " + nomes.last()
            }
        }
    }

    fun de(ficha: FichaCalculada): Resultado = Resultado(
        contem = ficha.alergenicos.sortedBy { it.rotulo },
        podeConter = ficha.podeConter.sortedBy { it.rotulo },
        contemGluten = ficha.alergenicos.any { it.contemGluten },
        podeConterGluten = ficha.podeConter.any { it.contemGluten }
    )
}
