package br.com.saniflow.core.rotulagem

/**
 * Valores diários de referência usados no cálculo do %VD da tabela nutricional.
 *
 * A tabela é um parâmetro, não uma constante espalhada pelo código: quando a
 * ANVISA revisa os valores, a revisão entra em um lugar só e todo rótulo já
 * emitido é recalculado na próxima abertura da ficha.
 *
 * ATENÇÃO — os valores abaixo refletem a leitura da IN nº 75/2020 feita na
 * construção do produto e precisam ser conferidos contra o texto vigente por
 * profissional habilitado antes de qualquer rótulo ir para impressão. O produto
 * exibe a versão da tabela usada em cada rótulo emitido, justamente para que
 * essa conferência seja possível depois.
 */
data class ValoresDiariosDeReferencia(
    val versao: String,
    val valorEnergeticoKcal: Double,
    val carboidratosTotaisG: Double,
    val acucaresAdicionadosG: Double,
    val proteinasG: Double,
    val gordurasTotaisG: Double,
    val gordurasSaturadasG: Double,
    val fibraAlimentarG: Double,
    val sodioMg: Double
) {
    companion object {
        /** Adulto, dieta de 2.000 kcal. */
        val IN_75_2020 = ValoresDiariosDeReferencia(
            versao = "IN 75/2020 · adulto · 2.000 kcal",
            valorEnergeticoKcal = 2000.0,
            carboidratosTotaisG = 300.0,
            acucaresAdicionadosG = 50.0,
            proteinasG = 50.0,
            gordurasTotaisG = 55.0,
            gordurasSaturadasG = 22.0,
            fibraAlimentarG = 25.0,
            sodioMg = 2000.0
        )

        val PADRAO = IN_75_2020
    }
}

/**
 * Arredondamento da tabela nutricional.
 *
 * A regra de declaração não é a regra de cálculo: internamente tudo é feito em
 * ponto flutuante com a precisão do insumo, e o arredondamento acontece só na
 * hora de escrever a linha do rótulo. Fazer o contrário faz o erro crescer a
 * cada ingrediente.
 */
object ArredondamentoDeRotulo {

    /** Energia em kcal: sempre inteiro. */
    fun energia(kcal: Double): Double = kotlin.math.round(kcal)

    /**
     * Nutriente em gramas. Abaixo do limiar declara-se zero; até 10 g usa-se uma
     * casa decimal; acima disso, inteiro.
     */
    fun gramas(valor: Double): Double = when {
        valor < 0.5 -> 0.0
        valor < 10.0 -> kotlin.math.round(valor * 10) / 10.0
        else -> kotlin.math.round(valor)
    }

    /** Sódio em miligramas, em degraus que evitam falsa precisão. */
    fun sodio(mg: Double): Double = when {
        mg < 5.0 -> 0.0
        mg <= 140.0 -> kotlin.math.round(mg / 5.0) * 5.0
        else -> kotlin.math.round(mg / 10.0) * 10.0
    }

    /** %VD é sempre inteiro. */
    fun percentualDiario(valor: Double, referencia: Double): Int =
        if (referencia <= 0.0) 0 else kotlin.math.round(valor * 100.0 / referencia).toInt()

    /** `97`, `1,2`, `0` — número como aparece na coluna do rótulo. */
    fun formata(valor: Double): String {
        val arredondado = kotlin.math.round(valor * 10) / 10.0
        return if (arredondado == kotlin.math.floor(arredondado)) {
            arredondado.toLong().toString()
        } else {
            String.format(java.util.Locale.US, "%.1f", arredondado).replace('.', ',')
        }
    }
}
