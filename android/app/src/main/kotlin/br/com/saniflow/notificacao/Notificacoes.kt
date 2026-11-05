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
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.IconCompat
import br.com.saniflow.MainActivity
import br.com.bopra.R
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.validade.DegrauDeAlerta
import java.time.Instant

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
    const val CANAL_PROCESSOS = "processos"
    const val CANAL_IMPRESSAO = "impressao"

    const val ID_IMPRESSAO = 4001
    const val ID_RESFRIAMENTO = 4002
    const val ID_RESFRIAMENTO_CONCLUIDO = 4003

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

    /**
     * Publica se — e só se — houver permissão.
     *
     * A checagem fica aqui dentro, junto do `notify`, e não atrás de
     * `podeNotificar`: o lint não atravessa função auxiliar e acusa
     * `MissingPermission` no ponto da chamada. Manter as duas coisas na mesma
     * função é o que faz a análise ver a guarda que já existia.
     */
    fun publicar(contexto: Context, id: Int, notificacao: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(contexto, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        NotificationManagerCompat.from(contexto).notify(id, notificacao)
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
        .setSmallIcon(R.drawable.ic_bopra)
        .setColor(ContextCompat.getColor(contexto, R.color.acento))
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
            R.drawable.ic_bopra,
            "Dar baixa",
            ReceptorDeAcaoDeNotificacao.intencaoDeBaixa(contexto, loteId)
        )
        .build()

    /**
     * Resumo do grupo de validades.
     *
     * O site promete "7 produtos vencem em 48 horas", e não "vencem em breve".
     * A diferença não é de estilo: quem lê "em breve" na tela de bloqueio não
     * sabe se precisa levantar agora ou depois do café. O horizonte vem do
     * degrau mais urgente do grupo, e o nome da unidade vem junto porque a
     * mesma pessoa atende três.
     */
    fun resumoDeValidades(
        contexto: Context,
        quantidade: Int,
        horizonte: String,
        nomeDaUnidade: String
    ): Notification =
        NotificationCompat.Builder(contexto, CANAL_VALIDADES)
            .setSmallIcon(R.drawable.ic_bopra)
            .setColor(ContextCompat.getColor(contexto, R.color.acento))
            .setContentTitle("$quantidade produtos vencem $horizonte")
            .setContentText("$nomeDaUnidade · toque para revisar")
            .setGroup(GRUPO_VALIDADES)
            .setGroupSummary(true)
            .setAutoCancel(true)
            .setContentIntent(abrir(contexto, "validades"))
            .build()

    /**
     * Impressão direta em andamento (serviço em primeiro plano): quantas
     * etiquetas já saíram e em qual impressora. Toque abre o lote.
     */
    fun impressaoEmAndamento(contexto: Context, trabalho: br.com.saniflow.core.modelo.TrabalhoDeImpressao, loteId: String?): Notification =
        NotificationCompat.Builder(contexto, CANAL_IMPRESSAO)
            .setSmallIcon(R.drawable.ic_bopra)
            .setColor(ContextCompat.getColor(contexto, R.color.acento))
            .setContentTitle(if (trabalho.emitidas >= trabalho.totalDeEtiquetas) "Etiquetas impressas" else "Imprimindo etiquetas")
            .setContentText("${trabalho.emitidas} de ${trabalho.totalDeEtiquetas} · ${trabalho.impressora}")
            .setProgress(trabalho.totalDeEtiquetas, trabalho.emitidas, false)
            .setOngoing(trabalho.emitidas < trabalho.totalDeEtiquetas)
            .setOnlyAlertOnce(true)
            .setContentIntent(abrir(contexto, loteId?.let { "rastreio/$it" }))
            .build()

    fun medicaoPendente(contexto: Context, quantidade: Int, turno: String): Notification =
        NotificationCompat.Builder(contexto, CANAL_TEMPERATURAS)
            .setSmallIcon(R.drawable.ic_bopra)
            .setColor(ContextCompat.getColor(contexto, R.color.acento))
            .setContentTitle("Medição pendente · turno da $turno")
            // "equipamento(s)" é a plural preguiçosa que o site não usa.
            .setContentText(
                if (quantidade == 1) {
                    "1 equipamento aguardando leitura"
                } else {
                    "$quantidade equipamentos aguardando leitura"
                }
            )
            .setAutoCancel(true)
            .setContentIntent(abrir(contexto, "temperaturas"))
            .build()

    // ── Live Update: resfriamento ─────────────────────────────────────────

    /**
     * O que o serviço mostra no instante em que começa, antes de ler o banco:
     * o Android exige a notificação de um serviço em primeiro plano em poucos
     * segundos, e a pessoa precisa ver na hora que o acompanhamento começou.
     */
    fun resfriamentoIniciando(contexto: Context): Notification =
        NotificationCompat.Builder(contexto, CANAL_PROCESSOS)
            .setSmallIcon(R.drawable.ic_bopra)
            .setColor(ContextCompat.getColor(contexto, R.color.acento))
            .setContentTitle("Resfriamento em andamento")
            .setContentText("Abrindo o acompanhamento…")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(abrir(contexto, "temperaturas"))
            .build()

    /**
     * Live Update do resfriamento: a notificação promovida do Android 16, com a
     * pastilha na barra de status e a barra de progresso na aba de notificações.
     *
     * O que cada parte diz (os textos vêm de [AvisoDeResfriamento]):
     * - cabeçalho: o estágio ("Resfriamento · no prazo") e a hora em que
     *   começou, pelo `setWhen`;
     * - título: o produto e a última temperatura medida;
     * - texto: até quando, quanto falta e o lote;
     * - barra: a queda de temperatura até o alvo, na cor do estágio, com o
     *   termômetro na ponta;
     * - pastilha: o tempo que falta (ou o atraso), que é o que se decide sem
     *   abrir nada;
     * - botão: "Registrar medição", que abre o resfriamento.
     *
     * Requisitos da promoção, todos atendidos aqui: em andamento (`ongoing`),
     * com título, um dos estilos aceitos (ProgressStyle), sem `RemoteViews`, sem
     * `setColorized` e num canal acima de IMPORTANCE_MIN. A cor do `setColor`
     * só tinge o ícone e o nome do app, não o fundo.
     */
    fun resfriamentoEmAndamento(
        contexto: Context,
        aviso: AvisoDeResfriamento,
        resfriamentoId: Id,
        iniciadoEm: Instant
    ): Notification {
        val abrirResfriamento = abrir(contexto, "resfriamento/${resfriamentoId.valor}")
        val corDoEstagio = ContextCompat.getColor(contexto, corDaBarra(aviso.estagio))

        val construtor = NotificationCompat.Builder(contexto, CANAL_PROCESSOS)
            .setSmallIcon(R.drawable.ic_bopra)
            .setColor(ContextCompat.getColor(contexto, R.color.acento))
            .setContentTitle(aviso.titulo)
            .setContentText(aviso.texto)
            .setSubText(aviso.subtexto)
            .setWhen(iniciadoEm.toEpochMilli())
            .setShowWhen(true)
            .setOngoing(true)
            // A atualização a cada 30 s não pode vibrar nem tocar: o aviso de
            // prazo estourado sai uma vez só, por [resfriamentoForaDoPrazo].
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            // Sem isto o Android 12+ segura a notificação do serviço por até 10 s.
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(abrirResfriamento)

        aviso.acao?.let { construtor.addAction(R.drawable.ic_termometro, it, abrirResfriamento) }

        return construtor
            .setStyle(
                NotificationCompat.ProgressStyle()
                    .setProgress(aviso.progresso)
                    .setProgressSegments(
                        listOf(NotificationCompat.ProgressStyle.Segment(100).setColor(corDoEstagio))
                    )
                    .setProgressTrackerIcon(IconCompat.createWithResource(contexto, R.drawable.ic_termometro))
            )
            .setShortCriticalText(aviso.pastilha)
            .setRequestPromotedOngoing(true)
            .build()
    }

    /**
     * O alerta do prazo estourado: uma vez por resfriamento, no canal de
     * temperaturas, que toca. A Live Update continua no canal silencioso; sem
     * esta separação, ou o prazo estourado passava calado, ou a atualização de
     * meio em meio minuto tocava sem parar.
     */
    fun resfriamentoForaDoPrazo(
        contexto: Context,
        aviso: AvisoDeResfriamento,
        nomeDoProduto: String,
        resfriamentoId: Id
    ): Notification {
        val abrirResfriamento = abrir(contexto, "resfriamento/${resfriamentoId.valor}")
        return NotificationCompat.Builder(contexto, CANAL_TEMPERATURAS)
            .setSmallIcon(R.drawable.ic_bopra)
            .setColor(ContextCompat.getColor(contexto, R.color.acento))
            .setContentTitle("$nomeDoProduto passou do prazo de resfriamento")
            .setContentText(aviso.texto)
            .setStyle(NotificationCompat.BigTextStyle().bigText(aviso.texto))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setContentIntent(abrirResfriamento)
            .addAction(R.drawable.ic_termometro, AvisoDeResfriamento.ACAO, abrirResfriamento)
            .build()
    }

    /**
     * O fim: quem acompanhava precisa ver que terminou, e não só que a
     * notificação sumiu. Fica alguns minutos e sai sozinha, como a Live
     * Activity do iOS depois de encerrada.
     */
    fun resfriamentoConcluido(
        contexto: Context,
        aviso: AvisoDeResfriamento,
        resfriamentoId: Id
    ): Notification =
        NotificationCompat.Builder(contexto, CANAL_PROCESSOS)
            .setSmallIcon(R.drawable.ic_bopra)
            .setColor(ContextCompat.getColor(contexto, R.color.acento))
            .setContentTitle(aviso.titulo)
            .setContentText(aviso.texto)
            .setSubText(aviso.subtexto)
            .setStyle(NotificationCompat.BigTextStyle().bigText(aviso.texto))
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setTimeoutAfter(TEMPO_DO_AVISO_DE_FIM)
            .setContentIntent(abrir(contexto, "resfriamento/${resfriamentoId.valor}"))
            .build()

    /** A barra fala a língua dos selos: acento no prazo, âmbar perto do limite, coral fora. */
    private fun corDaBarra(estagio: AvisoDeResfriamento.Estagio): Int = when (estagio) {
        AvisoDeResfriamento.Estagio.NO_PRAZO -> R.color.acento
        AvisoDeResfriamento.Estagio.PERTO_DO_LIMITE -> R.color.ambar
        AvisoDeResfriamento.Estagio.FORA_DO_PRAZO,
        AvisoDeResfriamento.Estagio.CONCLUIDO_FORA_DO_PRAZO -> R.color.coral
        AvisoDeResfriamento.Estagio.CONCLUIDO_NO_PRAZO -> R.color.ok
    }

    /** Quatro minutos, o mesmo tempo que a Live Activity encerrada fica na tela de bloqueio. */
    private const val TEMPO_DO_AVISO_DE_FIM = 4 * 60 * 1000L

    private const val GRUPO_VALIDADES = "br.com.saniflow.VALIDADES"
}
