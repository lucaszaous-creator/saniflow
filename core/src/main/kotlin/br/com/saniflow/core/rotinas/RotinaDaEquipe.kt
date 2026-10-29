package br.com.saniflow.core.rotinas

import br.com.saniflow.core.modelo.Turno
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/**
 * Rotinas da equipe com cobrança (G18 de docs/varredura-concorrentes-2026-10-28.md).
 *
 * A gestão programa um modelo de visita publicado como rotina de uma unidade:
 * em quais turnos, a que horas, em quais dias da semana e com quanto de
 * tolerância. Iniciar a rotina é iniciar uma visita com esse modelo na unidade.
 * A rotina que não começou até o fim da tolerância vira pendência — no Início
 * da cozinha e nas pendências da gestão no portal.
 *
 * A nota do dia (painel/NotaDoDia) não muda: rotina esquecida é cobrada como
 * pendência, não como ponto a menos.
 *
 * Tudo aqui é hora local da unidade. Quem chama converte os instantes com o fuso
 * da unidade; assim a regra é a mesma no app (Kotlin) e na API
 * (api/src/rotinas.js), conferidas por core/src/test/resources/rotinas-casos.json.
 */
data class HorarioDaRotina(val turno: Turno, val inicio: LocalTime)

data class RotinaDaEquipe(
    val id: String,
    val unidadeId: String,
    /** O que aparece na pendência: `Rotina de abertura` → `Rotina de abertura não iniciada`. */
    val nome: String,
    /** Todas as versões do modelo programado: uma visita com qualquer uma delas conta. */
    val roteiroIds: Set<String>,
    val horarios: List<HorarioDaRotina>,
    val dias: Set<DayOfWeek>,
    val toleranciaMin: Int,
    val ativa: Boolean = true,
    /** Quando a rotina foi criada, na hora da unidade: ocorrência anterior não é cobrada. */
    val desde: LocalDateTime
)

/** Uma visita iniciada na unidade: só o modelo e a hora importam para a rotina. */
data class InicioDeVisita(val unidadeId: String, val roteiroId: String, val iniciadaEm: LocalDateTime)

enum class SituacaoDaRotina { INICIADA, ATRASADA, PREVISTA }

data class OcorrenciaDaRotina(
    val rotina: RotinaDaEquipe,
    val data: LocalDate,
    val turno: Turno,
    val inicio: LocalDateTime,
    val prazo: LocalDateTime,
    val situacao: SituacaoDaRotina,
    val iniciadaEm: LocalDateTime?,
    val titulo: String,
    val detalhe: String
)

object RegraDaRotina {

    /** A visita pode começar até uma hora antes do horário programado. */
    const val ANTECEDENCIA_MIN = 60L
    const val TOLERANCIA_MINIMA = 5
    const val TOLERANCIA_MAXIMA = 240

    /** Fim do turno, como em [Turno.de]: Manhã até 12 h, Tarde até 18 h, Noite até a meia-noite. */
    fun fimDoTurno(data: LocalDate, turno: Turno): LocalDateTime = when (turno) {
        Turno.MANHA -> data.atTime(12, 0)
        Turno.TARDE -> data.atTime(18, 0)
        Turno.NOITE -> data.plusDays(1).atStartOfDay()
    }

    /** O horário precisa cair dentro do turno escolhido (07:00 é Manhã; 13:00 é Tarde). */
    fun horarioNoTurno(turno: Turno, inicio: LocalTime): Boolean = Turno.de(inicio.hour) == turno

    /**
     * As ocorrências de hoje (todas) e as de ontem que ficaram sem início há
     * menos de 24 horas, em ordem de horário.
     *
     * Cada visita conta para uma ocorrência só: a primeira, pela ordem do horário,
     * cuja janela a contém. A janela vai de uma hora antes do horário até o fim do
     * turno (ou até o fim da tolerância, se ela passar do turno). Visita depois
     * da tolerância, mas dentro da janela, ainda conta como iniciada: a pendência
     * existe para fazer a rotina acontecer, e ela aconteceu.
     */
    fun ocorrencias(rotinas: List<RotinaDaEquipe>, inicios: List<InicioDeVisita>, agora: LocalDateTime): List<OcorrenciaDaRotina> {
        val hoje = agora.toLocalDate()
        data class Candidata(val rotina: RotinaDaEquipe, val data: LocalDate, val horario: HorarioDaRotina, val inicio: LocalDateTime, val prazo: LocalDateTime, val fim: LocalDateTime)

        val candidatas = rotinas.filter { it.ativa }.flatMap { rotina ->
            listOf(hoje.minusDays(1), hoje).filter { it.dayOfWeek in rotina.dias }.flatMap { data ->
                rotina.horarios.map { horario ->
                    val inicio = data.atTime(horario.inicio)
                    val prazo = inicio.plusMinutes(rotina.toleranciaMin.toLong())
                    val fimDoTurno = fimDoTurno(data, horario.turno)
                    Candidata(rotina, data, horario, inicio, prazo, if (prazo.isAfter(fimDoTurno)) prazo else fimDoTurno)
                }
            }
        }.filter { !it.inicio.isBefore(it.rotina.desde) }
            .sortedWith(compareBy<Candidata> { it.inicio }.thenBy { it.rotina.nome.lowercase() }.thenBy { it.rotina.id }.thenBy { it.horario.turno.ordinal })

        val disponiveis = inicios.filter { !it.iniciadaEm.isAfter(agora) }
            .sortedBy { it.iniciadaEm }.toMutableList()

        return candidatas.mapNotNull { c ->
            val unidade = c.rotina.unidadeId.lowercase()
            val modelos = c.rotina.roteiroIds.map { it.lowercase() }.toSet()
            val visita = disponiveis.firstOrNull { v ->
                v.unidadeId.lowercase() == unidade && v.roteiroId.lowercase() in modelos &&
                    !v.iniciadaEm.isBefore(c.inicio.minusMinutes(ANTECEDENCIA_MIN)) && v.iniciadaEm.isBefore(c.fim)
            }
            if (visita != null) disponiveis.remove(visita)
            val situacao = when {
                visita != null -> SituacaoDaRotina.INICIADA
                !c.prazo.isAfter(agora) -> SituacaoDaRotina.ATRASADA
                else -> SituacaoDaRotina.PREVISTA
            }
            val deOntem = c.data.isBefore(hoje)
            if (deOntem && (situacao != SituacaoDaRotina.ATRASADA || !c.inicio.isAfter(agora.minusHours(24)))) return@mapNotNull null
            OcorrenciaDaRotina(
                rotina = c.rotina, data = c.data, turno = c.horario.turno, inicio = c.inicio, prazo = c.prazo,
                situacao = situacao, iniciadaEm = visita?.iniciadaEm,
                titulo = if (situacao == SituacaoDaRotina.ATRASADA) "${c.rotina.nome} não iniciada" else c.rotina.nome,
                detalhe = detalhe(situacao, c.horario, c.rotina.toleranciaMin, visita?.iniciadaEm, deOntem)
            )
        }
    }

    /** Só as que passaram da tolerância sem início: o que vira pendência. */
    fun pendencias(rotinas: List<RotinaDaEquipe>, inicios: List<InicioDeVisita>, agora: LocalDateTime): List<OcorrenciaDaRotina> =
        ocorrencias(rotinas, inicios, agora).filter { it.situacao == SituacaoDaRotina.ATRASADA }

    /** `Manhã · prevista para 07:00 · tolerância de 30 min`; `Ontem · Noite · …`; `Manhã · iniciada às 07:05`. */
    fun detalhe(situacao: SituacaoDaRotina, horario: HorarioDaRotina, toleranciaMin: Int, iniciadaEm: LocalDateTime?, deOntem: Boolean): String {
        val base = (if (deOntem) "Ontem · " else "") + horario.turno.rotulo
        return when (situacao) {
            SituacaoDaRotina.INICIADA -> "$base · iniciada às ${hora(requireNotNull(iniciadaEm).toLocalTime())}"
            SituacaoDaRotina.ATRASADA -> "$base · prevista para ${hora(horario.inicio)} · tolerância de $toleranciaMin min"
            SituacaoDaRotina.PREVISTA -> "$base · prevista para ${hora(horario.inicio)}"
        }
    }

    /** `Seg, Qua e Sex`; `Todos os dias`; `Seg a Sex`. */
    fun rotuloDosDias(dias: Set<DayOfWeek>): String {
        val ordem = DayOfWeek.entries.filter { it in dias }
        val curtos = mapOf(
            DayOfWeek.MONDAY to "Seg", DayOfWeek.TUESDAY to "Ter", DayOfWeek.WEDNESDAY to "Qua", DayOfWeek.THURSDAY to "Qui",
            DayOfWeek.FRIDAY to "Sex", DayOfWeek.SATURDAY to "Sáb", DayOfWeek.SUNDAY to "Dom"
        )
        return when {
            ordem.size == 7 -> "Todos os dias"
            ordem.isEmpty() -> "Nenhum dia"
            ordem == DayOfWeek.entries.take(5) -> "Seg a Sex"
            ordem.size == 1 -> curtos.getValue(ordem.single())
            else -> ordem.dropLast(1).joinToString(", ") { curtos.getValue(it) } + " e " + curtos.getValue(ordem.last())
        }
    }

    private fun hora(hora: LocalTime) = "%02d:%02d".format(hora.hour, hora.minute)
}
