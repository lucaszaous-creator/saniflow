package br.com.saniflow

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import br.com.saniflow.dados.Semente
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Reimpressão em lote em Validades: marcar lotes deixa a lista à vista, com a
 * barra fina "Reimprimir N", e os detalhes abrem na folha com o PDF como saída
 * para quem não tem a térmica.
 */
@RunWith(AndroidJUnit4::class)
@SdkSuppress(maxSdkVersion = 36) // Espresso atual usa método removido no Android 17 preview.
class ReimpressaoNaTelaTest {
    private val rolagemVertical = hasScrollAction() and SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange)
    // Antes da regra da tela: a Activity abre já com as permissões concedidas.
    @get:Rule(order = 0) val permissoes = org.junit.rules.TestRule { base, _ ->
        object : org.junit.runners.model.Statement() {
            override fun evaluate() { concederPermissoesDoApp(); base.evaluate() }
        }
    }
    @get:Rule(order = 1) val tela = createAndroidComposeRule<MainActivity>()
    // Por dentro da tela: registra a causa antes de o fechamento da Activity encobri-la.
    @get:Rule(order = 2) val primeiraFalha = PrimeiraFalha()

    @Test fun selecionarDeixaAListaAVistaEAFolhaTrazMotivoEPdf() {
        val app = ApplicationProvider.getApplicationContext<SaniflowApp>()
        val (primeiro, segundo) = runBlocking {
            withTimeout(15_000) { while (app.banco.cadastroDao().profissionaisAgora().isEmpty()) delay(50) }
            app.repositorioDeAcesso.entrarEmDemonstracao()
            app.sessao.concluirPreparo()
            app.sessao.escolherUnidade(Semente.UNIDADE, "Vila Nova")
            val lotes = app.repositorioDeLotes.ativosDaUnidade(Semente.UNIDADE).first().sortedBy { it.validade.venceEm }
            lotes[0].nomeDoProduto to lotes[1].nomeDoProduto
        }
        try {
            tela.waitUntil(15_000) { tela.onAllNodesWithContentDescription("Minha conta").fetchSemanticsNodes().isNotEmpty() }
            tela.onNodeWithContentDescription("Mais").performClick()
            tela.waitUntil(15_000) { tela.onAllNodesWithText("Todos os módulos da operação").fetchSemanticsNodes().isNotEmpty() }
            tela.onNode(rolagemVertical).performScrollToNode(hasText("Validades"))
            tela.onNodeWithText("Validades").performScrollTo().performClick()
            tela.waitUntil(15_000) { tela.onAllNodesWithText("Reimprimir vários lotes").fetchSemanticsNodes().isNotEmpty() }
            tela.onNodeWithText("Reimprimir vários lotes").performScrollTo().performClick()

            tela.onNode(rolagemVertical).performScrollToNode(hasText(primeiro))
            tela.onAllNodesWithText(primeiro).onFirst().performClick()
            // A barra é fina: o próximo lote continua à vista e pode ser marcado.
            tela.naTela { tela.onNodeWithText("Reimprimir 1") }
            tela.onNode(rolagemVertical).performScrollToNode(hasText(segundo))
            tela.naTela { tela.onAllNodesWithText(segundo).onFirst() }

            tela.onNodeWithText("Reimprimir 1").performClick()
            tela.waitUntil(5_000) { tela.onAllNodesWithText("Motivo da reimpressão").fetchSemanticsNodes().isNotEmpty() }
            tela.naTela { tela.onNodeWithText("Reimprimir 1 lote") }
            tela.naTela { tela.onNodeWithText("Gerar PDF").performScrollTo() }
        } finally { runBlocking { app.sessao.sair() } }
    }
}
