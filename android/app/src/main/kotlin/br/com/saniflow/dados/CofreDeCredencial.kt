package br.com.saniflow.dados

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import br.com.saniflow.core.acesso.Credencial
import java.security.KeyStore
import java.time.Instant
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Onde a credencial fica.
 *
 * Não em DataStore e não em `SharedPreferences` cru: os dois são arquivos em
 * disco, e celular de cozinha é perdido, emprestado e roubado com frequência. A
 * chave é gerada dentro do Keystore do sistema e nunca sai de lá — o aplicativo
 * manda o texto para dentro e recebe o texto de volta, sem nunca ver o material
 * da chave.
 *
 * Sem biblioteca de terceiro. `androidx.security-crypto` faria o mesmo, mas está
 * há anos em alpha e arrastaria uma dependência inteira para guardar uma linha
 * de texto. São sessenta linhas de AES/GCM com a chave no Keystore, e o que elas
 * fazem está visível.
 */
class CofreDeCredencial(contexto: Context) {

    private val preferencias =
        contexto.getSharedPreferences("credencial", Context.MODE_PRIVATE)

    private val keystore: KeyStore =
        KeyStore.getInstance(PROVEDOR).apply { load(null) }

    /**
     * Guarda a credencial.
     *
     * O token, a validade e o identificador vão juntos e cifrados. Guardar a
     * validade fora do texto cifrado permitiria a alguém com acesso ao arquivo
     * estender a sessão editando um número.
     */
    fun guardar(credencial: Credencial) {
        val corpo = listOf(
            credencial.token,
            credencial.expiraEm.toEpochMilli().toString(),
            credencial.profissionalId,
            credencial.renovacao.orEmpty()
        ).joinToString(SEPARADOR)

        val cifra = Cipher.getInstance(TRANSFORMACAO).apply { init(Cipher.ENCRYPT_MODE, chave()) }
        val cifrado = cifra.doFinal(corpo.toByteArray(Charsets.UTF_8))

        preferencias.edit()
            .putString(CHAVE_VETOR, Base64.encodeToString(cifra.iv, Base64.NO_WRAP))
            .putString(CHAVE_CORPO, Base64.encodeToString(cifrado, Base64.NO_WRAP))
            .apply()
    }

    /**
     * Devolve a credencial guardada, ou nulo.
     *
     * Qualquer falha de decifragem devolve nulo e limpa o cofre. Chave do
     * Keystore invalidada — o que acontece quando a pessoa troca o bloqueio de
     * tela do aparelho — não é situação para derrubar o aplicativo: é situação
     * para pedir a entrada de novo.
     */
    fun ler(): Credencial? {
        val vetor = preferencias.getString(CHAVE_VETOR, null) ?: return null
        val corpo = preferencias.getString(CHAVE_CORPO, null) ?: return null

        return runCatching {
            val cifra = Cipher.getInstance(TRANSFORMACAO).apply {
                init(
                    Cipher.DECRYPT_MODE,
                    chave(),
                    GCMParameterSpec(TAMANHO_DA_ETIQUETA, Base64.decode(vetor, Base64.NO_WRAP))
                )
            }
            val aberto = cifra.doFinal(Base64.decode(corpo, Base64.NO_WRAP))
                .toString(Charsets.UTF_8)
                .split(SEPARADOR)

            require(aberto.size == 4) { "Credencial gravada em formato desconhecido" }

            Credencial(
                token = aberto[0],
                expiraEm = Instant.ofEpochMilli(aberto[1].toLong()),
                profissionalId = aberto[2],
                renovacao = aberto[3].ifBlank { null }
            )
        }.getOrElse {
            limpar()
            null
        }
    }

    fun limpar() {
        preferencias.edit().clear().apply()
    }

    /*
     * Aparelho da cozinha (item 9): o segredo que o servidor entregou uma vez,
     * com a mesma chave do Keystore e em arquivo separado, porque sair da conta
     * ([limpar]) não pode desabilitar o aparelho — a próxima pessoa entra por PIN.
     */
    private val preferenciasDoAparelho =
        contexto.getSharedPreferences("aparelho_da_cozinha", Context.MODE_PRIVATE)

    fun guardarAparelho(aparelho: AparelhoDaCozinha) {
        val corpo = listOf(aparelho.id, aparelho.segredo, aparelho.unidadeId, aparelho.nomeDaUnidade.replace(SEPARADOR, " "))
            .joinToString(SEPARADOR)
        val cifra = Cipher.getInstance(TRANSFORMACAO).apply { init(Cipher.ENCRYPT_MODE, chave()) }
        val cifrado = cifra.doFinal(corpo.toByteArray(Charsets.UTF_8))
        preferenciasDoAparelho.edit()
            .putString(CHAVE_VETOR, Base64.encodeToString(cifra.iv, Base64.NO_WRAP))
            .putString(CHAVE_CORPO, Base64.encodeToString(cifrado, Base64.NO_WRAP))
            .apply()
    }

    /** O aparelho habilitado, ou nulo; falha de decifragem esquece o aparelho. */
    fun lerAparelho(): AparelhoDaCozinha? {
        val vetor = preferenciasDoAparelho.getString(CHAVE_VETOR, null) ?: return null
        val corpo = preferenciasDoAparelho.getString(CHAVE_CORPO, null) ?: return null
        return runCatching {
            val cifra = Cipher.getInstance(TRANSFORMACAO).apply {
                init(Cipher.DECRYPT_MODE, chave(), GCMParameterSpec(TAMANHO_DA_ETIQUETA, Base64.decode(vetor, Base64.NO_WRAP)))
            }
            val aberto = cifra.doFinal(Base64.decode(corpo, Base64.NO_WRAP)).toString(Charsets.UTF_8).split(SEPARADOR)
            require(aberto.size == 4) { "Aparelho gravado em formato desconhecido" }
            AparelhoDaCozinha(id = aberto[0], segredo = aberto[1], unidadeId = aberto[2], nomeDaUnidade = aberto[3])
        }.getOrElse {
            esquecerAparelho()
            null
        }
    }

    fun esquecerAparelho() {
        preferenciasDoAparelho.edit().clear().apply()
    }

    /**
     * A chave, criada na primeira vez.
     *
     * Sem exigência de autenticação do usuário: o aplicativo é aberto dezenas de
     * vezes por turno, de luva, e pedir biometria a cada abertura faria a equipe
     * deixar a sessão aberta em um aparelho compartilhado — que é exatamente o
     * risco que se queria evitar.
     */
    private fun chave(): SecretKey {
        (keystore.getEntry(APELIDO, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }

        val gerador = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVEDOR)
        gerador.init(
            KeyGenParameterSpec.Builder(
                APELIDO,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setUserAuthenticationRequired(false)
                .build()
        )
        return gerador.generateKey()
    }

    private companion object {
        const val PROVEDOR = "AndroidKeyStore"
        const val APELIDO = "br.com.saniflow.credencial"
        const val TRANSFORMACAO = "AES/GCM/NoPadding"
        const val TAMANHO_DA_ETIQUETA = 128
        const val CHAVE_VETOR = "vetor"
        const val CHAVE_CORPO = "corpo"

        /**
         * Separador improvável dentro de um token JWT, que é base64url e não
         * contém `|`. Um token que contivesse o separador quebraria a leitura —
         * e a leitura devolve nulo em vez de dado errado, então a falha aparece
         * como pedido de entrada, e não como sessão corrompida.
         */
        const val SEPARADOR = "|"
    }
}
