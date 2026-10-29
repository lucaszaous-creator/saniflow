package br.com.saniflow.dados

import android.content.Context
import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.dados.rede.ApiSaniflow
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

/**
 * Treinamentos (docs/plano-ondas-1-4.md, item 12).
 *
 * O conteúdo dos cursos é o mesmo arquivo do portal,
 * `site/portal/dados/treinamentos.json`, empacotado como asset: as lições e o
 * questionário abrem sem rede. A nota que vale é a do servidor, que tem o
 * gabarito e grava a conclusão para quem está na sessão. Sem rede, a tentativa
 * fica guardada no aparelho e vai na próxima vez que a tela abrir com sinal.
 */
@Serializable
data class CatalogoDeTreinamentos(
    val versao: Int,
    val conferidaEm: String,
    val aviso: String,
    val requisitoLegal: RequisitoLegal,
    val cursos: List<CursoDeTreinamento>
) {
    fun curso(id: String): CursoDeTreinamento? = cursos.firstOrNull { it.id == id }
}

@Serializable data class RequisitoLegal(val texto: String, val normas: List<NormaCitada> = emptyList())
@Serializable data class NormaCitada(val id: String, val referencia: String)
@Serializable data class LicaoDeTreinamento(val id: String, val titulo: String, val conteudo: List<String>)
@Serializable data class PerguntaDeTreinamento(val id: String, val enunciado: String, val alternativas: List<String>, val correta: Int, val explicacao: String)
@Serializable data class Questionario(val perguntas: List<PerguntaDeTreinamento>)

@Serializable
data class CursoDeTreinamento(
    val id: String,
    val versao: Int,
    val titulo: String,
    val resumo: String,
    val duracaoMinutos: Int,
    val notaMinima: Int,
    val validadeMeses: Int,
    val normas: List<NormaCitada> = emptyList(),
    val licoes: List<LicaoDeTreinamento>,
    val questionario: Questionario
)

/** O que `GET /v1/treinamentos` devolve para a própria pessoa. */
@Serializable
data class MeusTreinamentos(
    val hoje: String,
    val situacoes: List<SituacaoDoTreinamento> = emptyList(),
    val conclusoes: List<ConclusaoDeTreinamento> = emptyList()
)

@Serializable
data class SituacaoDoTreinamento(
    val cursoId: String,
    val situacao: String,
    val atribuido: Boolean = false,
    val prazo: String? = null,
    val nota: Int? = null,
    val validoAte: String? = null
)

@Serializable
data class ConclusaoDeTreinamento(
    val id: String,
    val cursoId: String,
    val nota: Int,
    val aprovado: Boolean,
    val concluidoEm: String,
    val validoAte: String? = null
)

@Serializable
data class ResultadoDaTentativa(
    val id: String,
    val cursoId: String,
    val acertos: Int,
    val total: Int,
    val nota: Int,
    val notaMinima: Int,
    val aprovado: Boolean,
    val validoAte: String? = null,
    val erradas: List<String> = emptyList(),
    val jaRegistrada: Boolean = false
)

/** Respostas guardadas no aparelho até haver rede. O id nasceu quando o questionário abriu. */
@Serializable
data class TentativaPendente(val id: String, val cursoId: String, val cursoVersao: Int, val respostas: Map<String, Int>, val respondidaEm: String)

/** Frase e tom de cada situação; a mesma régua de `site/portal/treinamentos.js`. */
data class RotuloDoTreinamento(val texto: String, val apoio: String?, val tom: Tom, val ordem: Int) {
    enum class Tom { OK, ATENCAO, CRITICO, NEUTRO }
}

object Treinamentos {
    const val ARQUIVO = "treinamentos.json"
    const val AVISO_DIAS = 30L
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val br = DateTimeFormatter.ofPattern("dd/MM/yyyy")

    fun ler(contexto: Context): CatalogoDeTreinamentos =
        contexto.assets.open(ARQUIVO).bufferedReader(Charsets.UTF_8).use { decodificar(it.readText()) }

    fun decodificar(texto: String): CatalogoDeTreinamentos = json.decodeFromString(texto)

    fun dataBr(iso: String?): String = iso?.take(10)?.let { runCatching { LocalDate.parse(it).format(br) }.getOrNull() } ?: "—"

    /** Situação vinda do servidor, no dia de hoje. Pendente com prazo passado vira "Prazo vencido". */
    fun rotulo(s: SituacaoDoTreinamento?, hoje: LocalDate): RotuloDoTreinamento {
        if (s == null || s.situacao == "disponivel") return RotuloDoTreinamento("Opcional", null, RotuloDoTreinamento.Tom.NEUTRO, 3)
        val validade = s.validoAte?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
        return when (s.situacao) {
            "em-dia" -> {
                val dias = validade?.let { ChronoUnit.DAYS.between(hoje, it) } ?: Long.MAX_VALUE
                when {
                    dias < 0 -> RotuloDoTreinamento("Vencido", "desde ${dataBr(s.validoAte)}", RotuloDoTreinamento.Tom.CRITICO, 0)
                    dias == 0L -> RotuloDoTreinamento("Vence hoje", null, RotuloDoTreinamento.Tom.ATENCAO, 2)
                    dias <= AVISO_DIAS -> RotuloDoTreinamento("Vence em $dias ${if (dias == 1L) "dia" else "dias"}", "até ${dataBr(s.validoAte)}", RotuloDoTreinamento.Tom.ATENCAO, 2)
                    else -> RotuloDoTreinamento("Em dia", "até ${dataBr(s.validoAte)}", RotuloDoTreinamento.Tom.OK, 4)
                }
            }
            "vencido" -> RotuloDoTreinamento("Vencido", "desde ${dataBr(s.validoAte)}", RotuloDoTreinamento.Tom.CRITICO, 0)
            else -> {
                val prazo = s.prazo?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
                if (prazo != null && prazo.isBefore(hoje)) RotuloDoTreinamento("Prazo vencido", "prazo ${dataBr(s.prazo)}", RotuloDoTreinamento.Tom.CRITICO, 0)
                else RotuloDoTreinamento("Pendente", prazo?.let { "prazo ${dataBr(s.prazo)}" } ?: "sem prazo", RotuloDoTreinamento.Tom.ATENCAO, 1)
            }
        }
    }

    /** Quantos cursos pedem ação (pendente, vencido ou com prazo passado): é o cartão do Início. */
    fun pedemAcao(meus: MeusTreinamentos?, hoje: LocalDate): Int =
        meus?.situacoes?.count { rotulo(it, hoje).ordem <= 1 } ?: 0

    /** Conta provisória, só para mostrar sem rede. A que vale é a do servidor. */
    fun acertosLocais(curso: CursoDeTreinamento, respostas: Map<String, Int>): Int =
        curso.questionario.perguntas.count { respostas[it.id] == it.correta }

    // ── Rede ──────────────────────────────────────────────────────────────

    /** O servidor recusou (4xx ou 5xx); `mensagem` é a frase que ele mandou. */
    class Recusa(val status: Int, val mensagem: String?) : Exception("O servidor respondeu $status")

    @Serializable private data class Resposta(val treinamentos: MeusTreinamentos)
    @Serializable private data class RespostaDoEnvio(val resultado: ResultadoDaTentativa)
    @Serializable private data class Erro(val erro: String? = null)
    @Serializable private data class PedidoDeTentativa(val id: String, val cursoId: String, val cursoVersao: Int, val respostas: Map<String, Int>)

    suspend fun baixar(api: ApiSaniflow, credencial: Credencial): Result<MeusTreinamentos> = runCatching {
        val resposta = api.cliente.get("${api.base}/v1/treinamentos") { header(HttpHeaders.Authorization, "Bearer ${credencial.token}") }
        if (resposta.status != HttpStatusCode.OK) throw Recusa(resposta.status.value, runCatching { resposta.body<Erro>().erro }.getOrNull())
        resposta.body<Resposta>().treinamentos
    }

    /** Envia só as respostas. Falha de rede sai como [IOException]; recusa do servidor, como [Recusa]. */
    suspend fun enviar(api: ApiSaniflow, credencial: Credencial, t: TentativaPendente): Result<ResultadoDaTentativa> = runCatching {
        val resposta = api.cliente.post("${api.base}/v1/treinamentos/tentativas") {
            header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
            contentType(ContentType.Application.Json)
            setBody(PedidoDeTentativa(t.id, t.cursoId, t.cursoVersao, t.respostas))
        }
        if (resposta.status != HttpStatusCode.OK) throw Recusa(resposta.status.value, runCatching { resposta.body<Erro>().erro }.getOrNull())
        resposta.body<RespostaDoEnvio>().resultado
    }

    /** Sem rede (ou servidor fora do ar): vale a pena guardar e tentar depois. */
    fun valeTentarDepois(falha: Throwable): Boolean = falha is IOException || (falha is Recusa && (falha.status >= 500 || falha.status == 401))
}

/**
 * Última situação recebida e as tentativas ainda não enviadas, por conta (o
 * mesmo escopo do banco local). Arquivo próprio: não mexe no banco nem na fila
 * de sincronização.
 */
class TreinamentosLocal(private val contexto: Context, private val escopo: () -> String) {

    @Serializable
    data class Estado(val ultima: MeusTreinamentos? = null, val atualizadaEm: String? = null, val pendentes: List<TentativaPendente> = emptyList())

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private fun arquivo(): File {
        val nome = MessageDigest.getInstance("SHA-256").digest(escopo().toByteArray()).joinToString("") { "%02x".format(it) }.take(32)
        return File(contexto.filesDir, "treinamentos/$nome.json").apply { parentFile?.mkdirs() }
    }

    @Synchronized fun ler(): Estado = runCatching { json.decodeFromString(Estado.serializer(), arquivo().readText()) }.getOrDefault(Estado())

    @Synchronized private fun gravar(estado: Estado): Estado {
        val destino = arquivo(); val temporario = File(destino.parentFile, destino.name + ".tmp")
        temporario.writeText(json.encodeToString(Estado.serializer(), estado))
        if (!temporario.renameTo(destino)) { destino.delete(); temporario.renameTo(destino) }
        return estado
    }

    fun guardarSituacao(meus: MeusTreinamentos): Estado =
        gravar(ler().copy(ultima = meus, atualizadaEm = LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm"))))

    fun guardarPendente(t: TentativaPendente): Estado = ler().let { e -> gravar(e.copy(pendentes = e.pendentes.filterNot { it.id == t.id } + t)) }

    fun tirarPendente(id: String): Estado = ler().let { e -> gravar(e.copy(pendentes = e.pendentes.filterNot { it.id == id })) }
}
