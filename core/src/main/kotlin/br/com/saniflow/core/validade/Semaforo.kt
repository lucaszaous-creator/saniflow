package br.com.saniflow.core.validade

import java.time.Duration
import java.time.LocalDateTime

/**
 * Semáforo de validade — as quatro faixas que o painel e o aplicativo mostram.
 *
 * A ordem da enumeração é a ordem de urgência: `entries.first()` é o mais grave.
 */
enum class SituacaoDeValidade(val rotulo: String, val rotuloCurto: String) {
    VENCIDO("Vencidos", "Vencido"),
    VENCE_EM_48H("Vencem em 48h", "48h"),
    VENCE_EM_7_DIAS("Vencem em 7 dias", "7 dias"),
    NO_PRAZO("Dentro do prazo", "No prazo");

    /*
     * `rotuloCurto` é o que cabe em quatro colunas de aparelho estreito — a régua
     * de faixas da tela de validades. `rotulo` continua no painel e no relatório,
     * onde há largura para a frase inteira.
     *
     * Os dois moram aqui, e não na tela, porque são frase voltada à pessoa: se um
     * dia «48h» virar «2 dias», vira nos dois aplicativos no mesmo commit.
     */

    val critico: Boolean get() = this == VENCIDO || this == VENCE_EM_48H

    companion object {
        fun de(venceEm: LocalDateTime, agora: LocalDateTime): SituacaoDeValidade {
            if (!venceEm.isAfter(agora)) return VENCIDO
            val horas = Duration.between(agora, venceEm).toHours()
            return when {
                horas < 48 -> VENCE_EM_48H
                horas < 24 * 7 -> VENCE_EM_7_DIAS
                else -> NO_PRAZO
            }
        }
    }
}

/** Contagem por faixa, como sai no cartão "Validades · todas as unidades". */
data class ResumoDeValidades(
    val vencidos: Int = 0,
    val vencemEm48h: Int = 0,
    val vencemEm7Dias: Int = 0,
    val noPrazo: Int = 0
) {
    val total: Int get() = vencidos + vencemEm48h + vencemEm7Dias + noPrazo
    val criticos: Int get() = vencidos + vencemEm48h

    operator fun plus(situacao: SituacaoDeValidade): ResumoDeValidades = when (situacao) {
        SituacaoDeValidade.VENCIDO -> copy(vencidos = vencidos + 1)
        SituacaoDeValidade.VENCE_EM_48H -> copy(vencemEm48h = vencemEm48h + 1)
        SituacaoDeValidade.VENCE_EM_7_DIAS -> copy(vencemEm7Dias = vencemEm7Dias + 1)
        SituacaoDeValidade.NO_PRAZO -> copy(noPrazo = noPrazo + 1)
    }

    companion object {
        fun de(vencimentos: Iterable<LocalDateTime>, agora: LocalDateTime): ResumoDeValidades =
            vencimentos.fold(ResumoDeValidades()) { acumulado, vence ->
                acumulado + SituacaoDeValidade.de(vence, agora)
            }
    }
}

/**
 * Alerta escalonado: D-7, D-3, D-1 e no dia do vencimento.
 *
 * Cada degrau é disparado uma única vez por lote. O aparelho guarda quais
 * degraus já foram enviados para não repetir alerta quando o app reabre.
 */
enum class DegrauDeAlerta(val diasAntes: Int, val rotulo: String) {
    D7(7, "Vence em 7 dias"),
    D3(3, "Vence em 3 dias"),
    D1(1, "Vence amanhã"),
    D0(0, "Vence hoje");

    companion object {
        /**
         * Degraus que já deveriam ter sido notificados para um vencimento, dado o
         * instante de agora, descontando os que já foram enviados.
         */
        fun pendentes(
            venceEm: LocalDateTime,
            agora: LocalDateTime,
            jaEnviados: Set<DegrauDeAlerta> = emptySet()
        ): List<DegrauDeAlerta> {
            if (!venceEm.isAfter(agora)) {
                // Já venceu: só faz sentido cobrar a baixa, e uma vez.
                return if (D0 in jaEnviados) emptyList() else listOf(D0)
            }
            val diasRestantes = Duration.between(agora, venceEm).toHours() / 24
            return entries
                .filter { it.diasAntes >= diasRestantes }
                .filter { it !in jaEnviados }
                .sortedBy { it.diasAntes }
        }
    }
}

/** Motivo obrigatório da baixa. Sem motivo não há baixa: é o que sustenta o relatório de perdas. */
enum class MotivoDeBaixa(val rotulo: String, val contaComoPerda: Boolean) {
    CONSUMO("Consumo", false),
    TRANSFERENCIA("Transferência para outra unidade", false),
    DESCARTE_VENCIMENTO("Descarte por vencimento", true),
    DESCARTE_AVARIA("Descarte por avaria", true),
    DESCARTE_TEMPERATURA("Descarte por desvio de temperatura", true),
    DEVOLUCAO("Devolução ao fornecedor", false),

    /**
     * Lote retirado num recolhimento (recall): saiu porque um insumo ou um lote
     * do fornecedor foi recolhido. Conta como perda e só nasce pela tela de
     * recolhimento, que registra o insumo, o fornecedor e quem decidiu.
     */
    RECOLHIMENTO("Recolhimento (recall)", true)
}
