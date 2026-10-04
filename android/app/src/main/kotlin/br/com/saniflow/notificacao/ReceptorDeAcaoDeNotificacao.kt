package br.com.saniflow.notificacao

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import br.com.saniflow.core.modelo.Id

/** Mantém a baixa por notificação; ações legadas de impressão são ignoradas. */
class ReceptorDeAcaoDeNotificacao : BroadcastReceiver() {
    override fun onReceive(contexto: Context, intencao: Intent) = Unit

    companion object {
        const val ACAO_BAIXA = "br.com.saniflow.DAR_BAIXA"
        private const val EXTRA_LOTE = "lote"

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
