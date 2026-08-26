package br.com.saniflow.core.rotulagem

import br.com.saniflow.core.ficha.ComposicaoNutricional
import br.com.saniflow.core.ficha.FichaCalculada
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.UnidadeBase

/** Como a tabela é diagramada no rótulo. */
enum class ModeloDeTabela(val rotulo: String) {
    VERTICAL("Vertical"),
    HORIZONTAL("Horizontal")
}

/** Uma linha da tabela nutricional já pronta para desenho. */
data class LinhaNutricional(
    val nutriente: String,
    val unidade: String,
    val por100: Double,
    val porPorcao: Double,
    /** `null` quando o nutriente não tem valor diário estabelecido. */
    val percentualDiario: Int?,
    val destaque: Boolean = false,
    val recuada: Boolean = false
) {
    fun textoPor100(): String = ArredondamentoDeRotulo.formata(por100) + " " + unidade
    fun textoPorPorcao(): String = ArredondamentoDeRotulo.formata(porPorcao) + " " + unidade
    fun textoPercentual(): String = percentualDiario?.let { "$it%" } ?: "—"
}

/**
 * Tabela nutricional calculada a partir da ficha técnica.
 *
 * A tabela nunca é digitada: mudou um ingrediente da ficha, a tabela sai
 * diferente na próxima abertura. É essa amarração que o site promete quando diz
 * que a rotulagem e o custo se atualizam juntos.
 */
data class TabelaNutricional(
    val nomeDaPreparacao: String,
    val versaoDaFicha: Int,
    val porcoesPorEmbalagem: Int,
    val porcao: Quantidade,
    val medidaCaseira: String?,
    val modelo: ModeloDeTabela,
    val linhas: List<LinhaNutricional>,
    val valoresDiarios: ValoresDiariosDeReferencia,
    val notaDeRodape: String
) {
    /** `Porção de 200 g (1 concha)` */
    fun cabecalhoDaPorcao(): String {
        val base = "Porção de " + porcao.formatada()
        return medidaCaseira?.let { "$base ($it)" } ?: base
    }

    /** `Porções por embalagem: 40 porções` */
    fun cabecalhoDasPorcoes(): String =
        "Porções por embalagem: $porcoesPorEmbalagem " + if (porcoesPorEmbalagem == 1) "porção" else "porções"

    companion object {

        const val NOTA_PADRAO: String =
            "*Percentual de valores diários com base em dieta de 2.000 kcal ou 8.400 kJ. " +
                "Seus valores diários podem ser maiores ou menores dependendo de suas necessidades energéticas."

        fun de(
            ficha: FichaCalculada,
            modelo: ModeloDeTabela = ModeloDeTabela.VERTICAL,
            medidaCaseira: String? = null,
            valoresDiarios: ValoresDiariosDeReferencia = ValoresDiariosDeReferencia.PADRAO
        ): TabelaNutricional = TabelaNutricional(
            nomeDaPreparacao = ficha.ficha.nome,
            versaoDaFicha = ficha.ficha.versao,
            porcoesPorEmbalagem = ficha.ficha.porcoes,
            porcao = ficha.ficha.pesoDaPorcao,
            medidaCaseira = medidaCaseira,
            modelo = modelo,
            linhas = linhas(ficha.composicaoPor100, ficha.composicaoPorPorcao, valoresDiarios),
            valoresDiarios = valoresDiarios,
            notaDeRodape = NOTA_PADRAO
        )

        /**
         * As dez linhas obrigatórias, na ordem em que devem aparecer.
         *
         * Açúcares e gorduras específicas entram recuadas sob o nutriente que as
         * contém, como manda a diagramação do rótulo brasileiro.
         */
        fun linhas(
            por100: ComposicaoNutricional,
            porPorcao: ComposicaoNutricional,
            vd: ValoresDiariosDeReferencia
        ): List<LinhaNutricional> = listOf(
            LinhaNutricional(
                "Valor energético", "kcal",
                ArredondamentoDeRotulo.energia(por100.valorEnergeticoKcal),
                ArredondamentoDeRotulo.energia(porPorcao.valorEnergeticoKcal),
                ArredondamentoDeRotulo.percentualDiario(porPorcao.valorEnergeticoKcal, vd.valorEnergeticoKcal),
                destaque = true
            ),
            LinhaNutricional(
                "Carboidratos totais", "g",
                ArredondamentoDeRotulo.gramas(por100.carboidratosTotaisG),
                ArredondamentoDeRotulo.gramas(porPorcao.carboidratosTotaisG),
                ArredondamentoDeRotulo.percentualDiario(porPorcao.carboidratosTotaisG, vd.carboidratosTotaisG)
            ),
            LinhaNutricional(
                "Açúcares totais", "g",
                ArredondamentoDeRotulo.gramas(por100.acucaresTotaisG),
                ArredondamentoDeRotulo.gramas(porPorcao.acucaresTotaisG),
                percentualDiario = null,
                recuada = true
            ),
            LinhaNutricional(
                "Açúcares adicionados", "g",
                ArredondamentoDeRotulo.gramas(por100.acucaresAdicionadosG),
                ArredondamentoDeRotulo.gramas(porPorcao.acucaresAdicionadosG),
                ArredondamentoDeRotulo.percentualDiario(porPorcao.acucaresAdicionadosG, vd.acucaresAdicionadosG),
                recuada = true
            ),
            LinhaNutricional(
                "Proteínas", "g",
                ArredondamentoDeRotulo.gramas(por100.proteinasG),
                ArredondamentoDeRotulo.gramas(porPorcao.proteinasG),
                ArredondamentoDeRotulo.percentualDiario(porPorcao.proteinasG, vd.proteinasG)
            ),
            LinhaNutricional(
                "Gorduras totais", "g",
                ArredondamentoDeRotulo.gramas(por100.gordurasTotaisG),
                ArredondamentoDeRotulo.gramas(porPorcao.gordurasTotaisG),
                ArredondamentoDeRotulo.percentualDiario(porPorcao.gordurasTotaisG, vd.gordurasTotaisG)
            ),
            LinhaNutricional(
                "Gorduras saturadas", "g",
                ArredondamentoDeRotulo.gramas(por100.gordurasSaturadasG),
                ArredondamentoDeRotulo.gramas(porPorcao.gordurasSaturadasG),
                ArredondamentoDeRotulo.percentualDiario(porPorcao.gordurasSaturadasG, vd.gordurasSaturadasG),
                recuada = true
            ),
            LinhaNutricional(
                "Gorduras trans", "g",
                ArredondamentoDeRotulo.gramas(por100.gordurasTransG),
                ArredondamentoDeRotulo.gramas(porPorcao.gordurasTransG),
                percentualDiario = null,
                recuada = true
            ),
            LinhaNutricional(
                "Fibra alimentar", "g",
                ArredondamentoDeRotulo.gramas(por100.fibraAlimentarG),
                ArredondamentoDeRotulo.gramas(porPorcao.fibraAlimentarG),
                ArredondamentoDeRotulo.percentualDiario(porPorcao.fibraAlimentarG, vd.fibraAlimentarG)
            ),
            LinhaNutricional(
                "Sódio", "mg",
                ArredondamentoDeRotulo.sodio(por100.sodioMg),
                ArredondamentoDeRotulo.sodio(porPorcao.sodioMg),
                ArredondamentoDeRotulo.percentualDiario(porPorcao.sodioMg, vd.sodioMg)
            )
        )
    }
}

/** Estado físico da preparação — muda o limiar da declaração frontal. */
enum class EstadoFisico { SOLIDO, LIQUIDO;

    companion object {
        fun de(rendimento: Quantidade): EstadoFisico =
            if (rendimento.unidade.base == UnidadeBase.VOLUME) LIQUIDO else SOLIDO
    }
}
