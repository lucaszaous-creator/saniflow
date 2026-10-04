package br.com.saniflow

import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasAnySibling
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.assertIsDisplayed
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import androidx.test.espresso.Espresso
import br.com.saniflow.dados.Semente
import java.time.LocalDateTime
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
    private val rolagemVertical = hasScrollAction() and SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange)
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
            val antes = runBlocking {
                app.repositorioDeCadastro.resumoDaUnidade(Semente.UNIDADE, "Vila Nova", LocalDateTime.now()).lotesAtivos
            }
            tela.waitUntil(15_000) {
                tela.onAllNodesWithContentDescription("Lotes ativos: $antes").fetchSemanticsNodes().isNotEmpty()
            }
            tela.onNode(rolagemVertical).performScrollToNode(hasContentDescription("Lotes ativos: $antes"))
            tela.onNodeWithContentDescription("Lotes ativos: $antes").assertIsDisplayed()
            tela.onNodeWithContentDescription("Produção").performClick()
            tela.waitUntil(15_000) {
                tela.onAllNodes(hasText("Avançar") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
            }
            tela.onNodeWithText("Avançar").performClick()
            tela.onNodeWithText("Conservação e validade").assertIsDisplayed()
            tela.waitUntil(15_000) {
                tela.onAllNodes(hasText("Avançar") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
            }
            tela.onNodeWithText("Avançar").performClick()
            tela.onNodeWithText("Quantidade e revisão").assertIsDisplayed()
            tela.onNode(hasSetTextAction()).performTextClearance()
            tela.onNode(hasSetTextAction()).performTextInput("2,5")
            tela.onNodeWithText("kg").performClick()
            Espresso.closeSoftKeyboard()
            Espresso.pressBack()
            tela.onNodeWithText("Conservação e validade").assertIsDisplayed()
            tela.onNodeWithText("Avançar").performClick()
            tela.onNode(hasSetTextAction()).assertTextContains("2,5")
            tela.onNodeWithText("Registrar lote").assertIsDisplayed().performClick()
            tela.waitUntil(15_000) {
                tela.onAllNodesWithText("Produção registrada").fetchSemanticsNodes().isNotEmpty()
            }
            tela.onNodeWithText("Produção registrada").assertIsDisplayed()
            tela.onNodeWithText("Consultar lote").assertIsDisplayed().performClick()
            tela.onNodeWithText("Rastreio do lote").assertIsDisplayed()
            tela.onNodeWithText("2,5 kg").assertIsDisplayed()
            tela.onNodeWithContentDescription("Voltar").performClick()
            tela.onNodeWithContentDescription("Início").performClick()
            tela.waitUntil(15_000) {
                tela.onAllNodesWithContentDescription("Lotes ativos: ${antes + 1}").fetchSemanticsNodes().isNotEmpty()
            }
            tela.onNode(rolagemVertical).performScrollToNode(hasContentDescription("Lotes ativos: ${antes + 1}"))
            tela.onNodeWithContentDescription("Lotes ativos: ${antes + 1}").assertIsDisplayed()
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
                "Temperaturas" to "Equipamentos",
                "Visitas" to "Iniciar visita técnica",
                "Produção" to "O que foi produzido?"
            ).forEach { (aba, conteudo) ->
                tela.onNodeWithContentDescription(aba).performClick()
                if (aba != "Validades" && aba != "Produção") {
                    tela.onNode(rolagemVertical).performScrollToNode(hasText(conteudo))
                    tela.onNodeWithText(conteudo).performScrollTo()
                }
                tela.onNodeWithText(conteudo).assertIsDisplayed()
                tela.onNodeWithContentDescription("Início").performClick()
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
                if (modulo in listOf("Relatório de perdas", "Ações corretivas", "Equipe e carteira")) {
                    tela.onNode(rolagemVertical).performScrollToNode(hasText("Todos os módulos") or hasText("Mostrar menos"))
                    if (tela.onAllNodesWithText("Todos os módulos").fetchSemanticsNodes().isNotEmpty()) {
                        tela.onNodeWithText("Todos os módulos").performClick()
                    }
                }
                tela.onNode(rolagemVertical).performScrollToNode(hasText(modulo))
                tela.onNodeWithText(modulo).performScrollTo().performClick()
                if (titulo == "Equipe e carteira") {
                    tela.onNode(hasText(titulo) and hasAnySibling(hasText("Perfis, permissões por unidade e portal do cliente"))).assertIsDisplayed()
                } else {
                    tela.onNodeWithText(titulo).assertIsDisplayed()
                }
                tela.onNodeWithContentDescription("Voltar").performClick()
                tela.onNode(rolagemVertical).performScrollToNode(hasText("Visão geral"))
                tela.onNodeWithText("Visão geral").assertIsDisplayed()
            }
            tela.onNodeWithContentDescription("Minha conta").performClick()
            tela.onNodeWithText("Minha conta").assertIsDisplayed()
            tela.onNodeWithContentDescription("Voltar").performClick()
        } finally { runBlocking { app.sessao.sair() } }
    }
}
