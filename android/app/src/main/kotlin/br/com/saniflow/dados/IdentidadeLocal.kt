package br.com.saniflow.dados

import android.content.Context
import br.com.saniflow.core.relatorio.IdentidadeDoRelatorio
import br.com.saniflow.dados.rede.ApiSaniflow
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest

/**
 * Identidade da consultoria guardada no aparelho, por conta (o mesmo escopo do
 * banco local), para o PDF sair com ela também sem rede.
 *
 * O logo só é baixado quando o hash muda, e só é guardado se os bytes baterem
 * com o hash que veio no snapshot: arquivo corrompido ou trocado não vira
 * cabeçalho de relatório.
 */
class IdentidadeLocal(private val contexto: Context, private val escopo: () -> String) {

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private fun pasta(): File {
        val nome = MessageDigest.getInstance("SHA-256").digest(escopo().toByteArray())
            .joinToString("") { "%02x".format(it) }.take(32)
        return File(contexto.filesDir, "identidade/$nome").apply { if (!exists()) mkdirs() }
    }
    private fun arquivoDosDados() = File(pasta(), "identidade.json")
    private fun arquivoDoLogo() = File(pasta(), "logo.bin")

    /** Identidade e logo para o PDF; nulo quando a conta não personalizou. */
    fun ler(): Pair<IdentidadeDoRelatorio, ByteArray?>? {
        val dados = arquivoDosDados().takeIf(File::isFile) ?: return null
        val id = runCatching { json.decodeFromString<ApiSaniflow.IdentidadeJson>(dados.readText()) }.getOrNull() ?: return null
        val identidade = IdentidadeDoRelatorio(id.nomeDeExibicao, id.registro, id.contato, id.rodape, id.logoSha256, id.versao)
        if (!identidade.personalizada) return null
        val logo = arquivoDoLogo().takeIf { it.isFile && IdentidadeDoRelatorio.hashValido(id.logoSha256) }
            ?.readBytes()?.takeIf { sha256(it) == id.logoSha256 }
        return identidade to logo
    }

    /**
     * Atualiza a partir do snapshot. Falha ao baixar o logo não apaga o que já
     * havia: o próximo snapshot tenta de novo.
     */
    suspend fun atualizar(recebida: ApiSaniflow.IdentidadeJson?, baixarLogo: suspend () -> ByteArray?) {
        if (recebida == null) return // servidor antigo: mantém o que havia
        if (recebida.versao <= 0 || recebida.nomeDeExibicao.isBlank()) {
            arquivoDosDados().delete(); arquivoDoLogo().delete(); return
        }
        val anterior = runCatching { json.decodeFromString<ApiSaniflow.IdentidadeJson>(arquivoDosDados().readText()) }.getOrNull()
        val hash = recebida.logoSha256
        when {
            hash == null -> arquivoDoLogo().delete()
            !IdentidadeDoRelatorio.hashValido(hash) -> arquivoDoLogo().delete()
            anterior?.logoSha256 != hash || !arquivoDoLogo().isFile -> {
                val bytes = runCatching { baixarLogo() }.getOrNull()
                if (bytes != null && sha256(bytes) == hash) gravarComTroca(arquivoDoLogo(), bytes)
            }
        }
        gravarComTroca(arquivoDosDados(), json.encodeToString(ApiSaniflow.IdentidadeJson.serializer(), recebida).toByteArray())
    }

    private fun gravarComTroca(destino: File, bytes: ByteArray) {
        val temporario = File(destino.parentFile, destino.name + ".tmp")
        temporario.writeBytes(bytes)
        if (!temporario.renameTo(destino)) { destino.delete(); temporario.renameTo(destino) }
    }

    private fun sha256(bytes: ByteArray) =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
}
