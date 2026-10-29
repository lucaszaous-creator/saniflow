package br.com.saniflow.dados

/**
 * Este celular habilitado como aparelho da cozinha de uma unidade (item 9).
 *
 * O [segredo] é o que o servidor entregou uma única vez ao habilitar; fica só no
 * [CofreDeCredencial], cifrado com a chave do Keystore. Ele não abre sessão
 * sozinho: só junto com o PIN de uma pessoa da equipe com acesso à unidade.
 */
data class AparelhoDaCozinha(
    val id: String,
    val segredo: String,
    val unidadeId: String,
    val nomeDaUnidade: String
) {
    override fun toString(): String = "AparelhoDaCozinha(id=$id, unidadeId=$unidadeId)"
}
