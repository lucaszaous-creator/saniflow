package br.com.saniflow.core.ficha

/**
 * Composição nutricional referida a 100 g ou 100 ml do insumo ou da preparação.
 *
 * Os campos são exatamente os obrigatórios da tabela nutricional brasileira. Não
 * há campo livre: o que não é obrigatório entra como declaração opcional na
 * camada de rotulagem, não aqui, para que a soma de ingredientes continue
 * significando a mesma coisa em toda a base.
 */
data class ComposicaoNutricional(
    val valorEnergeticoKcal: Double = 0.0,
    val carboidratosTotaisG: Double = 0.0,
    val acucaresTotaisG: Double = 0.0,
    val acucaresAdicionadosG: Double = 0.0,
    val proteinasG: Double = 0.0,
    val gordurasTotaisG: Double = 0.0,
    val gordurasSaturadasG: Double = 0.0,
    val gordurasTransG: Double = 0.0,
    val fibraAlimentarG: Double = 0.0,
    val sodioMg: Double = 0.0
) {
    init {
        require(acucaresAdicionadosG <= acucaresTotaisG + TOLERANCIA) {
            "Açúcar adicionado maior que o açúcar total"
        }
        require(gordurasSaturadasG + gordurasTransG <= gordurasTotaisG + TOLERANCIA) {
            "Saturadas e trans somam mais que as gorduras totais"
        }
    }

    operator fun times(fator: Double) = ComposicaoNutricional(
        valorEnergeticoKcal = valorEnergeticoKcal * fator,
        carboidratosTotaisG = carboidratosTotaisG * fator,
        acucaresTotaisG = acucaresTotaisG * fator,
        acucaresAdicionadosG = acucaresAdicionadosG * fator,
        proteinasG = proteinasG * fator,
        gordurasTotaisG = gordurasTotaisG * fator,
        gordurasSaturadasG = gordurasSaturadasG * fator,
        gordurasTransG = gordurasTransG * fator,
        fibraAlimentarG = fibraAlimentarG * fator,
        sodioMg = sodioMg * fator
    )

    operator fun plus(outra: ComposicaoNutricional) = ComposicaoNutricional(
        valorEnergeticoKcal = valorEnergeticoKcal + outra.valorEnergeticoKcal,
        carboidratosTotaisG = carboidratosTotaisG + outra.carboidratosTotaisG,
        acucaresTotaisG = acucaresTotaisG + outra.acucaresTotaisG,
        acucaresAdicionadosG = acucaresAdicionadosG + outra.acucaresAdicionadosG,
        proteinasG = proteinasG + outra.proteinasG,
        gordurasTotaisG = gordurasTotaisG + outra.gordurasTotaisG,
        gordurasSaturadasG = gordurasSaturadasG + outra.gordurasSaturadasG,
        gordurasTransG = gordurasTransG + outra.gordurasTransG,
        fibraAlimentarG = fibraAlimentarG + outra.fibraAlimentarG,
        sodioMg = sodioMg + outra.sodioMg
    )

    /**
     * Energia calculada pelos fatores de Atwater a partir dos macronutrientes.
     *
     * Serve de conferência: quando o valor declarado no insumo destoa em mais de
     * 20% do calculado, a ficha marca o insumo para revisão em vez de deixar o
     * erro se propagar para o rótulo.
     */
    fun energiaCalculadaKcal(): Double =
        carboidratosTotaisG.coerceAtLeast(0.0).let { carbo ->
            val carboDisponivel = (carbo - fibraAlimentarG).coerceAtLeast(0.0)
            carboDisponivel * 4 + fibraAlimentarG * 2 + proteinasG * 4 + gordurasTotaisG * 9
        }

    fun energiaConsistente(margem: Double = 0.20): Boolean {
        val calculada = energiaCalculadaKcal()
        if (valorEnergeticoKcal <= 0.0 && calculada <= 0.0) return true
        val referencia = maxOf(valorEnergeticoKcal, calculada)
        if (referencia <= 0.0) return true
        return kotlin.math.abs(valorEnergeticoKcal - calculada) / referencia <= margem
    }

    companion object {
        private const val TOLERANCIA = 1e-6
        val ZERO = ComposicaoNutricional()

        fun soma(valores: Iterable<ComposicaoNutricional>): ComposicaoNutricional =
            valores.fold(ZERO) { acumulado, atual -> acumulado + atual }
    }
}

/**
 * Alergênicos de declaração obrigatória, conforme a RDC nº 26/2015.
 *
 * A lista vive no código porque é fechada e mudou pouco desde 2015. Quando a
 * ANVISA alterá-la, a alteração entra aqui e o rótulo de toda ficha é recalculado
 * na próxima abertura — nenhum rótulo guarda a declaração congelada.
 */
enum class Alergenico(val rotulo: String, val contemGluten: Boolean = false) {
    TRIGO("trigo", contemGluten = true),
    CENTEIO("centeio", contemGluten = true),
    CEVADA("cevada", contemGluten = true),
    AVEIA("aveia", contemGluten = true),
    TRITICALE("triticale", contemGluten = true),
    CRUSTACEOS("crustáceos"),
    OVOS("ovos"),
    PEIXES("peixes"),
    AMENDOIM("amendoim"),
    SOJA("soja"),
    LEITE("leite"),
    AMENDOA("amêndoa"),
    AVELA("avelã"),
    CASTANHA_DE_CAJU("castanha-de-caju"),
    CASTANHA_DO_BRASIL("castanha-do-brasil"),
    MACADAMIA("macadâmia"),
    NOZES("nozes"),
    PECA("pecã"),
    PISTACHE("pistache"),
    PINOLI("pinoli"),
    CASTANHAS("castanhas"),
    LATEX_NATURAL("látex natural")
}

/**
 * Insumo do almoxarifado: o que se compra, com preço, densidade e composição.
 *
 * A composição pode vir de tabela pública ou de laudo próprio da unidade. A
 * origem fica registrada porque, quando a fiscalização pergunta de onde saiu o
 * número do rótulo, a resposta precisa existir.
 */
data class Insumo(
    val id: br.com.saniflow.core.modelo.Id = br.com.saniflow.core.modelo.Id.novo(),
    val nome: String,
    val preco: br.com.saniflow.core.modelo.Preco,
    /** Composição por 100 g ou 100 ml, conforme a base do preço. */
    val composicaoPor100: ComposicaoNutricional = ComposicaoNutricional.ZERO,
    /** g/ml. Necessária para converter volume em massa sem inventar equivalência. */
    val densidade: Double = 1.0,
    val alergenicos: Set<Alergenico> = emptySet(),
    val podeConter: Set<Alergenico> = emptySet(),
    val origemDaComposicao: OrigemDaComposicao = OrigemDaComposicao.TABELA_PUBLICA,
    val referenciaDaComposicao: String? = null,
    val transgenico: Boolean = false
) {
    val contemGluten: Boolean get() = alergenicos.any { it.contemGluten }
    val podeConterGluten: Boolean get() = podeConter.any { it.contemGluten }
}

enum class OrigemDaComposicao(val rotulo: String) {
    TABELA_PUBLICA("Tabela de composição de alimentos"),
    ROTULO_DO_FORNECEDOR("Rótulo do fornecedor"),
    LAUDO_PROPRIO("Laudo laboratorial próprio"),
    ESTIMADA("Estimada pela equipe técnica")
}
