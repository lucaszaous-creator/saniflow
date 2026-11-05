package br.com.saniflow.notificacao

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.temperatura.RotinaDeMedicao
import br.com.saniflow.core.validade.DegrauDeAlerta
import kotlinx.coroutines.flow.first
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * Alerta escalonado de validade e cobrança da medição do turno.
 *
 * Roda a cada hora e só notifica o que ainda não foi notificado. É o trabalho
 * que faz a promessa "nada vence sem que alguém seja avisado" ser verdade mesmo
 * com o aplicativo fechado — e é executado localmente, sem depender de push, para
 * continuar funcionando na unidade sem sinal.
 */
class TrabalhoDeAlertas(
    contexto: Context,
    parametros: WorkerParameters
) : CoroutineWorker(contexto, parametros) {

    override suspend fun doWork(): Result {
        val aplicacao = applicationContext as SaniflowApp
        aplicacao.sessao.reconciliarEscopoDoBanco()
        if (!Notificacoes.podeNotificar(applicationContext)) return Result.success()

        val agora = LocalDateTime.now()

        // ── Validades ─────────────────────────────────────────────────────
        val alertas = aplicacao.repositorioDeLotes.alertasPendentes(agora)
        if (alertas.isNotEmpty()) {
            alertas.forEach { alerta ->
                val titulo = when (alerta.degrau) {
                    DegrauDeAlerta.D0 -> "Vence hoje: ${alerta.lote.nomeDoProduto}"
                    DegrauDeAlerta.D1 -> "Vence amanhã: ${alerta.lote.nomeDoProduto}"
                    else -> "${alerta.degrau.rotulo}: ${alerta.lote.nomeDoProduto}"
                }
                val detalhe = buildString {
                    append(alerta.lote.codigo)
                    alerta.lote.nomeDoLocal?.let { append(" · ").append(it) }
                    append(" · ")
                    append(PrazoDeValidade.rotulo(alerta.lote.validade.venceEm, agora))
                }

                notificar(
                    id = alerta.lote.id.valor.hashCode(),
                    notificacao = Notificacoes.alertaDeValidade(
                        applicationContext, titulo, detalhe, alerta.degrau, alerta.lote.id
                    )
                )
                aplicacao.repositorioDeLotes.marcarAlertaEnviado(alerta.lote.id, setOf(alerta.degrau))
            }

            /*
             * Resumo do grupo.
             *
             * Sete produtos vencendo não podem virar sete avisos independentes: a
             * equipe fecha os sete sem ler. O resumo agrupa e abre a lista.
             */
            if (alertas.size > 1) {
                // O horizonte é o do degrau mais urgente do grupo: sete produtos
                // em degraus diferentes viram "vencem em 48 horas" se algum
                // vencer amanhã, e não a média de nada.
                val maisUrgente = alertas.minBy { it.degrau.diasAntes }.degrau
                notificar(
                    id = RESUMO_DE_VALIDADES,
                    notificacao = Notificacoes.resumoDeValidades(
                        contexto = applicationContext,
                        quantidade = alertas.size,
                        horizonte = horizonteDe(maisUrgente),
                        nomeDaUnidade = aplicacao.estadoDaSessao().nomeDaUnidadeAtual
                            .ifBlank { "Sua unidade" }
                    )
                )
            }
        }

        // ── Medição do turno ──────────────────────────────────────────────
        val sessao = aplicacao.estadoDaSessao()
        val unidade = sessao.unidadeAtual
        if (unidade != null && agora.hour in HORARIOS_DE_COBRANCA) {
            val turno = Turno.de(agora.hour)
            val equipamentos = aplicacao.repositorioDeTemperaturas.equipamentos(unidade).first()
            val medicoes = aplicacao.repositorioDeTemperaturas
                .medicoesDeHoje(unidade, LocalDate.now())
                .first()

            val pendentes = RotinaDeMedicao.pendencias(equipamentos, medicoes, turno)
            if (pendentes.isNotEmpty()) {
                notificar(
                    id = MEDICAO_PENDENTE + turno.ordinal,
                    notificacao = Notificacoes.medicaoPendente(
                        applicationContext, pendentes.size, turno.rotulo.lowercase()
                    )
                )
            }
        }

        return Result.success()
    }

    /**
     * `em 48 horas`, `hoje`, `em 7 dias` — o texto que vai depois de "vencem".
     *
     * D1 vira "em 48 horas" e não "amanhã" porque é assim que o site promete, e
     * porque quem lê às 7h da manhã tem duas jornadas para agir, não uma.
     */
    private fun horizonteDe(degrau: DegrauDeAlerta): String = when (degrau) {
        DegrauDeAlerta.D0 -> "hoje"
        DegrauDeAlerta.D1 -> "em 48 horas"
        DegrauDeAlerta.D3 -> "em 3 dias"
        DegrauDeAlerta.D7 -> "em 7 dias"
    }

    /*
     * Uma notificação recusada não derruba as outras.
     *
     * O trabalho publica o resumo de validades, os vencimentos críticos e a
     * cobrança de medição na mesma execução. Se o sistema recusar uma — canal
     * silenciado, cota do aparelho estourada —, as demais precisam sair mesmo
     * assim: a que falhou é a menos importante do lote com a mesma probabilidade
     * da mais importante.
     */
    private fun notificar(id: Int, notificacao: android.app.Notification) {
        runCatching { Notificacoes.publicar(applicationContext, id, notificacao) }
    }

    companion object {
        private const val NOME = "alertas-de-validade"
        private const val RESUMO_DE_VALIDADES = 9001
        private const val MEDICAO_PENDENTE = 9100

        /** Cobrança de medição no começo de cada turno, não a cada hora. */
        private val HORARIOS_DE_COBRANCA = setOf(7, 13, 19)

        fun agendar(contexto: Context) {
            WorkManager.getInstance(contexto).enqueueUniquePeriodicWork(
                NOME,
                ExistingPeriodicWorkPolicy.UPDATE,
                PeriodicWorkRequestBuilder<TrabalhoDeAlertas>(Duration.ofHours(1))
                    .setConstraints(Constraints.NONE)
                    .build()
            )
        }
    }
}
