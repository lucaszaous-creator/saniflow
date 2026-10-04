package br.com.saniflow

import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.assertIsDisplayed
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import br.com.saniflow.dados.Semente
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Percorre a aba e salva pelo botão real do Compose, sem impressora. */
@RunWith(AndroidJUnit4::class)
@SdkSuppress(maxSdkVersion = 36) // Espresso atual usa método removido no Android 17 preview.
class ProducaoNaTelaTest {
    @get:Rule val tela = createAndroidComposeRule<MainActivity>()

    @Test fun registraProducaoPelaInterfaceNativa() {
        val app = ApplicationProvider.getApplicationContext<SaniflowApp>()
        runBlocking {
            withTimeout(15_000) { while (app.banco.cadastroDao().profissionaisAgora().isEmpty()) delay(50) }
            app.repositorioDeAcesso.entrarEmDemonstracao()
            app.sessao.concluirPreparo()
            app.sessao.escolherUnidade(Semente.UNIDADE, "Vila Nova")
        }
        try {
            tela.waitForIdle()
            tela.onNodeWithText("Produção").performClick()
            tela.waitUntil(15_000) {
                tela.onAllNodesWithText("Selecionado").fetchSemanticsNodes().isNotEmpty()
            }
            tela.onNode(hasScrollAction()).performScrollToNode(hasText("Registrar lote"))
            tela.onNodeWithText("Registrar lote").performScrollTo().performClick()
            tela.waitUntil(15_000) {
                tela.onAllNodesWithText("Lote registrado com sucesso.").fetchSemanticsNodes().isNotEmpty()
            }
            tela.onNodeWithText("Lote registrado com sucesso.").performScrollTo().assertIsDisplayed()
            tela.onNodeWithText("Consultar lote").performScrollTo().performClick()
            tela.onNodeWithText("Rastreio do lote").assertIsDisplayed()
        } finally { runBlocking { app.sessao.sair() } }
    }

    /** Garante que a nova hierarquia mantém todas as áreas acessíveis pelo app real. */
    @Test fun navegaPelasAreasEVoltaParaInicio() {
        val app = ApplicationProvider.getApplicationContext<SaniflowApp>()
        runBlocking {
            withTimeout(15_000) { while (app.banco.cadastroDao().profissionaisAgora().isEmpty()) delay(50) }
            app.repositorioDeAcesso.entrarEmDemonstracao()
            app.sessao.concluirPreparo()
            app.sessao.escolherUnidade(Semente.UNIDADE, "Vila Nova")
        }
        try {
            tela.waitUntil(15_000) { tela.onAllNodesWithText("Visão geral").fetchSemanticsNodes().isNotEmpty() }
            listOf(
                "Validades" to "Priorize os lotes e evite perdas",
                "Temperaturas" to "EQUIPAMENTOS",
                "Visitas" to "Iniciar visita técnica",
                "Produção" to "Um lote com histórico completo"
            ).forEach { (aba, conteudo) ->
                tela.onNodeWithText(aba).performClick()
                if (aba != "Validades") {
                    tela.onNode(hasScrollAction()).performScrollToNode(hasText(conteudo))
                    tela.onNodeWithText(conteudo).performScrollTo()
                }
                tela.onNodeWithText(conteudo).assertIsDisplayed()
                tela.onNodeWithText("Início").performClick()
            }
            listOf(
                "Agenda e roteiro" to "Agenda",
                "Fichas técnicas" to "Fichas técnicas",
                "Produtos" to "Produtos",
                "Documentos" to "Documentos",
                "Relatório de perdas" to "Relatório de perdas",
                "Ações corretivas" to "Ações corretivas",
                "Equipe e carteira" to "Equipe e carteira"
            ).forEach { (modulo, titulo) ->
                tela.onNode(hasScrollAction()).performScrollToNode(hasText(modulo))
                tela.onNodeWithText(modulo).performScrollTo().performClick()
                tela.onNodeWithText(titulo).assertIsDisplayed()
                tela.onNodeWithContentDescription("Voltar").performClick()
                tela.onNodeWithText("Visão geral").assertIsDisplayed()
            }
            tela.onNodeWithContentDescription("Minha conta").performClick()
            tela.onNodeWithText("Minha conta").assertIsDisplayed()
            tela.onNodeWithContentDescription("Voltar").performClick()
        } finally { runBlocking { app.sessao.sair() } }
    }
}
