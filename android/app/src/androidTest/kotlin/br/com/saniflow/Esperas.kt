package br.com.saniflow

import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.ComposeTestRule

/**
 * Espera o nó estar na tela (visível, não só na árvore) antes de conferir.
 *
 * As telas entram com animação e várias decidem o conteúdo depois que o banco
 * responde: um `assertIsDisplayed()` logo depois de um toque ou de uma troca
 * de tela confere um quadro intermediário. Na verificação da main de
 * 05/11/2026 isso derrubou três testes diferentes, um por rodada. A asserção é
 * a mesma; só espera o conteúdo de verdade, até [limiteMs].
 */
fun ComposeTestRule.naTela(limiteMs: Long = 10_000, no: () -> SemanticsNodeInteraction): SemanticsNodeInteraction {
    waitUntil(limiteMs) { runCatching { no().assertIsDisplayed() }.isSuccess }
    return no().assertIsDisplayed()
}
