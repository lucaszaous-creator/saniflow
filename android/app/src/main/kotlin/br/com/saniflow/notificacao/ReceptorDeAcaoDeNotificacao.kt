package br.com.saniflow.notificacao

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Ações tocadas direto na notificação.
 *
 * Pausar a fila de impressão precisa funcionar sem abrir o aplicativo — a mão
 * que toca a notificação é a mesma que segura a bandeja. Já a baixa de um lote
 * vencido abre a tela: baixa exige motivo, e motivo obrigatório é o que faz o
 * relatório de perdas valer alguma coisa.
 */
class ReceptorDeAcaoDeNotificacao : BroadcastReceiver() {

    override fun onReceive(contexto: Context, intencao: Intent) {
        val aplicacao = contexto.applicationContext as? SaniflowApp ?: return
        val resultado = goAsync()

        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            try {
                when (intencao.action) {
                    ACAO_PAUSAR -> {
                        val trabalhoId = intencao.getStringExtra(EXTRA_TRABALHO) ?: return@launch
                        val pausar = intencao.getBooleanExtra(EXTRA_PAUSAR, true)
                        aplicacao.repositorioDeImpressao.pausar(Id(trabalhoId), pausar)
                    }
                }
            } finally {
                resultado.finish()
            }
        }
    }

    companion object {
        const val ACAO_PAUSAR = "br.com.saniflow.PAUSAR_IMPRESSAO"
        const val ACAO_BAIXA = "br.com.saniflow.DAR_BAIXA"
        private const val EXTRA_TRABALHO = "trabalho"
        private const val EXTRA_PAUSAR = "pausar"
        private const val EXTRA_LOTE = "lote"

        fun intencaoDePausa(contexto: Context, trabalhoId: Id, pausar: Boolean): PendingIntent {
            val intencao = Intent(contexto, ReceptorDeAcaoDeNotificacao::class.java).apply {
                action = ACAO_PAUSAR
                putExtra(EXTRA_TRABALHO, trabalhoId.valor)
                putExtra(EXTRA_PAUSAR, pausar)
            }
            return PendingIntent.getBroadcast(
                contexto,
                trabalhoId.valor.hashCode(),
                intencao,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        /** Baixa abre a tela, porque o motivo é obrigatório e não cabe num botão. */
        fun intencaoDeBaixa(contexto: Context, loteId: Id): PendingIntent {
            val intencao = Intent(contexto, br.com.saniflow.MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(br.com.saniflow.MainActivity.EXTRA_ROTA, "rastreio/${loteId.valor}")
                putExtra(EXTRA_LOTE, loteId.valor)
            }
            return PendingIntent.getActivity(
                contexto,
                loteId.valor.hashCode(),
                intencao,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }
    }
}
