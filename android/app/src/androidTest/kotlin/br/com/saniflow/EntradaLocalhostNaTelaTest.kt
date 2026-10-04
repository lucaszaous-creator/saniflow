package br.com.saniflow

import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.assertIsDisplayed
import androidx.test.core.app.ApplicationProvider
import androidx.test.filters.SdkSuppress
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.flow.first
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test

/** Percorre a entrada real: trocar de tela não pode cancelar a importação inicial. */
@SdkSuppress(maxSdkVersion = 36)
class EntradaLocalhostNaTelaTest {
    @get:Rule val tela = createAndroidComposeRule<MainActivity>()

    @Test fun loginPelaTelaImportaCarteiraSemNovaTentativa() {
        val base = InstrumentationRegistry.getArguments().getString("localApi")
        assumeTrue("Execute com a fixture local ativa.", !base.isNullOrBlank())
        assertEquals(BuildConfig.API_BASE, base)
        val app = ApplicationProvider.getApplicationContext<SaniflowApp>()
        runBlocking {
            app.repositorioDeAcesso.sair()
            app.sessao.concluirPreparo()
        }
        try {
            tela.waitUntil(10_000) { tela.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().size == 2 }
            tela.onAllNodes(hasSetTextAction())[0].performScrollTo().performTextInput("teste@example.invalid")
            tela.onAllNodes(hasSetTextAction())[1].performScrollTo().performTextInput("LocalTeste123!")
            tela.onNodeWithText("Entrar").performScrollTo().performClick()
            tela.waitUntil(15_000) { tela.onAllNodesWithText("Cozinha local de teste").fetchSemanticsNodes().isNotEmpty() }
            tela.onNodeWithText("Cozinha local de teste").assertIsDisplayed().performClick()
            tela.onNodeWithText("Visão geral").assertIsDisplayed()
            runBlocking {
                val estado = app.sessao.estado.first()
                assertTrue(!estado.emDemonstracao && estado.falhaDeSincronizacao == null)
                // entrar() zera esta marca; uma carteira antiga não mascara o cancelamento.
                assertNotNull("O snapshot da entrada precisa concluir antes de usar a unidade.", estado.ultimaSincronizacao)
                assertEquals("00000000-0000-0000-0000-000000000011", estado.unidadeAtual?.valor)
            }
        } finally { runBlocking { app.repositorioDeAcesso.sair() } }
    }
}
