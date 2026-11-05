package br.com.saniflow

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import androidx.test.espresso.Espresso
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.dados.Semente
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Regressões de perda de dados, pelo app e pela gravação real no banco da demonstração. */
@RunWith(AndroidJUnit4::class)
@SdkSuppress(maxSdkVersion = 36)
class RascunhosNaTelaTest {
    // Antes da regra da tela: a Activity abre já com as permissões concedidas.
    @get:Rule(order = 0) val permissoes = org.junit.rules.TestRule { base, _ ->
        object : org.junit.runners.model.Statement() {
            override fun evaluate() { concederPermissoesDoApp(); base.evaluate() }
        }
    }
    @get:Rule(order = 1) val tela = createAndroidComposeRule<MainActivity>()
    // Por dentro da tela: registra a causa antes de o fechamento da Activity encobri-la.
    @get:Rule(order = 2) val primeiraFalha = PrimeiraFalha()
    private val rolagem = hasScrollAction() and SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange)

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

    @Test fun observacaoDepoisDaRespostaPersisteAoAvancar() {
        val app = entrar()
        try {
            tela.onNodeWithContentDescription("Visitas").performClick()
            tela.onNode(rolagem).performScrollToNode(hasText("Iniciar visita técnica"))
            tela.onNodeWithText("Iniciar visita técnica").performClick()
            // A demonstração tem a RDC 216 e um modelo da organização: a tela pergunta qual usar.
            val escolha = "Iniciar com ${RoteiroRdc216.NOME}"
            tela.waitUntil(15_000) { tela.onAllNodesWithContentDescription(escolha).fetchSemanticsNodes().isNotEmpty() }
            tela.onNodeWithContentDescription(escolha).performClick()
            tela.waitUntil(15_000) { tela.onAllNodesWithText("Visita técnica").fetchSemanticsNodes().isNotEmpty() }
            val visita = runBlocking { app.repositorioDeVisitas.daUnidade(Semente.UNIDADE).first().maxBy { it.iniciadaEm } }
            val itens = RoteiroRdc216.roteiro().itens.sortedBy { it.ordem }
            val item = itens.first()
            tela.onNode(rolagem).performScrollToNode(hasText(item.titulo))
            tela.onNodeWithText(item.titulo).performScrollTo().performClick()
            tela.waitUntil(15_000) { tela.onAllNodesWithText("Observação").fetchSemanticsNodes().isNotEmpty() }
            tela.onNodeWithText("Conforme", useUnmergedTree = true).performClick()
            runBlocking {
                withTimeout(15_000) {
                    while (app.banco.visitaDao().respostasAgora(visita.id.valor).none { it.itemId == item.id.valor }) delay(50)
                }
            }
            tela.waitUntil(15_000) { tela.onAllNodes(hasSetTextAction() and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
            val observacao = "Conferência concluída antes de avançar"
            tela.onNode(hasSetTextAction()).performScrollTo().performTextInput(observacao)
            Espresso.closeSoftKeyboard()
            tela.onNodeWithText("Próximo item").performScrollTo().performClick()
            tela.waitUntil(15_000) { tela.onAllNodesWithText(itens[1].texto, substring = true).fetchSemanticsNodes().isNotEmpty() }
            val respostas = runBlocking { app.banco.visitaDao().respostasAgora(visita.id.valor).filter { it.itemId == item.id.valor } }
            assertEquals("A saída atualiza o mesmo registro, sem duplicar a resposta", 1, respostas.size)
            assertEquals(observacao, respostas.single().comentario)
            assertEquals("CONFORME", respostas.single().resposta)
        } finally { runBlocking { app.sessao.sair() } }
    }

    @Test fun fichaMantemNomeEIngredienteAoRecriarActivityEGravaEssesDados() {
        val app = entrar()
        try {
            // Fichas saíram do Início: moram na aba Mais, no grupo Cadastros.
            tela.onNodeWithContentDescription("Mais").performClick()
            tela.onNode(rolagem).performScrollToNode(hasText("Fichas técnicas"))
            tela.onNodeWithText("Fichas técnicas").performScrollTo().performClick()
            // A lista entra com animação e só mostra o botão depois de carregar.
            tela.waitUntil(15_000) { runCatching { tela.onNodeWithText("Nova ficha técnica").assertIsDisplayed() }.isSuccess }
            tela.onNodeWithText("Nova ficha técnica").performClick()
            tela.waitUntil(15_000) { tela.onAllNodesWithText("Identificação da receita").fetchSemanticsNodes().isNotEmpty() }
            val nome = "Receita recriada ${System.currentTimeMillis()}"
            preencher("Sopa de legumes", nome)
            preencher("1000", "1000")
            tela.onNode(rolagem).performScrollToNode(hasText("Escolha um insumo"))
            tela.onNodeWithText("Escolha um insumo").performClick()
            tela.onNodeWithText("Batata asterix", substring = true).performClick()
            preencher("500", "500")
            preencher("Um passo por linha", "Cozinhe a batata e confira o ponto.")
            Espresso.closeSoftKeyboard()

            tela.activityRule.scenario.recreate()
            // A grade conserva a rolagem; sua primeira seção pode não estar composta.
            tela.waitUntil(15_000) { tela.onAllNodesWithText("Nova ficha técnica").fetchSemanticsNodes().isNotEmpty() }
            // O formulário mostra "Carregando" até o perfil e os insumos chegarem
            // do banco: espera a grade do formulário antes de rolar até o nome.
            tela.waitUntil(15_000) {
                tela.onAllNodesWithText("Carregando").fetchSemanticsNodes().isEmpty() &&
                    tela.onAllNodes(rolagem).fetchSemanticsNodes().isNotEmpty()
            }
            tela.onNode(rolagem).performScrollToNode(hasText(nome))
            tela.onNode(hasSetTextAction() and hasText(nome)).assertTextContains(nome)
            tela.onNode(rolagem).performScrollToNode(hasText("Batata asterix", substring = true))
            tela.onNode(hasSetTextAction() and hasText("500")).assertTextContains("500")
            tela.onNodeWithText("Salvar ficha").performClick()
            val ficha = runBlocking {
                withTimeout(15_000) {
                    var salva = app.repositorioDeCadastro.fichas(Semente.UNIDADE).first().firstOrNull { it.nome == nome }
                    while (salva == null) {
                        delay(50)
                        salva = app.repositorioDeCadastro.fichas(Semente.UNIDADE).first().firstOrNull { it.nome == nome }
                    }
                    checkNotNull(salva)
                }
            }
            assertEquals(nome, ficha.nome)
            assertEquals(1, ficha.ingredientes.size)
            assertEquals("insumo-batata", ficha.ingredientes.single().insumoId.valor)
            assertEquals(500.0, ficha.ingredientes.single().quantidadeBruta.valor, 0.0)
            assertEquals("Cozinhe a batata e confira o ponto.", ficha.modoDePreparo.single().descricao)
        } finally { runBlocking { app.sessao.sair() } }
    }

    private fun preencher(dica: String, valor: String) {
        tela.onNode(rolagem).performScrollToNode(hasText(dica))
        val campo = tela.onNode(hasSetTextAction() and hasText(dica)).performScrollTo()
        campo.performTextClearance()
        campo.performTextInput(valor)
        Espresso.closeSoftKeyboard()
    }
}
