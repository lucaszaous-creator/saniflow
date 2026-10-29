package br.com.saniflow.dados

import android.content.Context
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.rotinas.HorarioDaRotina
import br.com.saniflow.core.rotinas.InicioDeVisita
import br.com.saniflow.core.rotinas.OcorrenciaDaRotina
import br.com.saniflow.core.rotinas.RegraDaRotina
import br.com.saniflow.core.rotinas.RotinaDaEquipe
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Última leitura de `/v1/rotinas` (G18), guardada por conta como a manutenção:
 * as rotinas das unidades em que a pessoa lê visitas e as visitas recentes com
 * os modelos programados. Assim o Início mostra a rotina atrasada sem sinal; a
 * visita aberta no próprio aparelho entra na conta antes de subir. Só leitura:
 * quem programa é a gestão, no portal.
 */
class RotinasLocal(private val contexto: Context, private val escopo: () -> String) {

    @Serializable data class Horario(val turno: String = "MANHA", val inicio: String = "07:00")
    @Serializable data class Rotina(
        val id: String, val unidadeId: String = "", val unidadeNome: String = "", val unidadeFuso: String = "America/Sao_Paulo",
        val roteiroId: String = "", val roteiroNome: String = "", val roteiroIds: List<String> = emptyList(), val nome: String = "",
        val horarios: List<Horario> = emptyList(), val dias: List<Int> = emptyList(), val toleranciaMin: Int = 30, val ativa: Boolean = true,
        val criadaEmMillis: Long = 0, val versao: Long = 1
    )
    @Serializable data class Inicio(val unidadeId: String = "", val roteiroId: String = "", val iniciadaEmMillis: Long = 0)
    /** O corpo de `/v1/rotinas`: o app calcula as pendências no núcleo, também sem sinal. */
    @Serializable data class RotinasJson(val rotinas: List<Rotina> = emptyList(), val inicios: List<Inicio> = emptyList())
    @Serializable data class Copia(val atualizadaEm: String, val dados: RotinasJson)

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private fun arquivo(): File {
        val nome = MessageDigest.getInstance("SHA-256").digest(escopo().toByteArray()).joinToString("") { "%02x".format(it) }.take(32)
        return File(contexto.filesDir, "rotinas/$nome.json").apply { parentFile?.mkdirs() }
    }

    fun ler(): Copia? = runCatching { json.decodeFromString(Copia.serializer(), arquivo().readText()) }.getOrNull()

    fun guardar(dados: RotinasJson): Copia {
        val copia = Copia(LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm")), dados)
        val destino = arquivo(); val temporario = File(destino.parentFile, destino.name + ".tmp")
        temporario.writeText(json.encodeToString(Copia.serializer(), copia))
        if (!temporario.renameTo(destino)) { destino.delete(); temporario.renameTo(destino) }
        return copia
    }

    companion object {
        private fun fuso(nome: String): ZoneId = runCatching { ZoneId.of(nome) }.getOrDefault(ZoneId.of("America/Sao_Paulo"))

        fun rotina(r: Rotina, fuso: ZoneId): RotinaDaEquipe? {
            val horarios = r.horarios.mapNotNull { h ->
                val turno = runCatching { Turno.valueOf(h.turno) }.getOrNull() ?: return@mapNotNull null
                val inicio = runCatching { LocalTime.parse(h.inicio) }.getOrNull() ?: return@mapNotNull null
                HorarioDaRotina(turno, inicio)
            }
            if (horarios.isEmpty()) return null
            return RotinaDaEquipe(
                id = r.id, unidadeId = r.unidadeId, nome = r.nome, roteiroIds = (r.roteiroIds + r.roteiroId).toSet(),
                horarios = horarios, dias = r.dias.filter { it in 1..7 }.map(DayOfWeek::of).toSet(), toleranciaMin = r.toleranciaMin,
                ativa = r.ativa, desde = LocalDateTime.ofInstant(Instant.ofEpochMilli(r.criadaEmMillis), fuso)
            )
        }

        /**
         * As ocorrências de hoje da unidade, com as visitas do servidor e as abertas
         * neste aparelho (`locais`: modelo e início) somadas.
         */
        fun ocorrencias(dados: RotinasJson, unidadeId: String, locais: List<Pair<String, Instant>>, agora: Instant): List<OcorrenciaDaRotina> {
            val daUnidade = dados.rotinas.filter { it.unidadeId.equals(unidadeId, ignoreCase = true) }
            if (daUnidade.isEmpty()) return emptyList()
            val zona = fuso(daUnidade.first().unidadeFuso)
            val inicios = (dados.inicios.filter { it.unidadeId.equals(unidadeId, ignoreCase = true) }.map { it.roteiroId to Instant.ofEpochMilli(it.iniciadaEmMillis) } + locais)
                .distinct().map { (modelo, em) -> InicioDeVisita(unidadeId, modelo, LocalDateTime.ofInstant(em, zona)) }
            return RegraDaRotina.ocorrencias(daUnidade.mapNotNull { rotina(it, zona) }, inicios, LocalDateTime.ofInstant(agora, zona))
        }
    }
}
