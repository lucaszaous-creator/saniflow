package br.com.saniflow.core.painel

import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.modelo.formatarTemperatura
import br.com.saniflow.core.temperatura.AnaliseDeResfriamento
import java.time.Duration
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * O Início da equipe da cozinha: o turno, e não números.
 *
 * As tarefas estavam espalhadas entre Temperaturas, Validades e Produção, e quem
 * está na bancada não navega entre três telas para descobrir o que falta. Aqui
 * elas viram uma lista só, em ordem de urgência.
 */
enum class TipoDeTarefa { MEDIR, RESFRIAMENTO }

/**
 * A ordem da enumeração é a ordem da lista: medição fora da faixa e resfriamento
 * estourado primeiro, processo em curso com cronômetro, o que falta fazer, e o
 * que já foi feito por último.
 */
enum class UrgenciaDaTarefa { FORA_DA_FAIXA, EM_CURSO, PENDENTE, FEITA }

data class TarefaDoTurno(
    val tipo: TipoDeTarefa,
    /** Equipamento para medir, ou o resfriamento a acompanhar. */
    val referencia: Id,
    val titulo: String,
    val detalhe: String,
    val urgencia: UrgenciaDaTarefa,
    /** O que vai na direita quando não há botão: `3,2°C`, `01:12`. */
    val lateral: String? = null,
    /** Para ordenar resfriamentos entre si: o que estoura primeiro sobe. */
    val restante: Duration? = null
) {
    val feita: Boolean get() = urgencia == UrgenciaDaTarefa.FEITA
}

data class ResumoDoTurno(val turno: Turno, val feitas: Int, val total: Int, val proxima: TarefaDoTurno?) {
    /** `Turno da manhã · até 12:00`. As horas são as de [Turno.de], que é quem decide o turno. */
    fun titulo(): String = "Turno da ${turno.rotulo.lowercase()} · " + when (turno) {
        Turno.MANHA -> "até 12:00"
        Turno.TARDE -> "12:00 às 18:00"
        Turno.NOITE -> "a partir das 18:00"
    }

    /** `4 de 7 tarefas feitas`. */
    fun progresso(): String = if (total == 1) "$feitas de 1 tarefa feita" else "$feitas de $total tarefas feitas"

    /** `Próxima: medir câmara 2`; `Tudo feito neste turno` quando não sobra nada. */
    fun rotuloDaProxima(): String = proxima?.let {
        "Próxima: " + when (it.tipo) {
            TipoDeTarefa.MEDIR -> "medir ${it.titulo.lowercase()}"
            TipoDeTarefa.RESFRIAMENTO -> "acompanhar ${it.titulo.lowercase()}"
        }
    } ?: if (total == 0) "Nenhuma tarefa programada neste turno" else "Tudo feito neste turno"

    val fracao: Float get() = if (total == 0) 0f else feitas.toFloat() / total
}

/** Lote que vence hoje, com o que a linha mostra. */
data class LoteDeHoje(val lote: Lote, val detalhe: String, val lateral: String, val vencido: Boolean)

object TurnoDaCozinha {

    /**
     * As tarefas do turno, em ordem de urgência.
     *
     * Medição é por equipamento e por turno, como em
     * [br.com.saniflow.core.temperatura.RotinaDeMedicao]: só entra o equipamento
     * que exige leitura neste turno. Leitura fora da faixa sem ação corretiva
     * continua aberta — medir de novo, ou registrar a ação, é a próxima coisa a
     * fazer. Com a ação registrada, a leitura conta como feita.
     */
    fun tarefas(
        equipamentos: List<Equipamento>,
        medicoesDeHoje: List<MedicaoDeTemperatura>,
        resfriamentosAtivos: List<Resfriamento>,
        turno: Turno,
        agora: Instant,
        fuso: ZoneId = ZoneId.systemDefault()
    ): List<TarefaDoTurno> {
        val doTurno = medicoesDeHoje.filter { it.turno == turno }
        val medicoes = equipamentos
            .filter { it.ativo && turno in it.turnosObrigatorios }
            .map { equipamento ->
                val ultima = doTurno.filter { it.equipamentoId == equipamento.id }.maxByOrNull { it.autoria.em }
                val faixa = equipamento.faixa.rotulo()
                when {
                    ultima == null -> TarefaDoTurno(
                        TipoDeTarefa.MEDIR, equipamento.id, equipamento.nome,
                        "faixa $faixa · ainda não medido", UrgenciaDaTarefa.PENDENTE
                    )
                    ultima.pendente -> TarefaDoTurno(
                        TipoDeTarefa.MEDIR, equipamento.id, equipamento.nome,
                        "${formatarTemperatura(ultima.leitura, 1)} às ${hora(ultima.autoria.em, fuso)} · faixa $faixa",
                        UrgenciaDaTarefa.FORA_DA_FAIXA
                    )
                    else -> TarefaDoTurno(
                        TipoDeTarefa.MEDIR, equipamento.id, equipamento.nome,
                        "${hora(ultima.autoria.em, fuso)} · medida por ${primeiroNome(ultima.autoria.nome)}",
                        UrgenciaDaTarefa.FEITA,
                        lateral = formatarTemperatura(ultima.leitura, 1)
                    )
                }
            }

        val resfriamentos = resfriamentosAtivos.filter { it.concluidoEm == null }.map { resfriamento ->
            val estado = AnaliseDeResfriamento.estado(resfriamento, agora)
            val estourado = estado.situacao == AnaliseDeResfriamento.Situacao.ESTOURADO
            TarefaDoTurno(
                TipoDeTarefa.RESFRIAMENTO, resfriamento.id,
                "Resfriamento · ${resfriamento.nomeDoProduto.lowercase()}",
                "${formatarTemperatura(resfriamento.temperaturaInicial)} → ${formatarTemperatura(resfriamento.temperaturaAlvo)} · " +
                    if (estourado) estado.situacao.rotulo.lowercase() else "agora ${formatarTemperatura(estado.temperaturaAtual, 1)}",
                if (estourado) UrgenciaDaTarefa.FORA_DA_FAIXA else UrgenciaDaTarefa.EM_CURSO,
                lateral = estado.rotuloDoRestante(),
                restante = estado.restante
            )
        }

        return (medicoes + resfriamentos).sortedWith(
            compareBy<TarefaDoTurno> { it.urgencia.ordinal }
                .thenBy { it.restante ?: Duration.ZERO }
                .thenBy { it.titulo.lowercase() }
        )
    }

    fun resumo(tarefas: List<TarefaDoTurno>, turno: Turno): ResumoDoTurno = ResumoDoTurno(
        turno = turno,
        feitas = tarefas.count { it.feita },
        total = tarefas.size,
        proxima = tarefas.firstOrNull { !it.feita }
    )

    /**
     * Os lotes que vencem hoje, com hora e local.
     *
     * A coluna da direita diz quanto falta em horas — é a medida que a cozinha
     * usa durante o turno. Lote que já venceu hoje mostra «vencido».
     */
    fun vencemHoje(lotes: List<Lote>, agora: LocalDateTime): List<LoteDeHoje> =
        PrecisaDeAtencao.lotesQueVencemHoje(lotes, agora).map { lote ->
            val vence = lote.validade.venceEm
            val vencido = !vence.isAfter(agora)
            val horas = Duration.between(agora, vence).toHours()
            LoteDeHoje(
                lote = lote,
                detalhe = listOfNotNull("vence às %02d:%02d".format(vence.hour, vence.minute), lote.nomeDoLocal?.lowercase())
                    .joinToString(" · "),
                lateral = when {
                    vencido -> "vencido"
                    horas < 1 -> "${Duration.between(agora, vence).toMinutes()} min"
                    else -> "$horas h"
                },
                vencido = vencido
            )
        }

    private fun hora(instante: Instant, fuso: ZoneId): String {
        val local = instante.atZone(fuso)
        return "%02d:%02d".format(local.hour, local.minute)
    }
}
