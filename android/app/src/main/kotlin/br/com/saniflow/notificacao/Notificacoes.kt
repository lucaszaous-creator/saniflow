package br.com.saniflow.notificacao

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import br.com.saniflow.MainActivity
import br.com.saniflow.R
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.TrabalhoDeImpressao
import br.com.saniflow.core.temperatura.AnaliseDeResfriamento
import br.com.saniflow.core.validade.DegrauDeAlerta

/**
 * Notificações do aplicativo.
 *
 * Três coisas precisam alcançar a pessoa sem que o aplicativo esteja aberto: o
 * que vence, o que falta medir e o que está em andamento. As duas primeiras são
 * alertas pontuais; a terceira é uma Live Update — a notificação persistente e
 * atualizável que o Android 16 introduziu, e que é o equivalente da Live Activity
 * do iOS.
 */
object Notificacoes {

    const val CANAL_VALIDADES = "validades"
    const val CANAL_TEMPERATURAS = "temperaturas"
    const val CANAL_IMPRESSAO = "impressao"
    const val CANAL_PROCESSOS = "processos"

    const val ID_IMPRESSAO = 4001
    const val ID_RESFRIAMENTO = 4002

    fun criarCanais(contexto: Context) {
        val gerente = contexto.getSystemService(NotificationManager::class.java) ?: return

        gerente.createNotificationChannel(
            NotificationChannel(
                CANAL_VALIDADES,
                contexto.getString(R.string.canal_validades),
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = contexto.getString(R.string.canal_validades_descricao)
                enableVibration(true)
            }
        )
        gerente.createNotificationChannel(
            NotificationChannel(
                CANAL_TEMPERATURAS,
                contexto.getString(R.string.canal_temperaturas),
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply { description = contexto.getString(R.string.canal_temperaturas_descricao) }
        )
        /*
         * Impressão e processos ficam em importância baixa de propósito: são
         * notificações que a pessoa consulta, não que a interrompem. Uma cozinha
         * onde o celular apita a cada etiqueta impressa desliga a notificação
         * inteira no primeiro dia.
         */
        gerente.createNotificationChannel(
            NotificationChannel(
                CANAL_IMPRESSAO,
                contexto.getString(R.string.canal_impressao),
                NotificationManager.IMPORTANCE_LOW
            ).apply { description = contexto.getString(R.string.canal_impressao_descricao) }
        )
        gerente.createNotificationChannel(
            NotificationChannel(
                CANAL_PROCESSOS,
                contexto.getString(R.string.canal_processos),
                NotificationManager.IMPORTANCE_LOW
            ).apply { description = contexto.getString(R.string.canal_processos_descricao) }
        )
    }

    fun podeNotificar(contexto: Context): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(contexto, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            NotificationManagerCompat.from(contexto).areNotificationsEnabled()
        }

    private fun abrir(contexto: Context, rota: String?): PendingIntent {
        val intencao = Intent(contexto, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            rota?.let { putExtra(MainActivity.EXTRA_ROTA, it) }
        }
        return PendingIntent.getActivity(
            contexto,
            rota.hashCode(),
            intencao,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    // ── Alerta de validade ────────────────────────────────────────────────

    /**
     * Alerta escalonado.
     *
     * Um alerta por degrau e por lote. Os alertas do mesmo dia são agrupados para
     * que sete produtos vencendo não virem sete notificações — a equipe precisa
     * abrir uma lista, não fechar sete avisos.
     */
    fun alertaDeValidade(
        contexto: Context,
        titulo: String,
        detalhe: String,
        degrau: DegrauDeAlerta,
        loteId: Id
    ): Notification = NotificationCompat.Builder(contexto, CANAL_VALIDADES)
        .setSmallIcon(R.drawable.ic_saniflow)
        .setContentTitle(titulo)
        .setContentText(detalhe)
        .setStyle(NotificationCompat.BigTextStyle().bigText(detalhe))
        .setPriority(
            if (degrau == DegrauDeAlerta.D0 || degrau == DegrauDeAlerta.D1) {
                NotificationCompat.PRIORITY_HIGH
            } else {
                NotificationCompat.PRIORITY_DEFAULT
            }
        )
        .setCategory(NotificationCompat.CATEGORY_REMINDER)
        .setGroup(GRUPO_VALIDADES)
        .setAutoCancel(true)
        .setContentIntent(abrir(contexto, "validades"))
        .addAction(
            R.drawable.ic_saniflow,
            "Dar baixa",
            ReceptorDeAcaoDeNotificacao.intencaoDeBaixa(contexto, loteId)
        )
        .build()

    fun resumoDeValidades(contexto: Context, quantidade: Int): Notification =
        NotificationCompat.Builder(contexto, CANAL_VALIDADES)
            .setSmallIcon(R.drawable.ic_saniflow)
            .setContentTitle("$quantidade produtos vencem em breve")
            .setContentText("Toque para revisar as validades da unidade")
            .setGroup(GRUPO_VALIDADES)
            .setGroupSummary(true)
            .setAutoCancel(true)
            .setContentIntent(abrir(contexto, "validades"))
            .build()

    fun medicaoPendente(contexto: Context, quantidade: Int, turno: String): Notification =
        NotificationCompat.Builder(contexto, CANAL_TEMPERATURAS)
            .setSmallIcon(R.drawable.ic_saniflow)
            .setContentTitle("Medição pendente · turno da $turno")
            .setContentText("$quantidade equipamento(s) aguardando leitura")
            .setAutoCancel(true)
            .setContentIntent(abrir(contexto, "temperaturas"))
            .build()

    // ── Live Update: impressão em lote ────────────────────────────────────

    /**
     * Acompanhamento ao vivo do lote de etiquetas.
     *
     * No Android 16 usa `ProgressStyle`, que promove a notificação ao formato de
     * atualização ao vivo — ela sobe na gaveta e aparece na tela de bloqueio com
     * a barra segmentada. Nas versões anteriores cai em uma notificação contínua
     * com barra de progresso comum: perde o destaque, mantém a informação.
     */
    fun impressaoEmAndamento(contexto: Context, trabalho: TrabalhoDeImpressao): Notification {
        val titulo = if (trabalho.concluido) "Lote impresso" else "Imprimindo etiquetas"
        val detalhe = "${trabalho.emitidas} de ${trabalho.totalDeEtiquetas} etiquetas · ${trabalho.impressora}"

        val construtor = NotificationCompat.Builder(contexto, CANAL_IMPRESSAO)
            .setSmallIcon(R.drawable.ic_saniflow)
            .setContentTitle(titulo)
            .setContentText(detalhe)
            .setSubText(trabalho.nome)
            .setOngoing(!trabalho.concluido)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setContentIntent(abrir(contexto, "impressao/${trabalho.id.valor}"))

        if (!trabalho.concluido) {
            construtor.addAction(
                R.drawable.ic_saniflow,
                if (trabalho.pausado) "Retomar" else "Pausar",
                ReceptorDeAcaoDeNotificacao.intencaoDePausa(contexto, trabalho.id, !trabalho.pausado)
            )
            construtor.addAction(
                R.drawable.ic_saniflow,
                "Ver lote",
                abrir(contexto, "impressao/${trabalho.id.valor}")
            )
        }

        val notificacao = construtor.build()
        return if (Build.VERSION.SDK_INT >= 36 && !trabalho.concluido) {
            comProgressoAoVivo(contexto, notificacao, trabalho)
        } else {
            construtor
                .setProgress(trabalho.totalDeEtiquetas, trabalho.emitidas, false)
                .build()
        }
    }

    /**
     * Promove a notificação a Live Update no Android 16.
     *
     * `ProgressStyle` é API de plataforma, sem equivalente no AndroidX até aqui,
     * então a notificação é reconstruída com `Notification.Builder`. O
     * `requestPromotedOngoing` é o que pede o destaque na tela de bloqueio; o
     * sistema pode recusar, e nesse caso a notificação continua correta, só menos
     * visível.
     */
    @RequiresApi(36)
    private fun comProgressoAoVivo(
        contexto: Context,
        base: Notification,
        trabalho: TrabalhoDeImpressao
    ): Notification {
        val estilo = Notification.ProgressStyle()
            .setProgress(trabalho.emitidas)
            .setProgressSegments(
                listOf(Notification.ProgressStyle.Segment(trabalho.totalDeEtiquetas))
            )
            .setProgressTrackerIcon(
                android.graphics.drawable.Icon.createWithResource(contexto, R.drawable.ic_saniflow)
            )

        return Notification.Builder(contexto, CANAL_IMPRESSAO)
            .setSmallIcon(R.drawable.ic_saniflow)
            .setContentTitle("Imprimindo etiquetas")
            .setContentText("${trabalho.emitidas} de ${trabalho.totalDeEtiquetas} etiquetas")
            .setSubText(trabalho.nome)
            .setStyle(estilo)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShortCriticalText("${trabalho.percentual}%")
            .setRequestPromotedOngoing(true)
            .setContentIntent(base.contentIntent)
            .apply { base.actions?.forEach { addAction(it) } }
            .build()
    }

    // ── Live Update: resfriamento ─────────────────────────────────────────

    /** Cronômetro de resfriamento visível fora do aplicativo. */
    fun resfriamentoEmAndamento(
        contexto: Context,
        nomeDoProduto: String,
        codigoDoLote: String?,
        estado: AnaliseDeResfriamento.Estado,
        resfriamentoId: Id
    ): Notification {
        val temperatura = "%.0f°C".format(estado.temperaturaAtual)
        val detalhe = buildString {
            append(temperatura)
            append(" · alvo ")
            append("%.0f°C".format(estado.temperaturaAlvo))
            append(" · restam ")
            append(estado.rotuloDoRestante())
        }

        val construtor = NotificationCompat.Builder(contexto, CANAL_PROCESSOS)
            .setSmallIcon(R.drawable.ic_saniflow)
            .setContentTitle(
                when (estado.situacao) {
                    AnaliseDeResfriamento.Situacao.ESTOURADO -> "Resfriamento fora do limite"
                    else -> "Resfriamento em andamento"
                }
            )
            .setContentText(detalhe)
            .setSubText(listOfNotNull(nomeDoProduto, codigoDoLote).joinToString(" · "))
            .setOngoing(true)
            .setOnlyAlertOnce(estado.situacao != AnaliseDeResfriamento.Situacao.ESTOURADO)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setContentIntent(abrir(contexto, "resfriamento/${resfriamentoId.valor}"))
            .addAction(
                R.drawable.ic_saniflow,
                "Registrar medição",
                abrir(contexto, "resfriamento/${resfriamentoId.valor}")
            )

        return if (Build.VERSION.SDK_INT >= 36) {
            resfriamentoAoVivo(contexto, construtor.build(), nomeDoProduto, estado)
        } else {
            construtor
                .setProgress(100, (estado.progresso * 100).toInt(), false)
                .build()
        }
    }

    @RequiresApi(36)
    private fun resfriamentoAoVivo(
        contexto: Context,
        base: Notification,
        nomeDoProduto: String,
        estado: AnaliseDeResfriamento.Estado
    ): Notification {
        val estilo = Notification.ProgressStyle()
            .setProgress((estado.progresso * 100).toInt())
            .setProgressSegments(listOf(Notification.ProgressStyle.Segment(100)))

        return Notification.Builder(contexto, CANAL_PROCESSOS)
            .setSmallIcon(R.drawable.ic_saniflow)
            .setContentTitle("Resfriamento em andamento")
            .setContentText("%.0f°C".format(estado.temperaturaAtual))
            .setSubText(nomeDoProduto)
            .setStyle(estilo)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShortCriticalText(estado.rotuloDoRestante())
            .setRequestPromotedOngoing(true)
            .setContentIntent(base.contentIntent)
            .apply { base.actions?.forEach { addAction(it) } }
            .build()
    }

    private const val GRUPO_VALIDADES = "br.com.saniflow.VALIDADES"
}
