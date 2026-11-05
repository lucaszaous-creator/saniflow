package br.com.saniflow.notificacao

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.temperatura.AnaliseDeResfriamento
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * Cronômetro de resfriamento com a tela apagada.
 *
 * O resfriamento dura horas e o celular fica no bolso. Um serviço em primeiro
 * plano é a única forma de o Android manter a contagem viva e a notificação
 * atualizada — e a notificação é o produto aqui: a pessoa não vai abrir o
 * aplicativo a cada dez minutos para conferir a curva.
 *
 * O serviço se encerra sozinho quando não há mais processo ativo. Serviço em
 * primeiro plano que fica de pé sem trabalho é a receita para o sistema matar o
 * aplicativo e a pessoa desinstalar.
 */
class ServicoDeResfriamento : Service() {

    private var escopo: CoroutineScope? = null
    private var laco: Job? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (laco == null) {
            // Primeiro a notificação, depois o banco: ler o banco leva tempo, e o
            // Android encerra o app se o serviço não mostrar a notificação logo.
            promover(Notificacoes.resfriamentoIniciando(this))
            iniciarAcompanhamento()
        }
        return START_STICKY
    }

    private fun promover(notificacao: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                this,
                Notificacoes.ID_RESFRIAMENTO,
                notificacao,
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                else ServiceInfo.FOREGROUND_SERVICE_TYPE_NONE
            )
        } else {
            @Suppress("DEPRECATION")
            startForeground(Notificacoes.ID_RESFRIAMENTO, notificacao)
        }
    }

    private fun iniciarAcompanhamento() {
        val aplicacao = application as SaniflowApp
        val novoEscopo = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        escopo = novoEscopo

        laco = novoEscopo.launch {
            aplicacao.sessao.reconciliarEscopoDoBanco()
            // O que estava em andamento na volta anterior, e quem já recebeu o
            // alerta de prazo estourado (uma vez por resfriamento, não a cada 30 s).
            var anteriores: Set<Id> = emptySet()
            val alertados = mutableSetOf<String>()
            while (isActive) {
                val ativos = aplicacao.repositorioDeTemperaturas.todosAtivos()
                val agora = Instant.now()

                // O que saiu da lista foi concluído (ou apagado): o fim aparece
                // por alguns minutos antes de a notificação sumir.
                val emAndamento = ativos.map { it.id }.toSet()
                (anteriores - emAndamento).forEach { avisarConclusao(aplicacao, it, agora) }
                anteriores = emAndamento

                if (ativos.isEmpty()) {
                    encerrar()
                    return@launch
                }

                // O mais urgente é o que aparece na notificação: quem está mais
                // perto de estourar o limite.
                val maisUrgente = ativos.minByOrNull { resfriamento ->
                    AnaliseDeResfriamento.estado(resfriamento, agora).restante
                } ?: ativos.first()

                val aviso = AvisoDeResfriamento.de(
                    resfriamento = maisUrgente,
                    agora = agora,
                    outrosEmAndamento = ativos.size - 1
                )
                promover(
                    Notificacoes.resfriamentoEmAndamento(
                        contexto = this@ServicoDeResfriamento,
                        aviso = aviso,
                        resfriamentoId = maisUrgente.id,
                        iniciadoEm = maisUrgente.iniciadoEm
                    )
                )

                ativos.forEach { resfriamento ->
                    val doItem = if (resfriamento.id == maisUrgente.id) aviso
                    else AvisoDeResfriamento.de(resfriamento, agora)
                    if (doItem.estagio == AvisoDeResfriamento.Estagio.FORA_DO_PRAZO &&
                        alertados.add(resfriamento.id.valor)
                    ) {
                        runCatching {
                            Notificacoes.publicar(
                                this@ServicoDeResfriamento,
                                ID_ALERTA_DE_PRAZO + (resfriamento.id.valor.hashCode() and 0xFFF),
                                Notificacoes.resfriamentoForaDoPrazo(
                                    this@ServicoDeResfriamento, doItem, resfriamento.nomeDoProduto, resfriamento.id
                                )
                            )
                        }
                    }
                }

                delay(INTERVALO_DE_ATUALIZACAO)
            }
        }
    }

    private suspend fun avisarConclusao(aplicacao: SaniflowApp, id: Id, agora: Instant) {
        val concluido = runCatching {
            aplicacao.repositorioDeTemperaturas.resfriamento(id).first()
        }.getOrNull() ?: return
        if (concluido.concluidoEm == null) return
        val aviso = AvisoDeResfriamento.de(concluido, agora)
        runCatching {
            Notificacoes.publicar(
                this,
                Notificacoes.ID_RESFRIAMENTO_CONCLUIDO,
                Notificacoes.resfriamentoConcluido(this, aviso, concluido.id)
            )
        }
    }

    private fun encerrar() {
        NotificationManagerCompat.from(this).cancel(Notificacoes.ID_RESFRIAMENTO)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        laco?.cancel()
        escopo?.cancel()
        escopo = null
        laco = null
        super.onDestroy()
    }

    companion object {
        /**
         * Trinta segundos.
         *
         * A curva não muda em segundos e atualizar de minuto em minuto faria o
         * contador da notificação parecer travado. Meio minuto mantém o número
         * vivo sem custar bateria perceptível.
         */
        private const val INTERVALO_DE_ATUALIZACAO = 30_000L

        /** Faixa dos alertas de prazo estourado, um id por resfriamento. */
        private const val ID_ALERTA_DE_PRAZO = 4100

        fun iniciar(contexto: Context) {
            val intencao = Intent(contexto, ServicoDeResfriamento::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                contexto.startForegroundService(intencao)
            } else {
                contexto.startService(intencao)
            }
        }

        fun parar(contexto: Context) {
            contexto.stopService(Intent(contexto, ServicoDeResfriamento::class.java))
        }

        @Suppress("unused")
        fun rotaDe(id: Id) = "resfriamento/${id.valor}"
    }
}
