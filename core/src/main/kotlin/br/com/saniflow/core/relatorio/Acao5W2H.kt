package br.com.saniflow.core.relatorio

import br.com.saniflow.core.modelo.NaoConformidade
import java.time.format.DateTimeFormatter

/**
 * Plano de ação em 5W2H (G17 de docs/varredura-concorrentes-2026-10-28.md).
 *
 * O quê, quem e quando já existiam na não conformidade (ação corretiva,
 * responsável e prazo). Por quê, onde, como e quanto são opcionais e só
 * aparecem quando preenchidos. Os mesmos limites estão no banco
 * (20261030160000_5w2h_e_referencia.sql), na API (api/src/acao-5w2h.js) e no
 * portal (site/portal/plano-5w2h.js); os casos de
 * `core/src/test/resources/acao-5w2h-casos.json` são conferidos dos dois lados.
 */
object Acao5W2H {
    const val LIMITE_POR_QUE = 500
    const val LIMITE_ONDE = 200
    const val LIMITE_COMO = 1000
    const val CUSTO_MAXIMO_CENTAVOS = 10_000_000_000L

    data class Campo(val rotulo: String, val valor: String)

    /** Os quatro campos novos, como a tela os entrega. Vazio vira null. */
    data class Detalhes(
        val porQue: String? = null,
        val onde: String? = null,
        val como: String? = null,
        val custoEstimadoCentavos: Long? = null
    ) {
        fun normalizado(): Detalhes = Detalhes(
            porQue?.trim()?.takeIf { it.isNotEmpty() },
            onde?.trim()?.takeIf { it.isNotEmpty() },
            como?.trim()?.takeIf { it.isNotEmpty() },
            custoEstimadoCentavos
        )

        fun problema(): String? = problema(porQue, onde, como, custoEstimadoCentavos)
    }

    private val DATA = DateTimeFormatter.ofPattern("dd/MM/yyyy")
    private val CUSTO = Regex("^(?:R\\$\\s*)?(\\d{1,3}(?:\\.\\d{3})+|\\d+)(?:,(\\d{1,2}))?$")
    private val CUSTO_COM_PONTO = Regex("^(?:R\\$\\s*)?(\\d+)\\.(\\d{1,2})$")

    /** Os campos preenchidos, na ordem do 5W2H. */
    fun resumo(nc: NaoConformidade): List<Campo> = buildList {
        nc.acaoCorretiva?.takeIf { it.isNotBlank() }?.let { add(Campo("O quê", it.trim())) }
        nc.porQue?.takeIf { it.isNotBlank() }?.let { add(Campo("Por quê", it.trim())) }
        nc.onde?.takeIf { it.isNotBlank() }?.let { add(Campo("Onde", it.trim())) }
        nc.responsavel.takeIf { it.isNotBlank() }?.let { add(Campo("Quem", it.trim())) }
        add(Campo("Quando", nc.prazo.format(DATA)))
        nc.como?.takeIf { it.isNotBlank() }?.let { add(Campo("Como", it.trim())) }
        nc.custoEstimadoCentavos?.let { add(Campo("Quanto", custo(it))) }
    }

    /** Há algo além do que a ação já tinha? Decide se a tela mostra o bloco 5W2H. */
    fun temDetalhes(nc: NaoConformidade): Boolean =
        !nc.porQue.isNullOrBlank() || !nc.onde.isNullOrBlank() || !nc.como.isNullOrBlank() || nc.custoEstimadoCentavos != null

    /** `R$ 1.234,56`, com ponto de milhar e espaço comum (não o inseparável do Locale). */
    fun custo(centavos: Long): String = "R$ " + valor(centavos, milhar = true)

    /** `1234,56`, sem milhar, como as outras colunas numéricas do CSV. Vazio quando não há custo. */
    fun custoNoCsv(centavos: Long?): String = centavos?.let { valor(it, milhar = false) }.orEmpty()

    private fun valor(centavos: Long, milhar: Boolean): String {
        val inteiro = (centavos / 100).toString()
        val parte = if (milhar) inteiro.reversed().chunked(3).joinToString(".").reversed() else inteiro
        return parte + "," + (centavos % 100).toString().padStart(2, '0')
    }

    /**
     * Lê o custo digitado: `1.234,56`, `1234,5`, `1234.56`, `R$ 80`. Vazio é
     * sem custo (null). Texto que não é valor, negativo ou acima do limite
     * levanta [IllegalArgumentException] com a frase para a tela.
     */
    fun lerCusto(texto: String): Long? {
        val limpo = texto.trim()
        if (limpo.isEmpty()) return null
        val casa = CUSTO.matchEntire(limpo) ?: CUSTO_COM_PONTO.matchEntire(limpo)
            ?: throw IllegalArgumentException("Informe o custo em reais, como 150 ou 1.250,90.")
        val reais = casa.groupValues[1].replace(".", "")
        val centavos = casa.groupValues[2].padEnd(2, '0')
        val total = reais.toBigInteger() * 100.toBigInteger() + centavos.toBigInteger()
        require(total <= CUSTO_MAXIMO_CENTAVOS.toBigInteger()) { "O custo estimado aceita até R$ 100.000.000,00." }
        return total.toLong()
    }

    /** Frase do primeiro problema dos campos novos, ou null. Mesmos limites do banco. */
    fun problema(porQue: String?, onde: String?, como: String?, custoEstimadoCentavos: Long?): String? = when {
        (porQue?.length ?: 0) > LIMITE_POR_QUE -> "O por quê aceita até $LIMITE_POR_QUE caracteres."
        (onde?.length ?: 0) > LIMITE_ONDE -> "O onde aceita até $LIMITE_ONDE caracteres."
        (como?.length ?: 0) > LIMITE_COMO -> "O como aceita até $LIMITE_COMO caracteres."
        custoEstimadoCentavos != null && custoEstimadoCentavos !in 0..CUSTO_MAXIMO_CENTAVOS ->
            "O custo estimado aceita até R$ 100.000.000,00."
        else -> null
    }
}
