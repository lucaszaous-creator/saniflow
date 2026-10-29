package br.com.saniflow.dados.rede

import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.dados.ManutencaoLocal
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/*
 * Manutenção, chamados e calibração por equipamento (G9). Fica fora de
 * ApiSaniflow.kt para não crescer o arquivo comum: usa o mesmo cliente e a
 * mesma base, com o token do aparelho. Gravar exige rede; o servidor confere
 * quem pode o quê e grava quem e quando pela sessão.
 */

@Serializable private data class RespostaDeManutencao(val manutencao: ManutencaoLocal.ManutencaoJson)
@Serializable private data class PedidoDeManutencao(val id: String, val versaoBase: Long, val dados: JsonObject)
@Serializable private data class ErroDeManutencao(val erro: String? = null)

private suspend fun falhaDeManutencao(resposta: HttpResponse) =
    ApiSaniflow.FalhaComMensagem(resposta.status.value, runCatching { resposta.body<ErroDeManutencao>().erro }.getOrNull())

suspend fun ApiSaniflow.baixarManutencao(credencial: Credencial): Result<ManutencaoLocal.ManutencaoJson> = runCatching {
    val resposta = cliente.get("$base/v1/manutencao") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
    if (resposta.status != HttpStatusCode.OK) throw falhaDeManutencao(resposta)
    resposta.body<RespostaDeManutencao>().manutencao
}

/** `area`: `chamados`, `planos` ou `calibracoes`. O id nasce quando o formulário abre (repetição vira "já aplicado"). */
suspend fun ApiSaniflow.salvarManutencao(credencial: Credencial, area: String, id: String, versaoBase: Long, dados: JsonObject): Result<Unit> = runCatching {
    require(area in setOf("chamados", "planos", "calibracoes")) { "Área de manutenção desconhecida" }
    val resposta = cliente.post("$base/v1/manutencao/$area") {
        header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
        contentType(ContentType.Application.Json)
        setBody(PedidoDeManutencao(id, versaoBase, dados))
    }
    if (resposta.status != HttpStatusCode.OK) throw falhaDeManutencao(resposta)
}
