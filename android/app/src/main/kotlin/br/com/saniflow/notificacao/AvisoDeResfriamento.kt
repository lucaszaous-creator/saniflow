package br.com.saniflow.notificacao

import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.temperatura.AnaliseDeResfriamento
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * O que a Live Update do resfriamento diz, separado de como o Android desenha.
 *
 * A notificação é lida de relance, com a mão ocupada, e precisa responder em
 * ordem: em que pé está (estágio), o quê (produto, temperatura), até quando
 * (prazo, contagem) e o que fazer (registrar a medição). Os textos moram aqui,
 * em Kotlin puro, para o teste de JVM conferi-los sem emulador; a Live Activity
 * do iOS diz as mesmas frases (`PainelDeResfriamento` no SaniflowKit).
 *
 * A barra de progresso é a queda de temperatura — do valor inicial até o alvo —
 * e só muda quando alguém mede. O tempo fica na pastilha da barra de status e
 * no texto: são duas perguntas diferentes ("já esfriou?" e "quanto falta?"),
 * e uma barra que tentasse responder às duas não responderia a nenhuma.
 */
data class AvisoDeResfriamento(
    val estagio: Estagio,
    /** `Frango desfiado · 21 °C` */
    val titulo: String,
    /** O prazo, a contagem e o lote, numa frase. */
    val texto: String,
    /** O estágio por extenso, no cabeçalho da notificação. */
    val subtexto: String,
    /** Até 7 caracteres, na pastilha da barra de status: `47 min`, `1 h 12`, `+12 min`. */
    val pastilha: String,
    /** Queda de temperatura já feita, de 0 a 100. */
    val progresso: Int,
    /** O botão da notificação; `null` quando não há mais o que registrar. */
    val acao: String?
) {

    enum class Estagio(val rotulo: String) {
        NO_PRAZO("No prazo"),
        PERTO_DO_LIMITE("Perto do limite"),
        FORA_DO_PRAZO("Fora do prazo"),
        CONCLUIDO_NO_PRAZO("Concluído no prazo"),
        CONCLUIDO_FORA_DO_PRAZO("Concluído fora do prazo");

        val emAndamento: Boolean get() = this == NO_PRAZO || this == PERTO_DO_LIMITE || this == FORA_DO_PRAZO
    }

    companion object {
        /**
         * Meia hora antes do prazo o aviso muda de cor. É o tempo de medir de
         * novo, trocar o recipiente raso ou levar ao ultracongelador; com menos
         * que isso, avisar já não muda o resultado.
         */
        val ANTECEDENCIA_DO_LIMITE: Duration = Duration.ofMinutes(30)

        const val ACAO = "Registrar medição"

        fun de(
            resfriamento: Resfriamento,
            agora: Instant,
            fuso: ZoneId = ZoneId.systemDefault(),
            outrosEmAndamento: Int = 0
        ): AvisoDeResfriamento {
            val estado = AnaliseDeResfriamento.estado(resfriamento, agora)
            val limite = resfriamento.iniciadoEm.plus(Duration.ofHours(resfriamento.limiteEmHoras.toLong()))
            val previsaoAtrasada = AnaliseDeResfriamento.vaiEstourar(resfriamento, agora)

            val estagio = when (estado.situacao) {
                AnaliseDeResfriamento.Situacao.CONCLUIDO_NO_PRAZO -> Estagio.CONCLUIDO_NO_PRAZO
                AnaliseDeResfriamento.Situacao.CONCLUIDO_FORA_DO_PRAZO -> Estagio.CONCLUIDO_FORA_DO_PRAZO
                AnaliseDeResfriamento.Situacao.ESTOURADO -> Estagio.FORA_DO_PRAZO
                AnaliseDeResfriamento.Situacao.EM_ANDAMENTO ->
                    if (previsaoAtrasada || estado.restante <= ANTECEDENCIA_DO_LIMITE) Estagio.PERTO_DO_LIMITE
                    else Estagio.NO_PRAZO
            }

            val alvo = temperatura(estado.temperaturaAlvo)
            val prazo = hora(limite, fuso)
            val frase = when (estagio) {
                Estagio.NO_PRAZO ->
                    "Chegar a $alvo até $prazo · faltam ${duracao(estado.restante)}"
                Estagio.PERTO_DO_LIMITE -> {
                    val previsao = estado.previsaoDeChegada
                    if (previsaoAtrasada && previsao != null) {
                        "No ritmo atual chega a $alvo às ${hora(previsao, fuso)}, depois do prazo de $prazo"
                    } else {
                        "Chegar a $alvo até $prazo · faltam ${duracao(estado.restante)}"
                    }
                }
                Estagio.FORA_DO_PRAZO ->
                    "Prazo de $prazo passou há ${duracao(estado.restante.negated())} · meça e registre"
                Estagio.CONCLUIDO_NO_PRAZO ->
                    "Chegou a ${temperatura(estado.temperaturaAtual)} às ${hora(resfriamento.concluidoEm!!, fuso)}, dentro do prazo de $prazo"
                Estagio.CONCLUIDO_FORA_DO_PRAZO ->
                    "Chegou a ${temperatura(estado.temperaturaAtual)} às ${hora(resfriamento.concluidoEm!!, fuso)}, depois do prazo de $prazo"
            }

            val texto = buildString {
                append(frase)
                resfriamento.codigoDoLote?.takeIf { it.isNotBlank() }?.let { append(" · ").append(it) }
                if (outrosEmAndamento == 1) append(" · +1 resfriamento em andamento")
                if (outrosEmAndamento > 1) append(" · +$outrosEmAndamento resfriamentos em andamento")
            }

            val pastilha = when (estagio) {
                Estagio.NO_PRAZO, Estagio.PERTO_DO_LIMITE -> duracaoCurta(estado.restante)
                Estagio.FORA_DO_PRAZO -> "+" + duracaoCurta(estado.restante.negated())
                Estagio.CONCLUIDO_NO_PRAZO, Estagio.CONCLUIDO_FORA_DO_PRAZO -> temperatura(estado.temperaturaAtual)
            }

            return AvisoDeResfriamento(
                estagio = estagio,
                titulo = "${resfriamento.nomeDoProduto} · ${temperatura(estado.temperaturaAtual)}",
                texto = texto,
                subtexto = if (estagio.emAndamento) "Resfriamento · ${estagio.rotulo.lowercase()}" else estagio.rotulo,
                pastilha = pastilha,
                progresso = (estado.progresso * 100).roundToInt().coerceIn(0, 100),
                acao = if (estagio.emAndamento) ACAO else null
            )
        }

        /** `21 °C`, `7,8 °C`, `−2 °C`: vírgula, sinal de menos tipográfico e o espaço do design system. */
        fun temperatura(valor: Double): String {
            val decimos = (valor * 10).roundToInt()
            val inteiro = abs(decimos) / 10
            val fracao = abs(decimos) % 10
            val numero = if (fracao == 0) "$inteiro" else "$inteiro,$fracao"
            return if (decimos < 0) "−$numero °C" else "$numero °C"
        }

        /** `47 min`, `1 h 12 min`, `2 h`. Arredonda para cima: "faltam 0 min" não ajuda ninguém. */
        fun duracao(intervalo: Duration): String {
            val minutos = minutosArredondados(intervalo)
            if (minutos < 60) return "$minutos min"
            val horas = minutos / 60
            val resto = minutos % 60
            return if (resto == 0L) "$horas h" else "$horas h $resto min"
        }

        /** A mesma duração no espaço da pastilha: `47 min`, `1 h 12`, `2 h`. */
        fun duracaoCurta(intervalo: Duration): String {
            val minutos = minutosArredondados(intervalo)
            if (minutos < 60) return "$minutos min"
            val horas = minutos / 60
            val resto = minutos % 60
            return if (resto == 0L) "$horas h" else "$horas h %02d".format(resto)
        }

        private fun minutosArredondados(intervalo: Duration): Long {
            val segundos = intervalo.seconds.coerceAtLeast(0)
            return ((segundos + 59) / 60).coerceAtLeast(1)
        }

        private fun hora(instante: Instant, fuso: ZoneId): String {
            val local = instante.atZone(fuso)
            return "%02d:%02d".format(local.hour, local.minute)
        }
    }
}
