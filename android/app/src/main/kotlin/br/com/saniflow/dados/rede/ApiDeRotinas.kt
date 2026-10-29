package br.com.saniflow.dados.rede

import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.dados.RotinasLocal
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import kotlinx.serialization.Serializable

/*
 * Rotinas da equipe (G18). Fica fora de ApiSaniflow.kt, como a manutenção: só
 * leitura, com o token do aparelho. Quem programa é a gestão, no portal.
 */

@Serializable private data class RespostaDeRotinas(val rotinas: RotinasLocal.RotinasJson)
@Serializable private data class ErroDeRotinas(val erro: String? = null)

suspend fun ApiSaniflow.baixarRotinas(credencial: Credencial): Result<RotinasLocal.RotinasJson> = runCatching {
    val resposta = cliente.get("$base/v1/rotinas") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
    if (resposta.status != HttpStatusCode.OK) {
        throw ApiSaniflow.FalhaComMensagem(resposta.status.value, runCatching { resposta.body<ErroDeRotinas>().erro }.getOrNull())
    }
    resposta.body<RespostaDeRotinas>().rotinas
}
