package br.com.saniflow.core.acesso

/**
 * Recuperação de senha dentro do aplicativo.
 *
 * Duas etapas: pedir o link por e-mail e, ao abrir o link, criar a nova senha.
 * As regras repetem as da API (`/v1/acesso/redefinir`) para recusar no aparelho,
 * com a frase certa, a senha que o servidor recusaria sem explicar o motivo.
 */

/** O que impede a recuperação de seguir. `campo` diz onde a frase aparece. */
enum class ErroDeRecuperacao(val campo: CampoDeRecuperacao, val mensagem: String) {
    EMAIL_VAZIO(CampoDeRecuperacao.EMAIL, ErroDeEntrada.EMAIL_VAZIO.mensagem),
    EMAIL_SEM_FORMATO(CampoDeRecuperacao.EMAIL, ErroDeEntrada.EMAIL_SEM_FORMATO.mensagem),
    SENHA_CURTA(CampoDeRecuperacao.SENHA, "A nova senha precisa de pelo menos 12 caracteres."),
    SENHA_LONGA(CampoDeRecuperacao.SENHA, "A nova senha pode ter no máximo 128 caracteres."),
    SENHA_FRACA(CampoDeRecuperacao.SENHA, "Use letra maiúscula, letra minúscula, número e símbolo."),
    CONFIRMACAO_DIFERENTE(CampoDeRecuperacao.CONFIRMACAO, "As duas senhas não são iguais."),
    LINK_EXPIRADO(CampoDeRecuperacao.NENHUM, "Este link expirou ou já foi utilizado. Peça um novo link."),
    SENHA_RECUSADA(CampoDeRecuperacao.NENHUM, "Não foi possível definir esta senha. Peça outro link e escolha uma senha diferente."),
    MUITAS_TENTATIVAS(CampoDeRecuperacao.NENHUM, "Muitas tentativas seguidas. Espere alguns minutos e tente de novo."),
    SEM_REDE(CampoDeRecuperacao.NENHUM, "Sem conexão agora. A recuperação de senha precisa de rede."),
    SERVIDOR_INDISPONIVEL(CampoDeRecuperacao.NENHUM, ErroDeEntrada.SERVIDOR_INDISPONIVEL.mensagem)
}

enum class CampoDeRecuperacao { EMAIL, SENHA, CONFIRMACAO, NENHUM }

object ValidacaoDeRecuperacao {

    const val TAMANHO_MINIMO_DA_NOVA_SENHA = 12
    const val TAMANHO_MAXIMO_DA_NOVA_SENHA = 128

    fun validarEmail(email: String): List<ErroDeRecuperacao> {
        val limpo = email.trim().lowercase()
        return when {
            limpo.isBlank() -> listOf(ErroDeRecuperacao.EMAIL_VAZIO)
            !ValidacaoDeEntrada.pareceEmail(limpo) -> listOf(ErroDeRecuperacao.EMAIL_SEM_FORMATO)
            else -> emptyList()
        }
    }

    fun validarNovaSenha(senha: String, confirmacao: String): List<ErroDeRecuperacao> {
        val erros = mutableListOf<ErroDeRecuperacao>()
        when {
            senha.length < TAMANHO_MINIMO_DA_NOVA_SENHA -> erros += ErroDeRecuperacao.SENHA_CURTA
            senha.length > TAMANHO_MAXIMO_DA_NOVA_SENHA -> erros += ErroDeRecuperacao.SENHA_LONGA
            !forte(senha) -> erros += ErroDeRecuperacao.SENHA_FRACA
        }
        if (erros.isEmpty() && senha != confirmacao) erros += ErroDeRecuperacao.CONFIRMACAO_DIFERENTE
        return erros
    }

    /** Mesmo critério da API: minúscula, maiúscula, número e algo fora de A–Z/0–9. */
    private fun forte(senha: String): Boolean =
        senha.any { it in 'a'..'z' } && senha.any { it in 'A'..'Z' } &&
            senha.any { it in '0'..'9' } && senha.any { it !in 'a'..'z' && it !in 'A'..'Z' && it !in '0'..'9' }
}

/**
 * Link de recuperação aberto pelo App Link.
 *
 * Forma: `https://<portal>/redefinir-senha/#recovery_token=<token>`. O token vem
 * no fragmento, que o navegador nunca envia ao servidor; aqui ele só é lido.
 */
object LinkDeRecuperacao {

    const val CAMINHO = "/redefinir-senha/"
    private val formatoDoToken = Regex("^[A-Za-z0-9_-]{20,512}$")

    fun tokenDe(url: String): String? {
        val fragmento = url.substringAfter('#', missingDelimiterValue = "")
        val semFragmento = url.substringBefore('#')
        if (!semFragmento.startsWith("https://") || !semFragmento.substringAfter("://").let { endereco ->
                val caminho = "/" + endereco.substringAfter('/', missingDelimiterValue = "")
                caminho.substringBefore('?') == CAMINHO
            }) return null
        val token = fragmento.split('&')
            .firstOrNull { it.startsWith("recovery_token=") }
            ?.substringAfter('=')
            ?: return null
        return token.takeIf { formatoDoToken.matches(it) }
    }
}
