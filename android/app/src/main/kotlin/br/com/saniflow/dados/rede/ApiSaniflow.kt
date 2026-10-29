package br.com.saniflow.dados.rede

import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.acesso.ErroDeEntrada
import br.com.saniflow.core.acesso.ErroDeRecuperacao
import br.com.saniflow.core.acesso.PedidoDeEntrada
import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.dados.local.EventoDeTrilhaEntidade
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.defaultRequest
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.header
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import java.time.Instant

/**
 * Cliente do servidor de sincronização.
 *
 * A API é deliberadamente estreita: sobe um lote de alterações, sobe a trilha,
 * baixa o cadastro. Não há endpoint de leitura de registro de campo, porque o
 * aplicativo lê do banco local — buscar na rede o que já está no aparelho é o
 * caminho mais curto para uma tela que fica girando na câmara fria.
 */
class ApiSaniflow(
    internal val base: String
) {

    fun fechar() { cliente.close() }

    @Serializable
    data class AlteracaoParaEnvio(
        val id: String,
        val entidade: String,
        val registroId: String,
        val tipo: String,
        val corpo: String,
        val criadaEmMillis: Long,
        val autorId: String,
        val versaoBase: Long? = null
    )

    @Serializable
    data class EventoParaEnvio(
        val id: String,
        val unidadeId: String?,
        val entidade: String,
        val registroId: String,
        val acao: String,
        val descricao: String,
        val autorId: String,
        val autorNome: String,
        val latitude: Double? = null,
        val longitude: Double? = null,
        val valorAnterior: String? = null,
        val valorNovo: String? = null,
        val corrigeEvento: String? = null,
        val registradoEmMillis: Long
    )

    @Serializable
    data class PedidoDeEntradaJson(val email: String, val senha: String)

    @Serializable
    data class PedidoDeRenovacaoJson(val renovacao: String)

    @Serializable
    data class PedidoDeSaidaJson(val renovacao: String? = null)

    @Serializable
    data class RespostaDeEntrada(
        val token: String,
        val expiraEmMillis: Long,
        val profissionalId: String,
        val nome: String,
        val registroProfissional: String? = null,
        val perfil: String,
        val renovacao: String? = null
    )

    @Serializable
    data class RespostaDeEnvio(
        val aceitos: List<String> = emptyList(),
        val recusados: List<Recusa> = emptyList()
    )

    @Serializable
    data class Recusa(val id: String, val motivo: String, val versaoNoServidor: Long? = null)

    @Serializable
    data class UnidadeDoSnapshot(
        val id: String,
        val nome: String,
        val segmento: String,
        val cnpj: String? = null,
        val municipio: String? = null,
        val uf: String? = null,
        val responsavelLocal: String? = null,
        val timeZone: String = "America/Sao_Paulo"
    )

    @Serializable
    data class ProfissionalDoSnapshot(
        val id: String,
        val nome: String,
        val email: String,
        val perfil: String,
        val registroProfissional: String? = null,
        val unidades: List<String> = emptyList(),
        val modulos: List<String> = emptyList(),
        val modulosPorUnidade: Map<String, List<String>> = emptyMap()
    )

    @Serializable
    data class RegistroDoSnapshot(
        val id: String,
        val unidadeId: String,
        val versao: Long,
        val corpo: JsonObject,
        val atualizadoEm: String,
        val timeZone: String? = null,
        val registradoEmMillis: Long? = null
    )

    /** Modelo de visita: vale para a organização inteira, por isso fica fora de `registros`. */
    @Serializable
    data class RoteiroDoSnapshot(
        val id: String,
        val versao: Long,
        val atualizadoEm: String,
        val corpo: JsonObject
    )

    @Serializable
    data class RespostaDeSnapshot(
        val geradoEm: String,
        val unidades: List<UnidadeDoSnapshot> = emptyList(),
        val profissionais: List<ProfissionalDoSnapshot> = emptyList(),
        val registros: Map<String, List<RegistroDoSnapshot>> = emptyMap(),
        /** Ausente em servidor antigo: aí a RDC 216 do núcleo continua valendo. */
        val roteiros: List<RoteiroDoSnapshot>? = null,
        /** Identidade da consultoria nos PDFs; ausente em servidor antigo. */
        val identidade: IdentidadeJson? = null
    )

    @Serializable
    data class IdentidadeJson(
        val nomeDeExibicao: String = "",
        val registro: String = "",
        val contato: String = "",
        val rodape: String = "",
        val logoSha256: String? = null,
        val versao: Long = 0
    )

    /** O que a pessoa recebe por e-mail; `recebe` diz se o perfil dela recebe avisos. */
    @Serializable
    data class AvisosJson(
        val temperatura: Boolean = true,
        val validades: Boolean = true,
        val semanal: Boolean = true,
        val recebe: Boolean = false
    )

    @Serializable
    private data class RespostaDeAvisos(val avisos: AvisosJson)

    @Serializable
    private data class PedidoDeAvisos(val temperatura: Boolean, val validades: Boolean, val semanal: Boolean)

    /** Resposta recusada pelo servidor; 401 quer dizer sessão vencida neste aparelho. */
    class FalhaDeAvisos(val status: Int) : Exception("O servidor respondeu $status")

    suspend fun lerAvisos(credencial: Credencial): Result<AvisosJson> = runCatching {
        val resposta = cliente.get("$base/v1/avisos") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
        if (resposta.status != HttpStatusCode.OK) throw FalhaDeAvisos(resposta.status.value)
        resposta.body<RespostaDeAvisos>().avisos
    }

    suspend fun salvarAvisos(credencial: Credencial, avisos: AvisosJson): Result<AvisosJson> = runCatching {
        val resposta = cliente.post("$base/v1/avisos") {
            header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
            contentType(ContentType.Application.Json)
            setBody(PedidoDeAvisos(avisos.temperatura, avisos.validades, avisos.semanal))
        }
        if (resposta.status != HttpStatusCode.OK) throw FalhaDeAvisos(resposta.status.value)
        resposta.body<RespostaDeAvisos>().avisos
    }

    /** Decisão da gestão sobre a ação corretiva de uma leitura (item 10). */
    @Serializable
    data class RevisaoJson(
        val registroId: String,
        val decisao: String,
        val motivo: String = "",
        val decididoPorNome: String = "",
        val decididoEmMillis: Long = 0,
        val versao: Long = 0
    )
    @Serializable private data class RespostaDeRevisoes(val revisoes: List<RevisaoJson> = emptyList())
    @Serializable private data class RespostaDeRevisao(val revisao: RevisaoJson)
    @Serializable private data class PedidoDeRevisao(val registroId: String, val versaoBase: Long, val decisao: String, val motivo: String)

    suspend fun lerRevisoes(credencial: Credencial): Result<List<RevisaoJson>> = runCatching {
        val resposta = cliente.get("$base/v1/revisoes-de-acao") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
        if (resposta.status != HttpStatusCode.OK) throw FalhaDeAvisos(resposta.status.value)
        resposta.body<RespostaDeRevisoes>().revisoes
    }

    suspend fun revisarAcao(credencial: Credencial, registroId: String, versaoBase: Long, decisao: String, motivo: String): Result<RevisaoJson> = runCatching {
        val resposta = cliente.post("$base/v1/revisoes-de-acao") {
            header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
            contentType(ContentType.Application.Json)
            setBody(PedidoDeRevisao(registroId, versaoBase, decisao, motivo))
        }
        if (resposta.status != HttpStatusCode.OK) throw FalhaDeAvisos(resposta.status.value)
        resposta.body<RespostaDeRevisao>().revisao
    }

    @Serializable
    private data class RespostaDeFornecedores(val fornecedores: List<br.com.saniflow.dados.FornecedoresLocal.Fornecedor> = emptyList())

    /** Fornecedores ativos da organização (onda 2, item 7), para guardar no aparelho. */
    suspend fun baixarFornecedores(credencial: Credencial): Result<List<br.com.saniflow.dados.FornecedoresLocal.Fornecedor>> = runCatching {
        val resposta = cliente.get("$base/v1/fornecedores") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
        check(resposta.status == HttpStatusCode.OK) { "O servidor respondeu ${resposta.status.value}" }
        resposta.body<RespostaDeFornecedores>().fornecedores
    }

    // ── Mural de avisos e escala de turnos (itens 11 e 13) ────────────────

    /** Recusa do servidor com a frase pronta para a tela (`erro`); 401 é sessão vencida, 409 é aviso alterado. */
    class FalhaComMensagem(val status: Int, val mensagem: String?) : Exception(mensagem ?: "O servidor respondeu $status")

    @Serializable private data class RespostaDeErro(val erro: String? = null)
    @Serializable private data class RespostaDoMural(val mural: br.com.saniflow.dados.MuralLocal.MuralJson)
    @Serializable private data class PedidoDeLeitura(val id: String, val versao: Long)
    @Serializable private data class RespostaDeLeitura(val leitura: br.com.saniflow.dados.MuralLocal.Leitura)
    @Serializable private data class RespostaDaEscala(val escala: br.com.saniflow.dados.EscalaLocal.EscalaJson)
    @Serializable private data class PedidoDePresenca(val id: String)
    @Serializable private data class RespostaDePresenca(val presenca: br.com.saniflow.dados.EscalaLocal.Presenca)

    private suspend fun falhaDe(resposta: HttpResponse) =
        FalhaComMensagem(resposta.status.value, runCatching { resposta.body<RespostaDeErro>().erro }.getOrNull())

    suspend fun baixarMural(credencial: Credencial): Result<br.com.saniflow.dados.MuralLocal.MuralJson> = runCatching {
        val resposta = cliente.get("$base/v1/mural") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
        if (resposta.status != HttpStatusCode.OK) throw falhaDe(resposta)
        resposta.body<RespostaDoMural>().mural
    }

    /** "Li e entendi" na versão que a pessoa leu; o servidor grava a hora. */
    suspend fun confirmarLeitura(credencial: Credencial, id: String, versao: Long): Result<br.com.saniflow.dados.MuralLocal.Leitura> = runCatching {
        val resposta = cliente.post("$base/v1/mural/lido") {
            header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
            contentType(ContentType.Application.Json)
            setBody(PedidoDeLeitura(id, versao))
        }
        if (resposta.status != HttpStatusCode.OK) throw falhaDe(resposta)
        resposta.body<RespostaDeLeitura>().leitura
    }

    suspend fun baixarEscala(credencial: Credencial): Result<br.com.saniflow.dados.EscalaLocal.EscalaJson> = runCatching {
        val resposta = cliente.get("$base/v1/escala") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
        if (resposta.status != HttpStatusCode.OK) throw falhaDe(resposta)
        resposta.body<RespostaDaEscala>().escala
    }

    /** "Estou no turno": o servidor confere dia e janela e grava a hora dele. Não é registro de ponto. */
    suspend fun confirmarPresenca(credencial: Credencial, id: String): Result<br.com.saniflow.dados.EscalaLocal.Presenca> = runCatching {
        val resposta = cliente.post("$base/v1/escala/presenca") {
            header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
            contentType(ContentType.Application.Json)
            setBody(PedidoDePresenca(id))
        }
        if (resposta.status != HttpStatusCode.OK) throw falhaDe(resposta)
        resposta.body<RespostaDePresenca>().presenca
    }

    /** Bytes do logo da consultoria; nulo quando a conta não tem logo. */
    suspend fun baixarLogo(credencial: Credencial): Result<ByteArray?> = runCatching {
        val resposta = cliente.get("$base/v1/identidade/logo") {
            header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
        }
        when (resposta.status) {
            HttpStatusCode.OK -> resposta.body<ByteArray>()
            HttpStatusCode.NotFound -> null
            else -> error("O servidor respondeu ${resposta.status.value}")
        }
    }

    internal val cliente = HttpClient(OkHttp) {
        expectSuccess = false
        install(ContentNegotiation) {
            json(Json { ignoreUnknownKeys = true; encodeDefaults = true })
        }
        install(HttpTimeout) {
            /*
             * Trinta segundos de leitura.
             *
             * Sinal de cozinha industrial oscila entre uma barra e nenhuma. Um
             * tempo limite curto transforma conexão ruim em falha e faz a fila
             * queimar tentativas à toa.
             */
            requestTimeoutMillis = 30_000
            connectTimeoutMillis = 15_000
            socketTimeoutMillis = 30_000
        }
        defaultRequest {
            contentType(ContentType.Application.Json)
            header("X-Saniflow-Cliente", "android")
        }
    }

    /**
     * Entrada com e-mail e senha.
     *
     * É a única chamada do aplicativo que exige rede: sem credencial não há o
     * que sincronizar depois. O erro devolvido é do vocabulário do núcleo, e não
     * o código HTTP cru, porque é ele que a tela mostra — e a tela precisa dizer
     * "e-mail ou senha não conferem", não "401".
     */
    suspend fun entrar(pedido: PedidoDeEntrada): Result<Entrada> = runCatching {
        val limpo = pedido.normalizado()
        val resposta: HttpResponse = cliente.post("$base/v1/acesso/entrar") {
            setBody(PedidoDeEntradaJson(email = limpo.email, senha = limpo.senha))
        }

        when (resposta.status) {
            HttpStatusCode.OK -> {
                val corpo = resposta.body<RespostaDeEntrada>()
                Entrada(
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
            HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden ->
                throw FalhaDeEntrada(ErroDeEntrada.CREDENCIAL_RECUSADA)
            else ->
                throw FalhaDeEntrada(ErroDeEntrada.SERVIDOR_INDISPONIVEL)
        }
    }

    /** Renova a sessão antes de uma sincronização de fundo. */
    suspend fun renovar(credencial: Credencial): Result<Credencial> = runCatching {
        val tokenRenovacao = credencial.renovacao?.takeIf(String::isNotBlank)
            ?: error("Esta sessão não tem token de renovação.")
        val resposta: HttpResponse = cliente.post("$base/v1/acesso/renovar") {
            setBody(PedidoDeRenovacaoJson(renovacao = tokenRenovacao))
        }
        when (resposta.status) {
            HttpStatusCode.OK -> resposta.body<RespostaDeEntrada>().let { corpo ->
                require(corpo.profissionalId == credencial.profissionalId) {
                    "A renovação devolveu uma identidade diferente."
                }
                Credencial(
                    token = corpo.token,
                    expiraEm = Instant.ofEpochMilli(corpo.expiraEmMillis),
                    profissionalId = corpo.profissionalId,
                    renovacao = corpo.renovacao
                )
            }
            HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden ->
                throw FalhaDeEntrada(ErroDeEntrada.CREDENCIAL_RECUSADA)
            else -> throw FalhaDeEntrada(ErroDeEntrada.SERVIDOR_INDISPONIVEL)
        }
    }

    /** Revoga a sessão remota quando houver conexão; a limpeza local não depende dela. */
    suspend fun sair(credencial: Credencial): Result<Unit> = runCatching {
        val resposta = cliente.post("$base/v1/acesso/sair") {
            credencial.token.takeIf { it.isNotBlank() }?.let {
                header(HttpHeaders.Authorization, "Bearer $it")
            }
            setBody(PedidoDeSaidaJson(renovacao = credencial.renovacao))
        }
        if (!resposta.status.isSuccess() && resposta.status != HttpStatusCode.Unauthorized) {
            error("O servidor respondeu ${resposta.status.value}")
        }
    }

    /**
     * Pede o link de recuperação. A resposta é a mesma com ou sem conta para o
     * e-mail; o link chega em `/redefinir-senha/`, que o App Link abre aqui.
     */
    suspend fun pedirRecuperacao(email: String): Result<Unit> = runCatching {
        val resposta = cliente.post("$base/v1/acesso/recuperar") {
            setBody(PedidoDeRecuperacaoJson(email = email.trim().lowercase()))
        }
        when (resposta.status) {
            HttpStatusCode.Accepted -> Unit
            HttpStatusCode.TooManyRequests -> throw FalhaDeRecuperacao(ErroDeRecuperacao.MUITAS_TENTATIVAS)
            else -> throw FalhaDeRecuperacao(ErroDeRecuperacao.SERVIDOR_INDISPONIVEL)
        }
    }

    /** Troca a senha com o token do link. Todas as sessões da conta caem no servidor. */
    suspend fun redefinirSenha(token: String, senha: String): Result<Unit> = runCatching {
        val resposta = cliente.post("$base/v1/acesso/redefinir") {
            setBody(PedidoDeRedefinicaoJson(tokenHash = token, senha = senha))
        }
        when (resposta.status) {
            HttpStatusCode.OK -> Unit
            HttpStatusCode.BadRequest -> throw FalhaDeRecuperacao(
                // 400 por senha recusada só acontece depois de o link ser consumido.
                if (resposta.body<RespostaDeErroJson>().erro.startsWith("Este link"))
                    ErroDeRecuperacao.LINK_EXPIRADO else ErroDeRecuperacao.SENHA_RECUSADA
            )
            HttpStatusCode.TooManyRequests -> throw FalhaDeRecuperacao(ErroDeRecuperacao.MUITAS_TENTATIVAS)
            else -> throw FalhaDeRecuperacao(ErroDeRecuperacao.SERVIDOR_INDISPONIVEL)
        }
    }

    @Serializable
    data class PedidoDeRecuperacaoJson(val email: String)

    @Serializable
    data class PedidoDeRedefinicaoJson(val tokenHash: String, val senha: String)

    @Serializable
    data class RespostaDeErroJson(val erro: String = "")

    class FalhaDeRecuperacao(val motivo: ErroDeRecuperacao) : Exception(motivo.mensagem)

    /** O que a entrada devolve: credencial para o cofre e perfil para a sessão. */
    data class Entrada(
        val credencial: Credencial,
        val nome: String,
        val registroProfissional: String?,
        val perfilBruto: String
    )

    /** Falha com o vocabulário do núcleo, para a tela não traduzir código HTTP. */
    class FalhaDeEntrada(val motivo: ErroDeEntrada) : Exception(motivo.mensagem)

    /**
     * Sobe um lote e devolve os ids aceitos.
     *
     * Aceite parcial é normal e esperado: o servidor pode recusar um registro por
     * conflito de versão e aceitar os outros trinta. Remover da fila só o que foi
     * aceito é o que evita perder registro de campo por causa de um vizinho
     * problemático.
     */
    suspend fun enviar(lote: List<AlteracaoPendente>, credencial: Credencial): Result<RespostaDeEnvio> = runCatching {
        require(lote.all { it.autoria.profissionalId.valor == credencial.profissionalId }) {
            "A fila contém registros de outra conta."
        }
        val idsEnviados = lote.map { it.id.valor }.toSet()
        val resposta: HttpResponse = cliente.post("$base/v1/sincronizacao/alteracoes") {
            autorizar(credencial)
            setBody(
                lote.map { alteracao ->
                    AlteracaoParaEnvio(
                        id = alteracao.id.valor,
                        entidade = alteracao.entidade.name,
                        registroId = alteracao.registroId.valor,
                        tipo = alteracao.tipo.name,
                        corpo = alteracao.corpo,
                        criadaEmMillis = alteracao.criadaEm.toEpochMilli(),
                        autorId = alteracao.autoria.profissionalId.valor,
                        versaoBase = alteracao.versaoBase
                    )
                }
            )
        }

        when (resposta.status) {
            HttpStatusCode.OK, HttpStatusCode.Accepted -> {
                val corpo = resposta.body<RespostaDeEnvio>()
                val aceitos = corpo.aceitos.filter { it in idsEnviados }.distinct()
                require(corpo.recusados.none { it.id in aceitos }) { "Resposta de sincronização inconsistente." }
                corpo.copy(aceitos = aceitos, recusados = corpo.recusados.filter { it.id in idsEnviados }.distinctBy { it.id })
            }
            HttpStatusCode.Unauthorized ->
                error("Sessão expirada. Entre novamente para retomar a sincronização.")
            else -> error("O servidor respondeu ${resposta.status.value}")
        }
    }

    suspend fun enviarTrilha(
        eventos: List<EventoDeTrilhaEntidade>,
        credencial: Credencial
    ): Result<Unit> = runCatching {
        require(eventos.all { it.autorId == credencial.profissionalId }) {
            "A trilha contém eventos de outra conta."
        }
        val resposta = cliente.post("$base/v1/sincronizacao/trilha") {
            autorizar(credencial)
            setBody(
                eventos.map { evento ->
                    EventoParaEnvio(
                        id = evento.id,
                        unidadeId = evento.unidadeId,
                        entidade = evento.entidade,
                        registroId = evento.registroId,
                        acao = evento.acao,
                        descricao = evento.descricao,
                        autorId = evento.autorId,
                        autorNome = evento.autorNome,
                        latitude = evento.latitude,
                        longitude = evento.longitude,
                        valorAnterior = evento.valorAnterior,
                        valorNovo = evento.valorNovo,
                        corrigeEvento = evento.corrigeEvento,
                        registradoEmMillis = evento.registradoEm.toEpochMilli()
                    )
                }
            )
        }
        if (!resposta.status.isSuccess()) error("O servidor respondeu ${resposta.status.value}")
    }

    /** Baixa a carteira autorizada com o bearer móvel; não usa cookies web. */
    suspend fun baixarPdfDocumento(id: String, revisao: String, credencial: Credencial): ByteArray {
        require(Regex("[0-9a-fA-F-]{36}").matches(id)) { "Identificador de documento inválido." }
        val resposta = cliente.get("$base/v1/documentos/$id/arquivo") { autorizar(credencial) }
        if (resposta.status != HttpStatusCode.OK) error(when (resposta.status) {
            HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden -> "Entre novamente para acessar este documento."
            HttpStatusCode.NotFound -> "O PDF ainda não está disponível para sua conta."
            else -> "Não foi possível baixar o PDF. Confira a conexão e tente novamente."
        })
        require(resposta.headers[HttpHeaders.ContentType]?.startsWith("application/pdf") == true) { "O servidor não devolveu um PDF." }
        require(resposta.headers["X-Saniflow-File-Revision"] == revisao) { "O arquivo mudou. Sincronize o acervo antes de baixar novamente." }
        val bytes = resposta.body<ByteArray>()
        require(bytes.size in 5..10 * 1024 * 1024 && bytes.take(5).toByteArray().toString(Charsets.US_ASCII) == "%PDF-") { "PDF inválido ou maior que 10 MB." }
        return bytes
    }

    suspend fun baixarSnapshot(credencial: Credencial): Result<RespostaDeSnapshot> = runCatching {
        val resposta = cliente.get("$base/v1/sincronizacao/snapshot") { autorizar(credencial) }
        when (resposta.status) {
            HttpStatusCode.OK -> resposta.body<RespostaDeSnapshot>()
            HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden ->
                error("Sessão expirada ou sem acesso a uma organização ativa.")
            else -> error("Não foi possível baixar os dados da conta (${resposta.status.value}).")
        }
    }

    private fun HttpRequestBuilder.autorizar(credencial: Credencial) {
        val token = credencial.token.takeIf { it.isNotBlank() && credencial.valida(Instant.now()) }
            ?: error("Entre com uma conta válida antes de sincronizar.")
        header(HttpHeaders.Authorization, "Bearer $token")
    }

    private fun HttpStatusCode.isSuccess() = value in 200..299
}
