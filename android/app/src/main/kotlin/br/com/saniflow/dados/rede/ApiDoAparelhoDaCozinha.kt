package br.com.saniflow.dados.rede

import br.com.saniflow.core.acesso.Credencial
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
import java.time.Instant

/*
 * Aparelho da cozinha e PIN por pessoa (item 9), rotas de api/src/shared-devices.js.
 *
 * O segredo do aparelho e o PIN vão sempre no corpo do POST, nunca na URL. A
 * resposta de recusa traz a frase pronta (`erro`), que a tela mostra como veio:
 * o servidor responde igual para pessoa sem acesso, aparelho revogado e PIN
 * errado, e o aplicativo não tenta adivinhar qual foi.
 */

@Serializable
data class AparelhoHabilitadoJson(val id: String, val unidadeId: String, val nome: String, val criadoEm: String? = null)

@Serializable
data class AparelhoDaListaJson(
    val id: String,
    val unidadeId: String,
    val unidade: String? = null,
    val nome: String,
    val criadoEm: String? = null,
    val criadoPor: String? = null,
    val revogadoEm: String? = null
)

@Serializable
data class PessoaDoAparelhoJson(val id: String, val nome: String)

@Serializable
data class EstadoDoPinJson(val definido: Boolean = false, val atualizadoEm: String? = null, val permitido: Boolean = false)

@Serializable private data class RespostaDeHabilitacao(val aparelho: AparelhoHabilitadoJson, val segredo: String)
@Serializable private data class RespostaDaListaDeAparelhos(val aparelhos: List<AparelhoDaListaJson> = emptyList())
@Serializable private data class PedidoDeHabilitacao(val unidadeId: String, val nome: String)
@Serializable private data class PedidoDeRevogacao(val id: String)
@Serializable private data class PedidoDoPin(val pin: String)
@Serializable private data class PedidoDoAparelho(val aparelhoId: String, val segredo: String)
@Serializable private data class PedidoDeEntradaPorPin(val aparelhoId: String, val segredo: String, val pessoaId: String, val pin: String)
@Serializable private data class RespostaDasPessoas(val unidadeId: String, val pessoas: List<PessoaDoAparelhoJson> = emptyList())
@Serializable private data class ErroDoAparelho(val erro: String? = null)

/** Recusa com a frase do servidor; 401 no aparelho é recusa genérica, 423 é PIN bloqueado. */
class FalhaDoAparelho(val status: Int, val mensagem: String?) : Exception(mensagem ?: "O servidor respondeu $status") {
    val bloqueado: Boolean get() = status == 423
    val aparelhoRecusado: Boolean get() = status == 401
}

private suspend fun falhaDoAparelho(resposta: HttpResponse) =
    FalhaDoAparelho(resposta.status.value, runCatching { resposta.body<ErroDoAparelho>().erro }.getOrNull())

/** Gestão: habilita este celular para a unidade. O segredo só vem nesta resposta. */
suspend fun ApiSaniflow.habilitarAparelhoDaCozinha(credencial: Credencial, unidadeId: String, nome: String): Result<Pair<AparelhoHabilitadoJson, String>> = runCatching {
    val resposta = cliente.post("$base/v1/aparelhos-cozinha") {
        header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
        contentType(ContentType.Application.Json)
        setBody(PedidoDeHabilitacao(unidadeId, nome))
    }
    if (resposta.status != HttpStatusCode.Created) throw falhaDoAparelho(resposta)
    resposta.body<RespostaDeHabilitacao>().let { it.aparelho to it.segredo }
}

suspend fun ApiSaniflow.aparelhosDaCozinha(credencial: Credencial): Result<List<AparelhoDaListaJson>> = runCatching {
    val resposta = cliente.get("$base/v1/aparelhos-cozinha") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
    if (resposta.status != HttpStatusCode.OK) throw falhaDoAparelho(resposta)
    resposta.body<RespostaDaListaDeAparelhos>().aparelhos
}

suspend fun ApiSaniflow.revogarAparelhoDaCozinha(credencial: Credencial, id: String): Result<Unit> = runCatching {
    val resposta = cliente.post("$base/v1/aparelhos-cozinha/revogar") {
        header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
        contentType(ContentType.Application.Json)
        setBody(PedidoDeRevogacao(id))
    }
    // 404: o aparelho já não existe nesta organização; para o celular, é o mesmo que revogado.
    if (resposta.status != HttpStatusCode.NoContent && resposta.status != HttpStatusCode.NotFound) throw falhaDoAparelho(resposta)
}

suspend fun ApiSaniflow.estadoDoPin(credencial: Credencial): Result<EstadoDoPinJson> = runCatching {
    val resposta = cliente.get("$base/v1/acesso/pin") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
    if (resposta.status != HttpStatusCode.OK) throw falhaDoAparelho(resposta)
    resposta.body<EstadoDoPinJson>()
}

suspend fun ApiSaniflow.definirPin(credencial: Credencial, pin: String): Result<EstadoDoPinJson> = runCatching {
    val resposta = cliente.post("$base/v1/acesso/pin/definir") {
        header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
        contentType(ContentType.Application.Json)
        setBody(PedidoDoPin(pin))
    }
    if (resposta.status != HttpStatusCode.OK) throw falhaDoAparelho(resposta)
    resposta.body<EstadoDoPinJson>()
}

/** Quem pode assinar neste aparelho: só nomes. */
suspend fun ApiSaniflow.pessoasDoAparelho(aparelhoId: String, segredo: String): Result<List<PessoaDoAparelhoJson>> = runCatching {
    val resposta = cliente.post("$base/v1/acesso/pin/pessoas") {
        contentType(ContentType.Application.Json)
        setBody(PedidoDoAparelho(aparelhoId, segredo))
    }
    if (resposta.status != HttpStatusCode.OK) throw falhaDoAparelho(resposta)
    resposta.body<RespostaDasPessoas>().pessoas
}

/** PIN certo: uma sessão comum, mais curta, em nome da pessoa escolhida. */
suspend fun ApiSaniflow.entrarComPin(aparelhoId: String, segredo: String, pessoaId: String, pin: String): Result<ApiSaniflow.Entrada> = runCatching {
    val resposta = cliente.post("$base/v1/acesso/pin") {
        contentType(ContentType.Application.Json)
        setBody(PedidoDeEntradaPorPin(aparelhoId, segredo, pessoaId, pin))
    }
    if (resposta.status != HttpStatusCode.OK) throw falhaDoAparelho(resposta)
    val corpo = resposta.body<ApiSaniflow.RespostaDeEntrada>()
    check(corpo.profissionalId == pessoaId) { "A entrada por PIN devolveu outra pessoa." }
    ApiSaniflow.Entrada(
        credencial = Credencial(
            token = corpo.token,
            expiraEm = Instant.ofEpochMilli(corpo.expiraEmMillis),
            profissionalId = corpo.profissionalId,
            renovacao = corpo.renovacao
        ),
        nome = corpo.nome,
        registroProfissional = corpo.registroProfissional,
        perfilBruto = corpo.perfil
    )
}
