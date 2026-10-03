package br.com.saniflow.core.validade

import br.com.saniflow.core.modelo.Conservacao
import java.time.LocalDateTime
import java.time.LocalTime

/** Unidade em que o prazo é expresso. Manipulado de consumo rápido é contado em horas. */
enum class UnidadeDePrazo(val rotulo: String) {
    HORAS("horas"),
    DIAS("dias")
}

/**
 * A partir de quando o prazo é contado.
 *
 * A distinção importa: um produto congelado que entra em descongelamento passa a
 * ter prazo novo, contado do fim do descongelamento, e não recupera o prazo antigo
 * se for recongelado — recongelar é proibido e o sistema bloqueia.
 */
enum class BaseDeContagem(val rotulo: String) {
    MANIPULACAO("Manipulação"),
    PRODUCAO("Produção"),
    ABERTURA("Abertura da embalagem"),
    FIM_DO_DESCONGELAMENTO("Fim do descongelamento")
}

/**
 * Regra de validade secundária de um produto para uma forma de conservação.
 *
 * Toda regra é cadastrada pela unidade e revisada pelo responsável técnico. O
 * sistema não decide prazo sozinho: ele aplica a regra que a profissional
 * habilitada cadastrou e registra qual regra foi aplicada em cada etiqueta,
 * para que a etiqueta continue explicável meses depois.
 */
data class RegraDeValidade(
    val quantidade: Int,
    val unidade: UnidadeDePrazo,
    val base: BaseDeContagem = BaseDeContagem.MANIPULACAO,
    /** Prazo em dias vence no fim do dia; prazo em horas vence na hora exata. */
    val venceNoFimDoDia: Boolean = unidade == UnidadeDePrazo.DIAS,
    val normaReferencia: String? = null,
    val observacao: String? = null
) {
    init {
        require(quantidade > 0) { "Prazo precisa ser positivo" }
    }

    /** Calcula o vencimento a partir do instante base. */
    fun aplicar(instanteBase: LocalDateTime): LocalDateTime {
        val bruto = when (unidade) {
            UnidadeDePrazo.HORAS -> instanteBase.plusHours(quantidade.toLong())
            UnidadeDePrazo.DIAS -> instanteBase.plusDays(quantidade.toLong())
        }
        return if (venceNoFimDoDia) bruto.toLocalDate().atTime(LocalTime.of(23, 59)) else bruto
    }

    /** `90 dias` / `24 horas`, como aparece na tela de cadastro do produto. */
    fun rotulo(): String = "$quantidade ${unidade.rotulo}"

    companion object {
        /**
         * Sugestão inicial de prazo por forma de conservação, aplicada quando a
         * unidade ainda não cadastrou regra própria para o produto.
         *
         * ATENÇÃO: são valores de partida para a implantação, não parecer técnico.
         * O prazo real depende do produto, do processo e da legislação estadual e
         * municipal aplicável, e precisa ser validado e assinado pelo responsável
         * técnico antes de entrar em produção. A tela de cadastro marca a regra
         * como `sugerida` até que alguém habilitado a confirme.
         */
        val SUGESTAO_POR_CONSERVACAO: Map<Conservacao, RegraDeValidade> = mapOf(
            Conservacao.CONGELADO to RegraDeValidade(
                quantidade = 90,
                unidade = UnidadeDePrazo.DIAS,
                normaReferencia = "Sugestão de implantação · validar com o manual de boas práticas"
            ),
            Conservacao.RESFRIADO to RegraDeValidade(
                quantidade = 3,
                unidade = UnidadeDePrazo.DIAS,
                normaReferencia = "Sugestão de implantação · validar com o manual de boas práticas"
            ),
            Conservacao.AMBIENTE to RegraDeValidade(
                quantidade = 4,
                unidade = UnidadeDePrazo.HORAS,
                normaReferencia = "Sugestão de implantação · validar com o manual de boas práticas"
            ),
            Conservacao.DESCONGELAMENTO to RegraDeValidade(
                quantidade = 24,
                unidade = UnidadeDePrazo.HORAS,
                base = BaseDeContagem.FIM_DO_DESCONGELAMENTO,
                normaReferencia = "Sugestão de implantação · validar com o manual de boas práticas"
            )
        )

        fun sugestaoPara(conservacao: Conservacao): RegraDeValidade =
            SUGESTAO_POR_CONSERVACAO.getValue(conservacao)
    }
}

/** Resultado do cálculo, guardado junto da etiqueta para que ela siga explicável. */
data class ValidadeCalculada(
    val manipuladoEm: LocalDateTime,
    val venceEm: LocalDateTime,
    val regraAplicada: RegraDeValidade?,
    val conservacao: Conservacao,
    /** Verdadeiro quando a regra veio da sugestão do sistema, e não do cadastro da unidade. */
    val regraSugerida: Boolean = false
)

/** Calcula a validade secundária no momento da etiquetagem. */
object CalculadoraDeValidade {

    /**
     * @param manipuladoEm instante da manipulação informado na tela de nova etiqueta
     * @param regraDoProduto regra cadastrada pela unidade, quando existir
     */
    fun calcular(
        manipuladoEm: LocalDateTime,
        conservacao: Conservacao,
        regraDoProduto: RegraDeValidade?
    ): ValidadeCalculada {
        val regra = regraDoProduto ?: RegraDeValidade.sugestaoPara(conservacao)
        return ValidadeCalculada(
            manipuladoEm = manipuladoEm,
            venceEm = regra.aplicar(manipuladoEm),
            regraAplicada = regra,
            conservacao = conservacao,
            regraSugerida = regraDoProduto == null
        )
    }
}
