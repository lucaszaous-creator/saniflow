package br.com.saniflow.dados.rede

import br.com.saniflow.core.acesso.Credencial
import io.ktor.client.call.body
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import java.time.Instant
import java.util.Base64
import java.util.UUID

const val LIMITE_DE_PDF_DE_DOCUMENTO = 10 * 1024 * 1024

@Serializable private data class PdfDeDocumentoParaEnvio(val conteudo: String, val nome: String)

/** O que o servidor devolve depois de guardar o PDF, igual ao envio do portal. */
@Serializable data class ConfirmacaoDeDocumento(val caminho: String, val nome: String)

/**
 * Envia o PDF de um documento já conhecido pelo servidor.
 *
 * Mesmo corpo do portal (`conteudo` em base64 e `nome`), com o bearer do
 * aplicativo no lugar do cookie. O vínculo do arquivo ao documento sobe depois,
 * pela fila, como a atualização que o portal faz.
 */
suspend fun ApiSaniflow.enviarPdfDeDocumento(
    id: String,
    bytes: ByteArray,
    nome: String,
    credencial: Credencial
): ConfirmacaoDeDocumento {
    UUID.fromString(id)
    require(credencial.valida(Instant.now())) { "Entre novamente para enviar o documento." }
    require(bytes.size in 5..LIMITE_DE_PDF_DE_DOCUMENTO && String(bytes, 0, 5, Charsets.US_ASCII) == "%PDF-") {
        "PDF inválido ou maior que 10 MB."
    }
    val resposta = cliente.post("$base/v1/documentos/$id/arquivo") {
        header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
        contentType(ContentType.Application.Json)
        setBody(PdfDeDocumentoParaEnvio(Base64.getEncoder().encodeToString(bytes), nome.take(160)))
    }
    check(resposta.status.value in listOf(200, 201)) { "O envio do PDF não foi confirmado (${resposta.status.value})." }
    val confirmado = resposta.body<ConfirmacaoDeDocumento>()
    check(confirmado.caminho.isNotBlank()) { "O servidor não confirmou o arquivo. O PDF continua no aparelho." }
    return confirmado
}
