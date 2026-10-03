package br.com.saniflow.dados.rede

import br.com.saniflow.core.acesso.Credencial
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.header
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsChannel
import io.ktor.http.HttpHeaders
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.utils.io.readAvailable
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.time.Instant
import java.util.Base64
import java.util.UUID
import kotlinx.serialization.Serializable

const val LIMITE_DE_ANEXO = 5 * 1024 * 1024
fun hashDeAnexo(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

@Serializable data class ConfirmacaoDeAnexo(val id: String, val sha256: String, val caminho: String)
@Serializable private data class FotoParaEnvio(val unidadeId: String, val visitaId: String, val tipo: String,
    val capturadoEmMillis: Long, val sha256: String, val conteudo: String)

suspend fun ApiSaniflow.enviarFoto(id: String, unidadeId: String, visitaId: String, capturadoEm: Instant,
    bytes: ByteArray, credencial: Credencial): ConfirmacaoDeAnexo {
    listOf(id, unidadeId, visitaId).forEach { UUID.fromString(it) }
    require(credencial.valida(Instant.now())) { "Entre novamente para enviar a evidência." }
    require(bytes.size in 4..LIMITE_DE_ANEXO && bytes[0] == 0xff.toByte() && bytes[1] == 0xd8.toByte() && bytes[2] == 0xff.toByte()) { "Evidência JPEG inválida ou maior que 5 MB." }
    val hash = hashDeAnexo(bytes)
    val resposta = cliente.post("$base/v1/anexos/$id/arquivo") {
        header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
        contentType(ContentType.Application.Json)
        setBody(FotoParaEnvio(unidadeId, visitaId, "image/jpeg", capturadoEm.toEpochMilli(), hash, Base64.getEncoder().encode(bytes).toString(Charsets.US_ASCII)))
    }
    check(resposta.status.value in listOf(200, 201)) { "O envio da evidência não foi confirmado (${resposta.status.value})." }
    val confirmado = resposta.body<ConfirmacaoDeAnexo>()
    check(confirmado.id == id && confirmado.sha256 == hash && confirmado.caminho.isNotBlank()) { "O servidor não confirmou o mesmo arquivo. A foto continua no aparelho." }
    return confirmado
}

suspend fun ApiSaniflow.baixarFoto(id: String, hash: String, credencial: Credencial): ByteArray {
    UUID.fromString(id)
    require(Regex("[0-9a-f]{64}").matches(hash) && credencial.valida(Instant.now())) { "Entre novamente para baixar a evidência." }
    val resposta = cliente.get("$base/v1/anexos/$id/arquivo") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
    check(resposta.status.value == 200) { "Evidência indisponível para esta conta." }
    check(resposta.headers[HttpHeaders.ContentType]?.substringBefore(';') == "image/jpeg") { "O servidor não devolveu uma imagem JPEG." }
    check(resposta.headers["X-Saniflow-File-Revision"] == hash) { "A evidência mudou. Sincronize antes de abrir novamente." }
    check((resposta.headers[HttpHeaders.ContentLength]?.toLongOrNull() ?: 0) <= LIMITE_DE_ANEXO) { "A evidência excede 5 MB." }
    val canal = resposta.bodyAsChannel()
    val saida = ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (true) {
        val lidos = canal.readAvailable(buffer)
        if (lidos < 0) break
        check(saida.size() + lidos <= LIMITE_DE_ANEXO) { "A evidência excede 5 MB." }
        saida.write(buffer, 0, lidos)
    }
    val bytes = saida.toByteArray()
    check(bytes.size >= 4 && bytes[0] == 0xff.toByte() && bytes[1] == 0xd8.toByte() && bytes[2] == 0xff.toByte() && hashDeAnexo(bytes) == hash) { "A integridade da evidência não confere." }
    return bytes
}
