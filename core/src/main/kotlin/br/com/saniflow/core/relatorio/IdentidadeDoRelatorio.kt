package br.com.saniflow.core.relatorio

/**
 * Identidade da consultoria no cabeçalho dos relatórios (visita, dossiê).
 *
 * Definida no portal (Configurações) e baixada com os dados da conta. Versão 0
 * é "nunca personalizada": o relatório mantém o cabeçalho padrão do Bopra, para
 * nada mudar para quem não configurou.
 */
data class IdentidadeDoRelatorio(
    val nomeDeExibicao: String,
    val registro: String = "",
    val contato: String = "",
    val rodape: String = "",
    val logoSha256: String? = null,
    val versao: Long = 0
) {
    val personalizada: Boolean get() = versao > 0 && nomeDeExibicao.isNotBlank()

    /** "CRN-3 12345 · (11) 4000-0000": registro e contato numa linha, sem sobra. */
    val linhaDeContato: String
        get() = listOf(registro, contato).map(String::trim).filter(String::isNotEmpty).joinToString(" · ")

    /** Rodapé de cada página: o texto da consultoria, quando houver, e a origem do documento. */
    fun rodapeDaPagina(numero: Int): Pair<String, String> =
        if (personalizada) (rodape.trim().ifEmpty { nomeDeExibicao.trim() }) to "Gerado com Bopra · Página $numero"
        else "Bopra" to "Página $numero"

    companion object {
        private val SHA256 = Regex("^[0-9a-f]{64}$")

        /** Só aceita hash bem formado: é ele que decide se o logo guardado ainda vale. */
        fun hashValido(valor: String?): Boolean = valor != null && SHA256.matches(valor)
    }
}
