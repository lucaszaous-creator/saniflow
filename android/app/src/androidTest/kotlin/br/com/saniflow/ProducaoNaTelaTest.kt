package br.com.saniflow

import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.printToLog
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
import java.time.LocalDate
import java.time.LocalDateTime
import org.junit.Assert.assertEquals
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
    // Antes da regra da tela: a Activity abre já com as permissões concedidas.
    @get:Rule(order = 0) val permissoes = org.junit.rules.TestRule { base, _ ->
        object : org.junit.runners.model.Statement() {
            override fun evaluate() { concederPermissoesDoApp(); base.evaluate() }
        }
    }
    @get:Rule(order = 1) val tela = createAndroidComposeRule<MainActivity>()

    /** A demonstração entra como responsável técnica: Produção mora na aba Mais. */
    private fun entrar(): SaniflowApp {
        val app = ApplicationProvider.getApplicationContext<SaniflowApp>()
        runBlocking {
            withTimeout(15_000) { while (app.banco.cadastroDao().profissionaisAgora().isEmpty()) delay(50) }
            app.repositorioDeAcesso.entrarEmDemonstracao()
            app.sessao.concluirPreparo()
            app.sessao.escolherUnidade(Semente.UNIDADE, "Vila Nova")
        }
        tela.waitUntil(15_000) { tela.onAllNodesWithContentDescription("Minha conta").fetchSemanticsNodes().isNotEmpty() }
        return app
    }

    private fun abrirNoMais(modulo: String) {
        tela.onNodeWithContentDescription("Mais").performClick()
        tela.waitUntil(15_000) { tela.onAllNodesWithText("Todos os módulos da operação").fetchSemanticsNodes().isNotEmpty() }
        tela.onNode(rolagemVertical).performScrollToNode(hasText(modulo))
        tela.onNodeWithText(modulo).performScrollTo().performClick()
    }

    @Test fun registraProducaoPelaInterfaceNativa() {
        val app = entrar()
        try {
            val antes = runBlocking {
                app.repositorioDeCadastro.resumoDaUnidade(Semente.UNIDADE, "Vila Nova", LocalDateTime.now()).lotesAtivos
            }
            abrirNoMais("Produção e lotes")
            // Produção abre o Etiquetar; o registro de um lote com quantidade em kg segue no passo a passo.
            // O título aparece antes do catálogo: espera a grade dos produtos, que é o que rola.
            tela.waitUntil(15_000) { tela.onAllNodes(rolagemVertical).fetchSemanticsNodes().isNotEmpty() }
            tela.onNode(rolagemVertical).performScrollToNode(hasText("Registrar lote passo a passo"))
            tela.onNodeWithText("Registrar lote passo a passo").performClick()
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
            // Do passo a passo volta ao Etiquetar; Produção não é aba da responsável técnica, então ele também tem voltar, e volta ao Mais.
            tela.onNodeWithContentDescription("Voltar").performClick()
            tela.onNodeWithText("Escolha o que foi produzido").assertIsDisplayed()
            tela.onNodeWithContentDescription("Voltar").performClick()
            tela.onNodeWithContentDescription("Início").performClick()
            tela.waitUntil(15_000) { tela.onAllNodesWithContentDescription("Minha conta").fetchSemanticsNodes().isNotEmpty() }
            val depois = runBlocking {
                app.repositorioDeCadastro.resumoDaUnidade(Semente.UNIDADE, "Vila Nova", LocalDateTime.now()).lotesAtivos
            }
            assertEquals(antes + 1, depois)
        } finally { runBlocking { app.sessao.sair() } }
    }

    /** As abas por perfil e a tela Mais mantêm todas as áreas acessíveis pelo app real. */
    @Test fun navegaPelasAreasEVoltaParaInicio() {
        val app = entrar()
        try {
            // Os blocos do Início entram com uma animação curta (EntradaSuave): espera "Hoje" na tela.
            try {
                tela.waitUntil(15_000) { runCatching { tela.onNodeWithText("Hoje").assertIsDisplayed() }.isSuccess }
            } catch (falha: Throwable) {
                // Diagnóstico para o relatório: a árvore inteira da tela no momento da falha.
                tela.onAllNodes(isRoot(), useUnmergedTree = true).printToLog("BopraInicio")
                throw falha
            }
            val mes = listOf("Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto",
                "Setembro", "Outubro", "Novembro", "Dezembro")[LocalDate.now().monthValue - 1]
            listOf(
                "Agenda" to "$mes ${LocalDate.now().year}",
                "Visitas" to "Iniciar visita técnica",
                "Ações" to "Ações corretivas",
                "Mais" to "Todos os módulos da operação"
            ).forEach { (aba, conteudo) ->
                tela.onNodeWithContentDescription(aba).performClick()
                tela.waitUntil(15_000) { tela.onAllNodesWithText(conteudo).fetchSemanticsNodes().isNotEmpty() }
                if (aba == "Visitas") {
                    tela.onNode(rolagemVertical).performScrollToNode(hasText(conteudo))
                    tela.onNodeWithText(conteudo).performScrollTo()
                }
                tela.onNodeWithText(conteudo).assertIsDisplayed()
                tela.onNodeWithContentDescription("Início").performClick()
            }
            // Módulo → texto da tela aberta. «Plano de ação» é aba da responsável técnica e troca sem voltar.
            listOf(
                Triple("Produção e lotes", "Registrar produção", false),
                Triple("Validades", "Priorize os lotes e evite perdas", false),
                Triple("Temperaturas", "Temperaturas", false),
                Triple("Plano de ação", "Ações corretivas", true),
                Triple("Documentos", "POP, laudos e alvará, com controle de vencimento", false),
                Triple("Relatório de perdas", "Relatório de perdas", false),
                Triple("Equipe e carteira", "Perfis, permissões por unidade e portal do cliente", false),
                Triple("Modelos de visita", "Roteiros da organização, com versões", false),
                Triple("Fichas técnicas", "Rendimento, porcionamento e custo por porção", false),
                Triple("Produtos", "Catálogo e regras da produção", false),
                Triple("Equipamentos", "Equipamentos", false),
                Triple("Minha conta", "Acesso e dados neste aparelho", false)
            ).forEach { (modulo, texto, aba) ->
                abrirNoMais(modulo)
                tela.waitUntil(15_000) { tela.onAllNodesWithText(texto).fetchSemanticsNodes().isNotEmpty() }
                tela.onNodeWithText(texto).assertIsDisplayed()
                if (!aba) tela.onNodeWithContentDescription("Voltar").performClick()
            }
            tela.onNodeWithContentDescription("Início").performClick()
            tela.onNodeWithContentDescription("Minha conta").performClick()
            tela.onNodeWithText("Acesso e dados neste aparelho").assertIsDisplayed()
            tela.onNodeWithContentDescription("Voltar").performClick()
        } finally { runBlocking { app.sessao.sair() } }
    }
}
