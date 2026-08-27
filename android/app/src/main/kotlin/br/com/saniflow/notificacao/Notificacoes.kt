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
            .setSmallIcon(R.drawable.ic_saniflow)
            .setContentTitle("$quantidade produtos vencem $horizonte")
            .setContentText("$nomeDaUnidade · toque para revisar")
            .setGroup(GRUPO_VALIDADES)
            .setGroupSummary(true)
            .setAutoCancel(true)
            .setContentIntent(abrir(contexto, "validades"))
            .build()

    fun medicaoPendente(contexto: Context, quantidade: Int, turno: String): Notification =
        NotificationCompat.Builder(contexto, CANAL_TEMPERATURAS)
            .setSmallIcon(R.drawable.ic_saniflow)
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

    // ── Live Update: impressão em lote ────────────────────────────────────

    /**
     * Acompanhamento ao vivo do lote de etiquetas.
     *
     * `ProgressStyle` é a Live Update do Android 16: a notificação sobe na
     * gaveta, aparece na tela de bloqueio com a barra segmentada e pede a
     * promoção à pastilha da barra de status. Em versão anterior o AndroidX
     * rebaixa sozinho para barra de progresso comum — perde o destaque, mantém
     * a informação.
     *
     * Vale pela versão de compatibilidade, e não pela API de plataforma: o jar
     * da API 36 não expõe `setRequestPromotedOngoing`, e reconstruir a
     * notificação com `Notification.Builder` só para alcançá-lo obrigaria a
     * manter duas montagens da mesma notificação em paralelo.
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

        if (trabalho.concluido) {
            construtor.setProgress(trabalho.totalDeEtiquetas, trabalho.emitidas, false)
        } else {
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
            construtor
                .setStyle(
                    NotificationCompat.ProgressStyle()
                        .setProgress(trabalho.emitidas)
                        .setProgressSegments(
                            listOf(
                                NotificationCompat.ProgressStyle.Segment(trabalho.totalDeEtiquetas)
                            )
                        )
                        .setProgressTrackerIcon(
                            IconCompat.createWithResource(contexto, R.drawable.ic_saniflow)
                        )
                )
                // O texto da pastilha na barra de status. Cabe pouco: percentual.
                .setShortCriticalText("${trabalho.percentual}%")
                .setRequestPromotedOngoing(true)
        }

        return construtor.build()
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

        return construtor
            .setStyle(
                NotificationCompat.ProgressStyle()
                    .setProgress((estado.progresso * 100).toInt())
                    .setProgressSegments(
                        listOf(NotificationCompat.ProgressStyle.Segment(100))
                    )
            )
            // Na pastilha cabe o que a cozinha precisa decidir sem abrir nada:
            // quanto tempo resta antes de estourar a curva.
            .setShortCriticalText(estado.rotuloDoRestante())
            .setRequestPromotedOngoing(true)
            .build()
    }

    private const val GRUPO_VALIDADES = "br.com.saniflow.VALIDADES"
}
