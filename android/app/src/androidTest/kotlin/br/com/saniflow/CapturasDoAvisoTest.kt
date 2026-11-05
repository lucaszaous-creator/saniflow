package br.com.saniflow

import android.app.NotificationManager
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.LeituraDeResfriamento
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.validade.DegrauDeAlerta
import br.com.saniflow.notificacao.AvisoDeResfriamento
import br.com.saniflow.notificacao.Notificacoes
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * Capturas da Live Update de verdade, para a seção Avisos do site.
 *
 * Publica as notificações reais do aplicativo (os mesmos construtores de
 * [Notificacoes] que o serviço usa) e fotografa a tela do aparelho com o
 * `screencap` do sistema: a pastilha na barra de status e a aba de notificações
 * aberta, desenhadas pela interface do Android, e não por uma imitação.
 *
 * Só roda no disparo manual com `capturas_android` (job `android-capturas` de
 * `.github/workflows/verificacao.yml`), que passa o argumento `capturas=1` e
 * usa um emulador com Android 16, onde a promoção existe. Na suíte normal
 * (Android 14, fatias do `android-aparelho`) o teste se pula: não há o que
 * fotografar ali, e cada minuto de emulador é cobrado.
 *
 * As imagens ficam em [PASTA], gravadas pelo próprio `screencap` (usuário
 * shell): sobrevivem à desinstalação do app ao fim do `connectedAndroidTest`, e
 * o workflow as baixa com `adb pull`. O que o sistema disse da promoção vai para
 * o logcat com a etiqueta [ETIQUETA], que o workflow guarda junto.
 *
 * A cena é fixa: o relógio da barra fica em 15:43 pelo modo de demonstração da
 * interface do sistema, e os textos são calculados para as 15:43 de hoje no
 * fuso do aparelho — frango desfiado, de 65 °C a 4 °C em duas horas desde as
 * 14:30, o mesmo cenário de `AvisoDeResfriamentoTest` e das capturas do iOS.
 */
@RunWith(AndroidJUnit4::class)
class CapturasDoAvisoTest {

    private val instrumentacao get() = InstrumentationRegistry.getInstrumentation()
    private val contexto get() = instrumentacao.targetContext

    @Test
    fun fotografaALiveUpdateNaBarraENaAba() {
        assumeTrue(
            "Capturas só no disparo manual (argumento capturas=1).",
            InstrumentationRegistry.getArguments().getString("capturas") == "1"
        )
        concederPermissoesDoApp()
        Notificacoes.criarCanais(contexto)
        NotificationManagerCompat.from(contexto).cancelAll()
        shell("rm -rf $PASTA")
        shell("mkdir -p $PASTA")
        entrarNoModoDeDemonstracao()

        val fuso = ZoneId.systemDefault()
        val hoje = LocalDate.now(fuso)
        fun as_(hora: Int, minuto: Int): Instant = hoje.atTime(LocalTime.of(hora, minuto)).atZone(fuso).toInstant()

        // O que já estava na aba às 15:43: um lote vencendo e a medição do turno.
        Notificacoes.publicar(
            contexto, ID_VALIDADE,
            Notificacoes.alertaDeValidade(
                contexto,
                titulo = "Vence amanhã: Feijão cozido",
                detalhe = "L-2510-03 · Câmara 1 · vence amanhã às 11:30",
                degrau = DegrauDeAlerta.D1,
                loteId = Id("lote-capturas")
            )
        )
        Notificacoes.publicar(contexto, ID_MEDICAO, Notificacoes.medicaoPendente(contexto, 2, "tarde"))

        // 1. No prazo: a pastilha na barra de status, com o app fora da tela.
        val noPrazo = resfriamento(as_(14, 30), as_(15, 43) to 21.0)
        val notificacao = publicarResfriamento(noPrazo, as_(15, 43), fuso)
        registrarPromocao(notificacao)
        shell("input keyevent KEYCODE_HOME")
        esperar()
        capturar("android-barra-de-status")

        // 2. A aba aberta, com a Live Update no topo.
        shell("cmd statusbar expand-notifications")
        esperar()
        capturar("android-aba-no-prazo")

        // 3. Ritmo lento: âmbar, com a previsão depois do prazo.
        publicarResfriamento(resfriamento(as_(14, 30), as_(16, 5) to 30.0), as_(16, 5), fuso)
        esperar()
        capturar("android-aba-perto-do-limite")

        // 4. Prazo estourado: coral, com o atraso na pastilha.
        publicarResfriamento(resfriamento(as_(14, 30), as_(16, 5) to 30.0), as_(16, 42), fuso)
        esperar()
        capturar("android-aba-fora-do-prazo")
        shell("cmd statusbar collapse")
        esperar()
        capturar("android-barra-de-status-fora-do-prazo")

        // 5. O fim: a Live Update sai e fica o aviso de concluído.
        val fim = as_(16, 18)
        val concluido = resfriamento(as_(14, 30), as_(15, 43) to 21.0, fim to 3.8, concluidoEm = fim)
        NotificationManagerCompat.from(contexto).cancel(Notificacoes.ID_RESFRIAMENTO)
        Notificacoes.publicar(
            contexto, Notificacoes.ID_RESFRIAMENTO_CONCLUIDO,
            Notificacoes.resfriamentoConcluido(contexto, AvisoDeResfriamento.de(concluido, as_(16, 19), fuso), concluido.id)
        )
        shell("cmd statusbar expand-notifications")
        esperar()
        capturar("android-aba-concluido")
        shell("cmd statusbar collapse")

        // 6. Tema escuro, no prazo.
        NotificationManagerCompat.from(contexto).cancel(Notificacoes.ID_RESFRIAMENTO_CONCLUIDO)
        shell("cmd uimode night yes")
        esperar(2_500)
        publicarResfriamento(noPrazo, as_(15, 43), fuso)
        shell("cmd statusbar expand-notifications")
        esperar()
        capturar("android-aba-no-prazo-escuro")

        if (Build.VERSION.SDK_INT >= 36) {
            assertTrue(
                "A notificação do resfriamento perdeu os requisitos da Live Update.",
                NotificationCompat.hasPromotableCharacteristics(notificacao)
            )
        }
    }

    @After
    fun arrumar() {
        if (InstrumentationRegistry.getArguments().getString("capturas") != "1") return
        runCatching { shell("cmd statusbar collapse") }
        runCatching { shell("cmd uimode night no") }
        runCatching { shell("am broadcast -a com.android.systemui.demo -e command exit") }
        runCatching { NotificationManagerCompat.from(contexto).cancelAll() }
    }

    private fun resfriamento(
        inicio: Instant,
        vararg leituras: Pair<Instant, Double>,
        concluidoEm: Instant? = null
    ) = Resfriamento(
        id = Id("resf-capturas"),
        unidadeId = Id("unidade-capturas"),
        loteId = Id("lote-frango"),
        nomeDoProduto = "Frango desfiado",
        codigoDoLote = "L-2511-04",
        iniciadoEm = inicio,
        temperaturaInicial = 65.0,
        temperaturaAlvo = 4.0,
        limiteEmHoras = 2,
        leituras = leituras.map { LeituraDeResfriamento(it.first, it.second) },
        concluidoEm = concluidoEm,
        autoria = Autoria(Id("prof-capturas"), "Carla", null, inicio)
    )

    private fun publicarResfriamento(resfriamento: Resfriamento, agora: Instant, fuso: ZoneId): android.app.Notification {
        val notificacao = Notificacoes.resfriamentoEmAndamento(
            contexto,
            AvisoDeResfriamento.de(resfriamento, agora, fuso),
            resfriamento.id,
            resfriamento.iniciadoEm
        )
        Notificacoes.publicar(contexto, Notificacoes.ID_RESFRIAMENTO, notificacao)
        return notificacao
    }

    /** O que o sistema diz da promoção, para quem for ler a captura sem a pastilha. */
    private fun registrarPromocao(notificacao: android.app.Notification) {
        val gerente = contexto.getSystemService(NotificationManager::class.java)
        val podePromover = if (Build.VERSION.SDK_INT >= 36) gerente.canPostPromotedNotifications() else false
        Log.i(ETIQUETA, "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}), ${Build.MODEL}")
        Log.i(ETIQUETA, "canPostPromotedNotifications=$podePromover")
        Log.i(ETIQUETA, "hasPromotableCharacteristics=${NotificationCompat.hasPromotableCharacteristics(notificacao)}")
        Log.i(ETIQUETA, "shortCriticalText=${NotificationCompat.getShortCriticalText(notificacao)}")
    }

    /**
     * Barra limpa: bateria cheia, Wi-Fi e sinal no máximo, relógio em 15:43 e
     * sem os ícones de depuração do emulador. É o modo de demonstração da
     * interface do sistema, feito para captura de tela.
     */
    private fun entrarNoModoDeDemonstracao() {
        shell("settings put global sysui_demo_allowed 1")
        demo("enter")
        demo("clock -e hhmm 1543")
        demo("battery -e level 100 -e plugged false")
        demo("network -e wifi show -e level 4")
        demo("network -e mobile show -e datatype none -e level 4")
        demo("status -e alarm hide -e volume hide -e bluetooth hide -e location hide -e sync hide")
    }

    private fun demo(argumentos: String) {
        shell("am broadcast -a com.android.systemui.demo -e command $argumentos")
    }

    private fun capturar(nome: String) {
        shell("screencap -p $PASTA/$nome.png")
        Log.i(ETIQUETA, "captura $nome.png")
    }

    private fun esperar(milissegundos: Long = 1_500) = SystemClock.sleep(milissegundos)

    /**
     * Comando do shell do aparelho, esperado até o fim.
     *
     * O `executeShellCommand` não passa por um interpretador: nada de `&&`,
     * curinga ou redirecionamento. Ler a saída até o fim é o que garante que o
     * comando terminou antes do próximo passo.
     */
    private fun shell(comando: String): String {
        val descritor = instrumentacao.uiAutomation.executeShellCommand(comando)
        return ParcelFileDescriptor.AutoCloseInputStream(descritor).use { it.readBytes().toString(Charsets.UTF_8) }
    }

    private companion object {
        const val PASTA = "/data/local/tmp/bopra-capturas"
        const val ETIQUETA = "BopraCapturas"
        const val ID_VALIDADE = 7001
        const val ID_MEDICAO = 7002
    }
}
