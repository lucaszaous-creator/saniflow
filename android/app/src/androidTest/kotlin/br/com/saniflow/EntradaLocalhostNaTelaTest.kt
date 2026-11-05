package br.com.saniflow

import br.com.bopra.BuildConfig
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onNodeWithContentDescription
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
    // Antes da regra da tela: a Activity abre já com as permissões concedidas.
    @get:Rule(order = 0) val permissoes = org.junit.rules.TestRule { base, _ ->
        object : org.junit.runners.model.Statement() {
            override fun evaluate() { concederPermissoesDoApp(); base.evaluate() }
        }
    }
    @get:Rule(order = 1) val tela = createAndroidComposeRule<MainActivity>()
    // Por dentro da tela: registra a causa antes de o fechamento da Activity encobri-la.
    @get:Rule(order = 2) val primeiraFalha = PrimeiraFalha()

    @Test fun loginPelaTelaImportaCarteiraSemNovaTentativa() {
        val base = InstrumentationRegistry.getArguments().getString("localApi")
        assumeTrue("Execute com a fixture local ativa.", !base.isNullOrBlank())
        assertEquals(BuildConfig.API_BASE, base)
        val app = ApplicationProvider.getApplicationContext<SaniflowApp>()
        runBlocking {
            app.repositorioDeAcesso.sair()
            app.sessao.concluirPreparo()
        }
        // A apresentação abre sozinha na primeira entrada de cada pessoa, um
        // pouco depois do Início. Sem zerar a marca, ela aparecia ou não conforme
        // a ordem dos testes, e o toque em "Conhecer o app" caía no fundo do
        // diálogo aberto, que fechava (05/11/2026).
        app.getSharedPreferences("apresentacao", android.content.Context.MODE_PRIVATE).edit().clear().commit()
        try {
            tela.waitUntil(10_000) { tela.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().size == 2 }
            tela.onAllNodes(hasSetTextAction())[0].performScrollTo().performTextInput("teste@example.invalid")
            tela.onAllNodes(hasSetTextAction())[1].performScrollTo().performTextInput("LocalTeste123!")
            tela.onNodeWithText("Entrar").performScrollTo().performClick()
            tela.waitUntil(15_000) { tela.onAllNodesWithText("Cozinha local de teste").fetchSemanticsNodes().isNotEmpty() }
            tela.naTela { tela.onNodeWithText("Cozinha local de teste") }.performClick()
            // A apresentação da primeira entrada abre sozinha: espera e dispensa.
            tela.naTela(15_000) { tela.onNodeWithText("Agora não") }.performClick()
            tela.waitUntil(10_000) { tela.onAllNodesWithText("Agora não").fetchSemanticsNodes().isEmpty() }
            // Depois da escolha da unidade o Início ainda assenta; espera o botão estar na tela.
            tela.waitUntil(15_000) {
                runCatching { tela.onNodeWithContentDescription("Minha conta").assertIsDisplayed() }.isSuccess
            }
            // A ajuda continua acessível após dispensar a apresentação inicial.
            // A apresentação, cada página dela e cada aba entram com animação:
            // espera o conteúdo estar na tela antes de conferir (05/11/2026, o
            // "1 de 3" ainda entrava quando a asserção rodou).
            tela.onNodeWithContentDescription("Conhecer o app").performClick()
            naTela("1 de 3"); naTela("Sua cozinha, no ritmo certo.")
            tela.onNodeWithText("Continuar").performClick()
            naTela("2 de 3"); naTela("O trabalho continua sem sinal.")
            tela.onNodeWithText("Continuar").performClick()
            naTela("3 de 3"); naTela("Saiba por onde começar.")
            tela.onNodeWithText("Começar a usar").performClick()
            // «Mais» existe na barra de todos os perfis operacionais.
            tela.onNodeWithContentDescription("Mais").performClick()
            naTela("Todos os módulos da operação")
            tela.onNodeWithContentDescription("Início").performClick()
            tela.waitUntil(10_000) {
                runCatching { tela.onNodeWithContentDescription("Minha conta").assertIsDisplayed() }.isSuccess
            }
            tela.onNodeWithText("Agora não").assertDoesNotExist()
            runBlocking {
                val estado = app.sessao.estado.first()
                assertTrue(!estado.emDemonstracao && estado.falhaDeSincronizacao == null)
                // entrar() zera esta marca; uma carteira antiga não mascara o cancelamento.
                assertNotNull("O snapshot da entrada precisa concluir antes de usar a unidade.", estado.ultimaSincronizacao)
                assertEquals("00000000-0000-0000-0000-000000000011", estado.unidadeAtual?.valor)
            }
        } finally { runBlocking { app.repositorioDeAcesso.sair() } }
    }

    /** Espera o texto aparecer na tela (não só existir na árvore), até 10 s. */
    private fun naTela(texto: String) {
        tela.waitUntil(10_000) { runCatching { tela.onNodeWithText(texto).assertIsDisplayed() }.isSuccess }
    }
}
