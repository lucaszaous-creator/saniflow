package br.com.saniflow.telas

import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** Limits reading/field width while letting each form arrange its own columns. */
@Composable
internal fun MolduraDoFormulario(
    modifier: Modifier = Modifier,
    larguraMaxima: Dp = 900.dp,
    conteudo: @Composable ColumnScope.(amplo: Boolean) -> Unit
) {
    BoxWithConstraints(modifier.fillMaxSize().windowInsetsPadding(WindowInsets.navigationBars), contentAlignment = Alignment.TopCenter) {
        val amplo = maxWidth >= 840.dp
        Column(Modifier.widthIn(max = larguraMaxima).fillMaxSize()) { conteudo(amplo) }
    }
}
