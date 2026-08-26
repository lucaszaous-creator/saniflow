package br.com.saniflow.notificacao

import android.content.Context
import androidx.core.app.NotificationManagerCompat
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
        if (!Notificacoes.podeNotificar(applicationContext)) return Result.success()

        val gerente = NotificationManagerCompat.from(applicationContext)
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
                    append(alerta.lote.rotuloDePrazo(agora))
                }

                gerente.notificar(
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
                gerente.notificar(
                    id = RESUMO_DE_VALIDADES,
                    notificacao = Notificacoes.resumoDeValidades(applicationContext, alertas.size)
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
                gerente.notificar(
                    id = MEDICAO_PENDENTE + turno.ordinal,
                    notificacao = Notificacoes.medicaoPendente(
                        applicationContext, pendentes.size, turno.rotulo.lowercase()
                    )
                )
            }
        }

        return Result.success()
    }

    private fun NotificationManagerCompat.notificar(id: Int, notificacao: android.app.Notification) {
        runCatching { notify(id, notificacao) }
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
