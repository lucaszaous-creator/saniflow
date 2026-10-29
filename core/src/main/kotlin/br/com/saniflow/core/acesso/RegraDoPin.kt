package br.com.saniflow.core.acesso

/**
 * PIN do aparelho da cozinha.
 *
 * Seis dígitos que a pessoa da equipe usa para assinar no aparelho
 * compartilhado da unidade. O PIN sozinho não abre nada: o servidor só aceita
 * o PIN junto com o segredo de um aparelho habilitado pela gestão, e bloqueia a
 * pessoa por 15 minutos depois de 5 erros. Mesmo assim, PIN que qualquer um
 * chuta na primeira tentativa fica de fora.
 *
 * A mesma regra está em `api/src/regra-do-pin.js`; os dois conferem a tabela
 * `core/src/test/resources/regra-do-pin-casos.json`.
 */
enum class ErroDoPin(val mensagem: String) {
    FORMATO("O PIN tem exatamente 6 números."),
    REPETIDO("Não use o mesmo número repetido. Escolha um PIN mais difícil de adivinhar."),
    SEQUENCIA("Não use uma sequência como 123456 ou 654321. Escolha um PIN mais difícil de adivinhar."),
    CONFIRMACAO_DIFERENTE("Os dois PINs não são iguais.")
}

object RegraDoPin {

    const val TAMANHO = 6

    /** Nulo quando o PIN pode ser usado. */
    fun validar(pin: String): ErroDoPin? = when {
        pin.length != TAMANHO || pin.any { it !in '0'..'9' } -> ErroDoPin.FORMATO
        pin.all { it == pin[0] } -> ErroDoPin.REPETIDO
        sequencia(pin, 1) || sequencia(pin, -1) -> ErroDoPin.SEQUENCIA
        else -> null
    }

    /** Para a tela de criação: o PIN e a repetição dele. */
    fun validar(pin: String, confirmacao: String): ErroDoPin? =
        validar(pin) ?: if (pin != confirmacao) ErroDoPin.CONFIRMACAO_DIFERENTE else null

    private fun sequencia(pin: String, passo: Int): Boolean =
        (1 until pin.length).all { pin[it] - pin[it - 1] == passo }
}
