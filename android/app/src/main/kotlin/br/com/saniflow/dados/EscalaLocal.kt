package br.com.saniflow.dados

import android.content.Context
import br.com.saniflow.core.escala.PresencaNoTurno
import br.com.saniflow.core.modelo.Turno
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.security.MessageDigest
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Última "Minha escala" baixada, por conta, para a pessoa ver os turnos sem
 * sinal. A confirmação de presença precisa de rede: quem grava a hora é o
 * servidor. Não é registro de ponto (ver core escala/PresencaNoTurno).
 */
class EscalaLocal(private val contexto: Context, private val escopo: () -> String) {

    @Serializable data class TurnoEscalado(
        val id: String,
        val unidadeId: String = "",
        val unidadeNome: String = "",
        val data: String,
        val turno: String,
        val funcao: String = "",
        val versao: Long = 1,
        val presencaEm: String? = null,
        val podeConfirmar: Boolean = false
    ) {
        val turnoDoNucleo: Turno get() = Turno.entries.firstOrNull { it.name == turno } ?: Turno.MANHA
        val dia: LocalDate get() = LocalDate.parse(data)
    }
    /** O corpo de `/v1/escala`. */
    @Serializable data class EscalaJson(val hoje: String = "", val turnos: List<TurnoEscalado> = emptyList())
    @Serializable data class Presenca(val id: String, val presencaEm: String)
    @Serializable data class Copia(val atualizadaEm: String, val turnos: List<TurnoEscalado>)

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private fun arquivo(): File {
        val nome = MessageDigest.getInstance("SHA-256").digest(escopo().toByteArray()).joinToString("") { "%02x".format(it) }.take(32)
        return File(contexto.filesDir, "escala/$nome.json").apply { parentFile?.mkdirs() }
    }

    fun ler(): Copia? = runCatching { json.decodeFromString(Copia.serializer(), arquivo().readText()) }.getOrNull()

    fun guardar(escala: EscalaJson): Copia =
        gravar(Copia(LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm")), escala.turnos))

    fun marcarPresenca(presenca: Presenca): Copia? = ler()?.let { c ->
        gravar(c.copy(turnos = c.turnos.map { if (it.id == presenca.id) it.copy(presencaEm = presenca.presencaEm, podeConfirmar = false) else it }))
    }

    private fun gravar(copia: Copia): Copia {
        val destino = arquivo(); val temporario = File(destino.parentFile, destino.name + ".tmp")
        temporario.writeText(json.encodeToString(Copia.serializer(), copia))
        if (!temporario.renameTo(destino)) { destino.delete(); temporario.renameTo(destino) }
        return copia
    }

    companion object {
        private val HORA = DateTimeFormatter.ofPattern("HH:mm")

        fun hora(iso: String?): String? = iso?.let { runCatching { Instant.parse(it).atZone(ZoneId.systemDefault()).format(HORA) }.getOrNull() }

        /** Situação pelo relógio do aparelho; o servidor confere de novo com a hora dele. */
        fun situacao(t: TurnoEscalado, agora: LocalDateTime = LocalDateTime.now()): PresencaNoTurno.Situacao =
            PresencaNoTurno.situacao(t.turnoDoNucleo, t.dia, t.presencaEm != null, agora)

        /** Turno de hoje esperando "Estou no turno", para o Início da cozinha. */
        fun pendenteHoje(copia: Copia?, agora: LocalDateTime = LocalDateTime.now()): TurnoEscalado? =
            copia?.turnos?.firstOrNull { situacao(it, agora) == PresencaNoTurno.Situacao.PODE_CONFIRMAR }
    }
}
