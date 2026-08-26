package br.com.saniflow.core.lote

import java.time.LocalDate

/**
 * Código de lote sequencial no formato que sai impresso na etiqueta: `L-2608-07`.
 *
 * `L` fixo, dia e mês da manipulação, e um sequencial diário por unidade. O
 * sequencial é atribuído pelo aparelho, não pelo servidor, porque a etiquetagem
 * precisa funcionar sem sinal. Para não colidir quando dois aparelhos da mesma
 * cozinha imprimem ao mesmo tempo, cada aparelho recebe uma faixa de sequenciais
 * na sincronização — ver [FaixaDeSequencial].
 */
object GeradorDeLote {

    private val FORMATO = Regex("""^L-(\d{2})(\d{2})-(\d{2,3})$""")

    fun gerar(data: LocalDate, sequencial: Int): String {
        require(sequencial in 1..999) { "Sequencial de lote fora da faixa: $sequencial" }
        val largura = if (sequencial > 99) 3 else 2
        return "L-%02d%02d-%0${largura}d".format(data.dayOfMonth, data.monthValue, sequencial)
    }

    /** Extrai o sequencial de um código já emitido, ou `null` se o código não for do formato. */
    fun sequencialDe(codigo: String): Int? =
        FORMATO.matchEntire(codigo.trim().uppercase())?.groupValues?.get(3)?.toIntOrNull()

    /** Confere se o código tem o formato do produto. Usado ao ler um QR de outra origem. */
    fun valido(codigo: String): Boolean = FORMATO.matches(codigo.trim().uppercase())

    /** Próximo sequencial do dia, a partir dos códigos já emitidos na unidade naquele dia. */
    fun proximoSequencial(codigosDoDia: Collection<String>): Int =
        (codigosDoDia.mapNotNull(::sequencialDe).maxOrNull() ?: 0) + 1
}

/**
 * Faixa de sequenciais reservada para um aparelho no dia.
 *
 * Sem sinal, dois aparelhos não conseguem combinar o próximo número. A
 * sincronização entrega faixas disjuntas (1–99 para o primeiro aparelho,
 * 100–199 para o segundo) e o aparelho consome a sua até esgotar.
 */
data class FaixaDeSequencial(
    val data: LocalDate,
    val inicio: Int,
    val fim: Int,
    val proximo: Int = inicio
) {
    init {
        require(inicio in 1..999 && fim in inicio..999) { "Faixa de sequencial inválida" }
    }

    val esgotada: Boolean get() = proximo > fim
    val restantes: Int get() = (fim - proximo + 1).coerceAtLeast(0)

    /** Consome um número da faixa. Devolve `null` quando a faixa acabou. */
    fun consumir(): Pair<String, FaixaDeSequencial>? {
        if (esgotada) return null
        return GeradorDeLote.gerar(data, proximo) to copy(proximo = proximo + 1)
    }
}
