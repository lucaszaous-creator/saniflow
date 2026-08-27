package br.com.saniflow.core.acesso

import java.time.Duration
import java.time.Instant

/**
 * Entrada no aplicativo.
 *
 * A validação mora aqui, e não na tela, por dois motivos. O primeiro é o de
 * sempre: o iPhone e o Android precisam recusar exatamente a mesma senha, com
 * exatamente a mesma frase. O segundo é que a mensagem de erro de entrada é a
 * primeira coisa que alguém lê do produto, e frase de erro escrita duas vezes
 * vira frase de erro diferente na terceira alteração.
 */

/** O que a pessoa digitou na tela de entrada. */
data class PedidoDeEntrada(
    val email: String,
    val senha: String
) {
    /** Normaliza antes de enviar: espaço no fim e maiúscula no e-mail são erro de digitação, não credencial diferente. */
    fun normalizado(): PedidoDeEntrada = copy(email = email.trim().lowercase())
}

/**
 * O que impede a entrada de seguir.
 *
 * `mensagem` é o que aparece embaixo do campo. Diz o que está errado e o que
 * fazer — nunca só "inválido", que obriga a pessoa a adivinhar qual dos dois
 * campos o aplicativo não gostou.
 */
enum class ErroDeEntrada(val campo: CampoDeEntrada, val mensagem: String) {
    EMAIL_VAZIO(CampoDeEntrada.EMAIL, "Informe o e-mail cadastrado."),
    EMAIL_SEM_FORMATO(CampoDeEntrada.EMAIL, "Esse e-mail não parece completo. Confira se falta algo depois do @."),
    SENHA_VAZIA(CampoDeEntrada.SENHA, "Informe a senha."),
    SENHA_CURTA(CampoDeEntrada.SENHA, "A senha tem no mínimo 8 caracteres."),
    CREDENCIAL_RECUSADA(CampoDeEntrada.NENHUM, "E-mail ou senha não conferem."),
    SEM_REDE(CampoDeEntrada.NENHUM, "Sem conexão para entrar agora. A entrada precisa de rede uma vez; depois disso o aplicativo trabalha offline."),
    SERVIDOR_INDISPONIVEL(CampoDeEntrada.NENHUM, "O servidor não respondeu. Tente de novo em alguns minutos.")
}

enum class CampoDeEntrada { EMAIL, SENHA, NENHUM }

/**
 * Validação do que foi digitado, antes de gastar rede.
 *
 * Deliberadamente rasa: confere que há um `@` com algo dos dois lados e um ponto
 * depois dele. Validar e-mail por expressão regular completa é um clássico que
 * recusa endereço legítimo — e quem decide se o endereço existe é o servidor,
 * não o aplicativo.
 */
object ValidacaoDeEntrada {

    const val TAMANHO_MINIMO_DA_SENHA = 8

    fun validar(pedido: PedidoDeEntrada): List<ErroDeEntrada> {
        val limpo = pedido.normalizado()
        val erros = mutableListOf<ErroDeEntrada>()

        when {
            limpo.email.isBlank() -> erros += ErroDeEntrada.EMAIL_VAZIO
            !pareceEmail(limpo.email) -> erros += ErroDeEntrada.EMAIL_SEM_FORMATO
        }

        when {
            limpo.senha.isEmpty() -> erros += ErroDeEntrada.SENHA_VAZIA
            limpo.senha.length < TAMANHO_MINIMO_DA_SENHA -> erros += ErroDeEntrada.SENHA_CURTA
        }

        return erros
    }

    fun pareceEmail(valor: String): Boolean {
        if (valor.count { it == '@' } != 1) return false
        val (antes, depois) = valor.split("@")
        if (antes.isBlank() || depois.isBlank()) return false
        if (valor.any { it.isWhitespace() }) return false
        val ponto = depois.lastIndexOf('.')
        return ponto > 0 && ponto < depois.length - 1
    }
}

/**
 * Credencial de acesso concedida pelo servidor.
 *
 * Fica no armazenamento de chaves do sistema — Keystore no Android, Keychain no
 * iOS — e nunca em preferências: celular de cozinha é perdido, emprestado e
 * roubado com frequência, e preferência é um arquivo em disco que qualquer
 * cópia do aparelho carrega junto.
 */
data class Credencial(
    val token: String,
    val expiraEm: Instant,
    val profissionalId: String,
    val renovacao: String? = null
) {
    fun valida(agora: Instant): Boolean = expiraEm.isAfter(agora)

    /**
     * Perto de vencer.
     *
     * A renovação é tentada com folga porque a alternativa é a sessão cair no
     * meio de uma vistoria — e a vistoria é justamente o momento em que a
     * unidade costuma não ter sinal para reautenticar.
     */
    fun precisaRenovar(agora: Instant, folga: Duration = FOLGA_PADRAO): Boolean =
        expiraEm.minus(folga).isBefore(agora)

    companion object {
        val FOLGA_PADRAO: Duration = Duration.ofDays(2)
    }
}
