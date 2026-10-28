package br.com.saniflow

import android.graphics.Bitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Captura da vitrine da landing: o início do aplicativo real, em demonstração.
 *
 * O Robolectric desenha o Compose na JVM, sem emulador, com o tema e as fontes
 * do aplicativo. A landing mostra esta imagem como "captura nativa", então ela
 * precisa sair do código atual, e não de uma montagem.
 *
 * Para atualizar `site/screens/android-home.png`:
 *   ./gradlew :app:testDebugUnitTest --tests '*CapturaDaVitrineTest' \
 *     -Pbopra.capturaDaVitrine=$PWD/../site/screens/android-home.png
 * Sem a propriedade, a imagem vai para `app/build/` e o teste só confere que a tela abre.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
// 428 x 926 dp em xxhdpi (3x): 1284 x 2778 px, o tamanho da captura publicada.
@Config(sdk = [35], qualifiers = "w428dp-h926dp-xxhdpi")
class CapturaDaVitrineTest {

    @get:Rule
    val regra = createAndroidComposeRule<MainActivity>()

    private fun esperarTexto(texto: String) =
        regra.waitUntil(30_000) { regra.onAllNodes(hasText(texto, substring = true)).fetchSemanticsNodes().isNotEmpty() }

    @Test
    fun `inicio em demonstracao`() {
        esperarTexto("Entrar em demonstração")
        regra.onNode(hasText("Entrar em demonstração")).performClick()

        // A demonstração pode pedir a unidade antes do início.
        esperarTexto("Vila Nova")
        if (regra.onAllNodes(hasText("Lotes ativos")).fetchSemanticsNodes().isEmpty()) {
            regra.onAllNodes(hasText("Vila Nova"))[0].performClick()
        }
        esperarTexto("Lotes ativos")
        regra.waitForIdle()

        val imagem = regra.onRoot().captureToImage().asAndroidBitmap()
        assertEquals(1284, imagem.width)

        val destino = System.getProperty("bopra.capturaDaVitrine")?.let(::File)
            ?: File("build/captura-da-vitrine/android-home.png")
        destino.parentFile?.mkdirs()
        destino.outputStream().use { imagem.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
