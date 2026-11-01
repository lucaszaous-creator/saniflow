package br.com.saniflow.design

import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Geometria da interface aprovada; cores e fontes continuam no tema compartilhado.
 *
 * Segue o padrão da landing (`design-system/README.md`): cartão com raio 24 e
 * botão de ação com 56dp de altura, o alvo de toque dos apps.
 */
object PadraoVisual {
    val margem = 20.dp
    val raioDoCampo = 16.dp
    val raioDoCartao = 24.dp
    val raioDoGrupo = 24.dp
    val raioDoFormulario = 24.dp
    val alvoDeToque = 48.dp
    val alturaDaAcao = 56.dp
    val tituloDeTela = 25.sp
    val textoPrincipal = 14.sp
    val textoAuxiliar = 12.sp
    val icone = 20.dp
    val marcaDeCabecalho = 24.dp
    const val transicaoSelecaoMs = 180
    const val transicaoDeTelaMs = 260
}
