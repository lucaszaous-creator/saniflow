package br.com.saniflow.design

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

/** Entrada curta do conteúdo; o estado permanece fora da animação e os cliques continuam reais. */
@Composable
fun EntradaSuave(modifier: Modifier = Modifier, ordem: Int = 0, conteudo: @Composable () -> Unit) {
    val progresso = remember { Animatable(0f) }
    val deslocamento = with(LocalDensity.current) { 12.dp.toPx() }
    LaunchedEffect(Unit) {
        delay(ordem.coerceIn(0, 4) * 40L)
        progresso.animateTo(1f, tween(360, easing = FastOutSlowInEasing))
    }
    Box(modifier.graphicsLayer {
        alpha = progresso.value
        translationY = deslocamento * (1f - progresso.value)
    }) { conteudo() }
}
