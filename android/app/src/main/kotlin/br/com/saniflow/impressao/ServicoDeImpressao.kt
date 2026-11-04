package br.com.saniflow.impressao

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.ServiceCompat
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.notificacao.Notificacoes
import br.com.saniflow.telas.autoria
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Executa a fila de impressão em primeiro plano.
 *
 * Imprimir quarenta etiquetas leva minutos e a pessoa vai trocar de aplicativo no
 * meio: conferir a ficha técnica, atender o telefone. Sem serviço em primeiro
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
            val inicial = repositorio.estadoAtual(Id(trabalhoId)) ?: return@launch encerrar()
            val loteId = inicial.itens.firstOrNull()?.loteId?.valor
            emPrimeiroPlano(Notificacoes.impressaoEmAndamento(this@ServicoDeImpressao, inicial, loteId))

            val impressora = repositorio.impressoraPadrao()
            if (impressora == null) {
                ultimoResultadoInterno.value = Resultado(trabalhoId, "Escolha a impressora em Mais › Impressoras.")
                return@launch encerrar()
            }
            val sessao = aplicacao.estadoDaSessao()
            val resultado = repositorio.canalPara(this@ServicoDeImpressao, impressora).use { canal ->
                repositorio.executar(
                    trabalhoId = Id(trabalhoId),
                    canal = canal,
                    impressora = impressora,
                    nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                    autoria = sessao.autoria(),
                    aoProgredir = { trabalho ->
                        Notificacoes.publicar(this@ServicoDeImpressao, Notificacoes.ID_IMPRESSAO,
                            Notificacoes.impressaoEmAndamento(this@ServicoDeImpressao, trabalho, loteId))
                    }
                )
            }
            resultado.onFailure { erro -> Log.w("Impressao", "Falha na fila de impressão $trabalhoId", erro) }
            ultimoResultadoInterno.value = Resultado(trabalhoId, resultado.exceptionOrNull()?.let(::mensagemDeFalha))
            encerrar()
        }
        return START_NOT_STICKY
    }

    private fun emPrimeiroPlano(notificacao: android.app.Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(this, Notificacoes.ID_IMPRESSAO, notificacao, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        } else {
            startForeground(Notificacoes.ID_IMPRESSAO, notificacao)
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

    /** Como terminou a última fila: `erro` nulo é sucesso. A tela do lote mostra isso. */
    data class Resultado(val trabalhoId: String, val erro: String?)

    companion object {
        private const val EXTRA_TRABALHO = "trabalho"
        private val ultimoResultadoInterno = MutableStateFlow<Resultado?>(null)
        val ultimoResultado: StateFlow<Resultado?> = ultimoResultadoInterno.asStateFlow()

        fun iniciar(contexto: Context, trabalhoId: Id) {
            val intencao = Intent(contexto, ServicoDeImpressao::class.java).putExtra(EXTRA_TRABALHO, trabalhoId.valor)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) contexto.startForegroundService(intencao) else contexto.startService(intencao)
        }

        /** Frase para a cozinha, sem pilha de exceção: o que fazer agora. */
        fun mensagemDeFalha(erro: Throwable): String = when {
            erro is SecurityException -> erro.message ?: "Entre com uma conta autorizada para imprimir."
            erro.message?.contains("desligado", ignoreCase = true) == true -> "Ligue o Bluetooth do aparelho e tente de novo."
            erro.message?.contains("Permissão", ignoreCase = true) == true -> "Permita o acesso ao Bluetooth em Mais › Impressoras."
            erro is java.net.SocketTimeoutException || erro is java.net.ConnectException ->
                "A impressora de rede não respondeu. Confira se ela está ligada e no mesmo Wi-Fi."
            erro is java.io.IOException -> "A impressora não respondeu. Confira se está ligada, com papel e perto do aparelho. O que já saiu ficou registrado."
            else -> erro.message ?: "Não foi possível imprimir."
        }
    }
}
