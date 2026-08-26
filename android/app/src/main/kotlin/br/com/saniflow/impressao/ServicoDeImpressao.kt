package br.com.saniflow.impressao

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.notificacao.Notificacoes
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * Executa a fila de impressão em primeiro plano.
 *
 * Imprimir quarenta etiquetas leva minutos e a pessoa vai trocar de aplicativo no
 * meio — conferir a ficha técnica, atender o telefone. Sem serviço em primeiro
 * plano o Android suspende o processo e o lote sai pela metade, o que é pior do
 * que não imprimir: parte da produção fica etiquetada e parte não, sem ninguém
 * perceber.
 */
class ServicoDeImpressao : Service() {

    private val escopo = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val trabalhoId = intent?.getStringExtra(EXTRA_TRABALHO)
            ?: return START_NOT_STICKY.also { stopSelf() }

        val aplicacao = application as SaniflowApp

        escopo.launch {
            val repositorio = aplicacao.repositorioDeImpressao
            val estadoInicial = repositorio.estadoAtual(Id(trabalhoId))
                ?: return@launch encerrar()

            emPrimeiroPlano(Notificacoes.impressaoEmAndamento(this@ServicoDeImpressao, estadoInicial))

            val impressora = repositorio.impressoraPadrao() ?: return@launch encerrar()
            val sessao = aplicacao.estadoDaSessao()
            val autoria = Autoria(
                profissionalId = sessao.profissionalId ?: Id("desconhecido"),
                nome = sessao.nome.ifBlank { "Equipe" },
                registroProfissional = sessao.registroProfissional,
                em = Instant.now()
            )

            repositorio.canalPara(this@ServicoDeImpressao, impressora).use { canal ->
                repositorio.executar(
                    trabalhoId = Id(trabalhoId),
                    canal = canal,
                    modelo = repositorio.modeloDe(impressora),
                    etiquetaDe = { loteId ->
                        repositorio.etiquetaDoLote(loteId, sessao.nomeDaUnidadeAtual)
                    },
                    autoria = autoria,
                    aoProgredir = { trabalho ->
                        atualizar(Notificacoes.impressaoEmAndamento(this@ServicoDeImpressao, trabalho))
                    }
                ).onFailure { erro ->
                    aplicacao.registrarFalhaDeImpressao(Id(trabalhoId), erro)
                }
            }

            encerrar()
        }

        return START_NOT_STICKY
    }

    private fun emPrimeiroPlano(notificacao: android.app.Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                this,
                Notificacoes.ID_IMPRESSAO,
                notificacao,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
            )
        } else {
            @Suppress("DEPRECATION")
            startForeground(Notificacoes.ID_IMPRESSAO, notificacao)
        }
    }

    private fun atualizar(notificacao: android.app.Notification) {
        if (Notificacoes.podeNotificar(this)) {
            NotificationManagerCompat.from(this).notify(Notificacoes.ID_IMPRESSAO, notificacao)
        }
    }

    private fun encerrar() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH)
        stopSelf()
    }

    override fun onDestroy() {
        escopo.cancel()
        super.onDestroy()
    }

    companion object {
        private const val EXTRA_TRABALHO = "trabalho"

        fun iniciar(contexto: Context, trabalhoId: Id) {
            val intencao = Intent(contexto, ServicoDeImpressao::class.java)
                .putExtra(EXTRA_TRABALHO, trabalhoId.valor)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                contexto.startForegroundService(intencao)
            } else {
                contexto.startService(intencao)
            }
        }
    }
}
