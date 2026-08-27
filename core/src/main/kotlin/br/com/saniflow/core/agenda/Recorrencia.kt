package br.com.saniflow.core.agenda

import br.com.saniflow.core.modelo.Compromisso
import br.com.saniflow.core.modelo.Id
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.TemporalAdjusters

/**
 * Recorrência contratual da visita técnica.
 *
 * O site promete "recorrência contratual" e "visitas recorrentes". Não é
 * conveniência de agenda: o contrato de assessoria diz quantas visitas por mês a
 * unidade recebe, e é isso que a consultoria precisa comprovar no fim do
 * período. Uma visita esquecida é uma cláusula descumprida.
 *
 * As datas são geradas, e não gravadas para sempre. Gerar sob demanda é o que
 * permite alterar a periodicidade do contrato sem sair reescrevendo os
 * compromissos de dois anos à frente.
 */
enum class Periodicidade(val rotulo: String, val vezesPorMes: Int) {
    SEMANAL("Semanal", 4),
    QUINZENAL("Quinzenal", 2),
    MENSAL("Mensal", 1),
    BIMESTRAL("Bimestral", 0),
    SOB_DEMANDA("Sob demanda", 0)
}

/**
 * A regra de repetição de um contrato.
 *
 * `diaDaSemana` para semanal e quinzenal; `diaDoMes` para mensal e bimestral.
 * Guardar os dois e usar um só, conforme a periodicidade, evita um tipo por
 * variante — e a validação abaixo garante que o campo certo está preenchido.
 */
data class Recorrencia(
    val unidadeId: Id,
    val profissionalId: Id,
    val periodicidade: Periodicidade,
    val diaDaSemana: DayOfWeek? = null,
    val diaDoMes: Int? = null,
    val hora: java.time.LocalTime = java.time.LocalTime.of(9, 0),
    val duracaoEmMinutos: Int = 90,
    val inicio: LocalDate,
    val fim: LocalDate? = null
) {
    init {
        when (periodicidade) {
            Periodicidade.SEMANAL, Periodicidade.QUINZENAL ->
                require(diaDaSemana != null) { "Recorrência ${periodicidade.rotulo.lowercase()} precisa do dia da semana" }
            Periodicidade.MENSAL, Periodicidade.BIMESTRAL ->
                require(diaDoMes != null && diaDoMes in 1..31) { "Recorrência ${periodicidade.rotulo.lowercase()} precisa do dia do mês" }
            Periodicidade.SOB_DEMANDA -> Unit
        }
        require(duracaoEmMinutos > 0) { "Visita sem duração" }
    }

    /** `Toda quarta, 09:00` / `Dia 15, 09:00`. */
    fun rotulo(): String {
        val horario = "%02d:%02d".format(hora.hour, hora.minute)
        return when (periodicidade) {
            Periodicidade.SEMANAL -> "Toda ${nomeDoDia(diaDaSemana!!)}, $horario"
            Periodicidade.QUINZENAL -> "${nomeDoDia(diaDaSemana!!).replaceFirstChar { it.uppercase() }} sim, ${nomeDoDia(diaDaSemana)} não, $horario"
            Periodicidade.MENSAL -> "Dia $diaDoMes, $horario"
            Periodicidade.BIMESTRAL -> "Dia $diaDoMes a cada dois meses, $horario"
            Periodicidade.SOB_DEMANDA -> "Sem recorrência"
        }
    }

    private fun nomeDoDia(dia: DayOfWeek): String = when (dia) {
        DayOfWeek.MONDAY -> "segunda"
        DayOfWeek.TUESDAY -> "terça"
        DayOfWeek.WEDNESDAY -> "quarta"
        DayOfWeek.THURSDAY -> "quinta"
        DayOfWeek.FRIDAY -> "sexta"
        DayOfWeek.SATURDAY -> "sábado"
        DayOfWeek.SUNDAY -> "domingo"
    }
}

object GeradorDeAgenda {

    /** Teto de segurança: nenhuma janela de projeção precisa de mais que isto. */
    const val MAXIMO_DE_OCORRENCIAS = 200

    /**
     * Datas previstas dentro de uma janela.
     *
     * Devolve datas, e não compromissos: quem decide o que já existe no banco é
     * o repositório, e gerar objetos aqui obrigaria a inventar identificadores
     * que depois brigariam com os gravados.
     */
    fun ocorrencias(recorrencia: Recorrencia, de: LocalDate, ate: LocalDate): List<LocalDateTime> {
        if (recorrencia.periodicidade == Periodicidade.SOB_DEMANDA) return emptyList()
        if (ate.isBefore(de)) return emptyList()

        val comeco = maxOf(de, recorrencia.inicio)
        val termino = recorrencia.fim?.let { minOf(ate, it) } ?: ate
        if (termino.isBefore(comeco)) return emptyList()

        val datas = mutableListOf<LocalDate>()
        var atual = primeiraA(recorrencia, comeco)

        while (!atual.isAfter(termino) && datas.size < MAXIMO_DE_OCORRENCIAS) {
            if (!atual.isBefore(comeco)) datas += atual
            atual = proxima(recorrencia, atual)
        }

        return datas.map { it.atTime(recorrencia.hora) }
    }

    /**
     * Compromissos que faltam gravar.
     *
     * Compara pela data e hora, não pelo identificador: um compromisso remarcado
     * dentro da janela conta como cumprido pela recorrência daquele dia, e gerar
     * outro por cima criaria visita fantasma na agenda de quem já foi.
     */
    fun faltando(
        recorrencia: Recorrencia,
        jaAgendados: List<Compromisso>,
        de: LocalDate,
        ate: LocalDate
    ): List<LocalDateTime> {
        val ocupadas = jaAgendados
            .filter { it.unidadeId == recorrencia.unidadeId }
            .map { it.quando.toLocalDate() }
            .toSet()
        return ocorrencias(recorrencia, de, ate).filter { it.toLocalDate() !in ocupadas }
    }

    private fun primeiraA(recorrencia: Recorrencia, de: LocalDate): LocalDate =
        when (recorrencia.periodicidade) {
            Periodicidade.SEMANAL, Periodicidade.QUINZENAL -> {
                val alvo = recorrencia.diaDaSemana!!
                val base = recorrencia.inicio.with(TemporalAdjusters.nextOrSame(alvo))
                // Quinzenal conta a partir do início do contrato, não da janela:
                // a semana "sim" precisa ser a mesma independentemente de quando
                // a tela é aberta.
                var candidata = base
                while (candidata.isBefore(de)) candidata = proxima(recorrencia, candidata)
                candidata
            }
            Periodicidade.MENSAL, Periodicidade.BIMESTRAL -> {
                var candidata = noDia(recorrencia, recorrencia.inicio)
                while (candidata.isBefore(de)) candidata = proxima(recorrencia, candidata)
                candidata
            }
            Periodicidade.SOB_DEMANDA -> de
        }

    private fun proxima(recorrencia: Recorrencia, atual: LocalDate): LocalDate =
        when (recorrencia.periodicidade) {
            Periodicidade.SEMANAL -> atual.plusWeeks(1)
            Periodicidade.QUINZENAL -> atual.plusWeeks(2)
            Periodicidade.MENSAL -> noDia(recorrencia, atual.plusMonths(1))
            Periodicidade.BIMESTRAL -> noDia(recorrencia, atual.plusMonths(2))
            Periodicidade.SOB_DEMANDA -> atual.plusDays(1)
        }

    /**
     * Dia do mês, respeitando meses curtos.
     *
     * Contrato marcado para o dia 31 acontece em 28 de fevereiro. Deixar
     * `LocalDate` estourar aqui derrubaria a agenda uma vez por ano, em
     * fevereiro, que é o pior momento para descobrir.
     */
    private fun noDia(recorrencia: Recorrencia, referencia: LocalDate): LocalDate {
        val dia = minOf(recorrencia.diaDoMes ?: referencia.dayOfMonth, referencia.lengthOfMonth())
        return referencia.withDayOfMonth(dia)
    }
}
