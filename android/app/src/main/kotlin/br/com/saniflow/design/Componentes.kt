package br.com.saniflow.design

import androidx.compose.foundation.background
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.ButtonDefaults
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.BorderStroke
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Componentes compartilhados: cartões claros, hierarquia legível e alvos de toque grandes.
 */

/** Cabeçalho de tela, com título à esquerda e um indicador opcional à direita. */
@Composable
fun CabecalhoDeTela(
    titulo: String,
    modifier: Modifier = Modifier,
    subtitulo: String? = null,
    aoVoltar: (() -> Unit)? = null,
    acessorio: @Composable (() -> Unit)? = null
) {
    val cores = LocalCores.current
    Column(
        modifier
            .fillMaxWidth()
            .background(cores.papel)
            .windowInsetsPadding(WindowInsets.statusBars)
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 68.dp)
                .padding(horizontal = Medidas.margem, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (aoVoltar != null) {
                Box(
                    Modifier
                        .size(48.dp)
                        .clip(CircleShape)
                        .background(cores.papel2)
                        .clickable(role = Role.Button, onClick = aoVoltar)
                        .semantics { contentDescription = "Voltar" },
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = null,
                        tint = cores.tinta
                    )
                }
                Spacer(Modifier.width(Medidas.espacoCurto))
            }
            Column(Modifier.weight(1f)) {
                Text(
                    titulo,
                    style = MaterialTheme.typography.titleLarge.copy(fontSize = PadraoVisual.tituloDeTela),
                    color = cores.tinta,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                if (subtitulo != null) {
                    Text(
                        subtitulo,
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta3,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            MarcaSaniflow(tamanho = PadraoVisual.marcaDeCabecalho)
            if (acessorio != null) Spacer(Modifier.width(8.dp))
            acessorio?.invoke()
        }
    }
}

/** Régua de um pixel — o único separador do produto. */
@Composable
fun Regua(modifier: Modifier = Modifier, forte: Boolean = false) {
    val cores = LocalCores.current
    Box(
        modifier
            .fillMaxWidth()
            .height(1.dp)
            .background(if (forte) cores.linha else cores.linha2)
    )
}

/** Legenda de seção; o nome permanece compatível com as telas existentes. */
@Composable
fun RotuloMono(texto: String, modifier: Modifier = Modifier, cor: Color? = null) {
    val cores = LocalCores.current
    Text(
        texto,
        modifier = modifier,
        style = MaterialTheme.typography.labelLarge.copy(fontSize = 14.sp, fontWeight = FontWeight.SemiBold),
        color = cor ?: cores.tinta3
    )
}

/** Número grande com rótulo — os quatro cartões da tela inicial. */
@Composable
fun CartaoDeMetrica(
    rotulo: String,
    valor: String,
    modifier: Modifier = Modifier,
    corDoValor: Color? = null,
    aoTocar: (() -> Unit)? = null
) {
    val cores = LocalCores.current
    Column(
        modifier
                        .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.papel)
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
            .then(if (aoTocar != null) Modifier.clickable(onClick = aoTocar) else Modifier)
            .heightIn(min = 72.dp)
            .padding(horizontal = 16.dp, vertical = 16.dp)
            .semantics(mergeDescendants = true) { contentDescription = "$rotulo: $valor" }
    ) {
        Text(
            rotulo,
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta3,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Spacer(Modifier.height(2.dp))
        Text(
            valor,
            style = MaterialTheme.typography.headlineSmall,
            color = corDoValor ?: cores.tinta
        )
    }
}

/** Selo compacto de estado: `ok`, `desvio`, `−1d`, `92%`. */
@Composable
fun Selo(
    texto: String,
    tom: TomDeSelo = TomDeSelo.NEUTRO,
    modifier: Modifier = Modifier
) {
    val cores = LocalCores.current
    val (frente, fundo) = when (tom) {
        TomDeSelo.NEUTRO -> cores.tinta2 to cores.papel3
        TomDeSelo.OK -> cores.ok to cores.okFundo
        TomDeSelo.ATENCAO -> cores.atencao to cores.atencaoFundo
        TomDeSelo.CRITICO -> cores.critico to cores.criticoFundo
        TomDeSelo.INFO -> cores.info to cores.infoFundo
    }
    Text(
        texto,
        modifier = modifier
            .clip(RoundedCornerShape(50.dp))
            .background(fundo)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        style = MaterialTheme.typography.bodySmall,
        color = frente,
        fontWeight = FontWeight.Medium
    )
}

enum class TomDeSelo { NEUTRO, OK, ATENCAO, CRITICO, INFO }

/** Agrupa campos relacionados sem misturar seleção, preenchimento e confirmação. */
@Composable
fun SecaoDeFormulario(
    titulo: String,
    modifier: Modifier = Modifier,
    detalhe: String? = null,
    icone: ImageVector? = null,
    conteudo: @Composable ColumnScope.() -> Unit
) {
    val cores = LocalCores.current
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(PadraoVisual.raioDoFormulario))
        .background(cores.papel).border(1.dp, cores.linha2, RoundedCornerShape(PadraoVisual.raioDoFormulario))
        .padding(18.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                icone?.let { Icon(it, contentDescription = null, tint = cores.acento, modifier = Modifier.size(20.dp)) }
                Text(titulo, style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
            }
            detalhe?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
        }
        conteudo()
    }
}

/** Contexto e prioridade real da área, antes dos registros ou do formulário. */
@Composable
fun ResumoDeArea(titulo: String, detalhe: String, modifier: Modifier = Modifier,
    tom: TomDeSelo = TomDeSelo.INFO) {
    val cores = LocalCores.current
    val fundo = when (tom) {
        TomDeSelo.OK -> cores.okFundo
        TomDeSelo.ATENCAO -> cores.atencaoFundo
        TomDeSelo.CRITICO -> cores.criticoFundo
        else -> cores.acentoFundo
    }
    Column(modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = 12.dp)
        .clip(RoundedCornerShape(Medidas.raio3)).background(fundo).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(titulo, style = MaterialTheme.typography.titleLarge, color = cores.tinta)
        Text(detalhe, style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
    }
}

/** Botão principal — largura cheia, altura de alvo grande. */
@Composable
fun BotaoPrimario(texto: String, modifier: Modifier = Modifier,
    habilitado: Boolean = true, emAndamento: Boolean = false, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    val interacao = remember { MutableInteractionSource() }
    val pressionado by interacao.collectIsPressedAsState()
    val escala by animateFloatAsState(if (pressionado) .98f else 1f, tween(120), label = "toque-na-acao")
    Button(onClick = aoTocar, enabled = habilitado && !emAndamento,
        modifier = modifier.fillMaxWidth().heightIn(min = PadraoVisual.alturaDaAcao)
            .graphicsLayer { scaleX = escala; scaleY = escala }
            .semantics { if (emAndamento) stateDescription = "Em andamento" },
        interactionSource = interacao,
        shape = RoundedCornerShape(PadraoVisual.raioDoCampo),
        colors = ButtonDefaults.buttonColors(containerColor = cores.acento,
            contentColor = Color.White,
            disabledContainerColor = if (emAndamento) cores.acentoFundo else cores.papel3,
            disabledContentColor = if (emAndamento) cores.acentoForte else cores.tinta4),
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 12.dp)) {
        if (emAndamento) {
            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = cores.acento)
            Spacer(Modifier.width(10.dp))
        }
        Text(texto, style = MaterialTheme.typography.labelLarge.copy(fontSize = PadraoVisual.textoPrincipal))
    }
}

/** Ação secundária com estado de toque e altura acessível. */
@Composable
fun BotaoSecundario(texto: String, modifier: Modifier = Modifier,
    habilitado: Boolean = true, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    OutlinedButton(onClick = aoTocar, enabled = habilitado,
        modifier = modifier.fillMaxWidth().heightIn(min = PadraoVisual.alturaDaAcao),
        shape = RoundedCornerShape(PadraoVisual.raioDoCampo), border = BorderStroke(1.dp, cores.linha),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = cores.tinta, disabledContentColor = cores.tinta4),
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 12.dp)) {
        Text(texto, style = MaterialTheme.typography.labelLarge.copy(fontSize = PadraoVisual.textoPrincipal))
    }
}

/** Linha de lista com título, detalhe e um selo à direita. */
@Composable
fun LinhaDeLista(
    titulo: String,
    detalhe: String? = null,
    modifier: Modifier = Modifier,
    selo: (@Composable () -> Unit)? = null,
    marcador: Color? = null,
    aoTocar: (() -> Unit)? = null
) {
    val cores = LocalCores.current
    Row(
        modifier
            .fillMaxWidth()
            .padding(horizontal = Medidas.margem, vertical = 5.dp)
                        .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.papel)
            .border(1.dp, cores.linha2, RoundedCornerShape(Medidas.raio2))
            .then(if (aoTocar != null) Modifier.clickable(onClick = aoTocar) else Modifier)
            .heightIn(min = 76.dp)
            .padding(horizontal = 16.dp, vertical = 16.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (marcador != null) {
            // `.d` do site é um círculo de 6px, não um quadrado arredondado.
            Box(
                Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(marcador)
            )
            Spacer(Modifier.width(Medidas.espaco))
        }
        Column(Modifier.weight(1f)) {
            Text(
                titulo,
                style = MaterialTheme.typography.titleMedium,
                color = cores.tinta,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            if (detalhe != null) {
                Text(
                    detalhe,
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
        if (selo != null) {
            Spacer(Modifier.width(Medidas.espaco))
            selo()
        }
        if (aoTocar != null) {
            Spacer(Modifier.width(8.dp))
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null,
                tint = cores.tinta4, modifier = Modifier.size(20.dp))
        }
    }
}

/** Par rótulo/valor empilhado, o formato de leitura de campo do produto. */
@Composable
fun CampoDeLeitura(
    rotulo: String,
    valor: String,
    modifier: Modifier = Modifier,
    mono: Boolean = false,
    corDoValor: Color? = null
) {
    val cores = LocalCores.current
    Column(modifier.padding(vertical = 10.dp)) {
        Text(rotulo, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        Text(
            valor,
            style = if (mono) {
                MaterialTheme.typography.titleMedium.copy(fontFamily = Monoespacada)
            } else {
                MaterialTheme.typography.titleMedium
            },
            color = corDoValor ?: cores.tinta
        )
    }
}

/** Barra de progresso fina, para acompanhar processos em andamento. */
@Composable
fun BarraDeProgresso(
    progresso: Float,
    modifier: Modifier = Modifier,
    cor: Color? = null
) {
    val cores = LocalCores.current
    LinearProgressIndicator(
        progress = { progresso.coerceIn(0f, 1f) },
        modifier = modifier
            .fillMaxWidth()
            .height(4.dp)
            .clip(RoundedCornerShape(2.dp))
            .clearAndSetSemantics { },
        color = cor ?: cores.acento,
        trackColor = cores.papel3,
        strokeCap = androidx.compose.ui.graphics.StrokeCap.Butt,
        gapSize = 0.dp,
        drawStopIndicator = {}
    )
}

/** Aviso de estado vazio, sempre com o que fazer a seguir. */
@Composable
fun EstadoVazio(
    titulo: String,
    detalhe: String,
    modifier: Modifier = Modifier,
    acao: (@Composable () -> Unit)? = null
) {
    val cores = LocalCores.current
    Column(
        modifier
            .fillMaxWidth()
            .padding(Medidas.margem)
            .clip(RoundedCornerShape(Medidas.raio3))
            .background(cores.papel)
            .padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
    ) {
        Box(Modifier.size(44.dp).clip(CircleShape).background(cores.acentoFundo),
            contentAlignment = Alignment.Center) {
            if (titulo.startsWith("Carregando")) {
                CircularProgressIndicator(Modifier.size(28.dp), color = cores.acento, strokeWidth = 2.dp)
            } else {
                Icon(Icons.Outlined.Info, contentDescription = null,
                    tint = cores.acento, modifier = Modifier.size(30.dp))
            }
        }
        Spacer(Modifier.height(8.dp))
        Text(titulo, style = MaterialTheme.typography.titleLarge, color = cores.tinta)
        Text(
            detalhe,
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta3,
            textAlign = TextAlign.Center
        )
        if (acao != null) {
            Spacer(Modifier.height(Medidas.espacoCurto))
            acao()
        }
    }
}

/** Faixa fixa no topo quando há trabalho represado esperando sinal. */
@Composable
fun FaixaDeSincronizacao(texto: String, modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    Row(
        modifier
            .fillMaxWidth()
            .background(cores.atencaoFundo)
            .padding(horizontal = Medidas.margem, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            Modifier
                .size(6.dp)
                .clip(RoundedCornerShape(3.dp))
                .background(cores.atencao)
        )
        Spacer(Modifier.width(Medidas.espacoCurto))
        Text(
            texto,
            style = MaterialTheme.typography.bodySmall.copy(fontSize = 13.sp),
            color = cores.atencao
        )
    }
}

/**
 * Campo de texto sem Material — mantém a régua fina do resto do produto.
 *
 * Estava em `TelaItemDoRoteiro` e era usado por cinco telas. Componente mora
 * aqui: é o que impede cada tela de inventar a própria borda.
 */
@Composable
fun CampoDeTextoSimples(
    valor: String,
    aoMudar: (String) -> Unit,
    dica: String,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    linhas: Int = 1,
    teclado: KeyboardType = KeyboardType.Text,
    acaoDoTeclado: ImeAction = if (linhas > 1) ImeAction.Default else ImeAction.Done
) {
    CampoDeFormulario(rotulo = dica, valor = valor, aoMudar = aoMudar,
        modifier = modifier, habilitado = habilitado, linhas = linhas,
        teclado = teclado, acaoDoTeclado = acaoDoTeclado)
}

/** Feedback próximo à operação, anunciado sem roubar o foco de quem preenche. */
@Composable
fun AvisoDeFormulario(mensagem: String, modifier: Modifier = Modifier, erro: Boolean = true) {
    val cores = LocalCores.current
    val cor = if (erro) cores.critico else cores.acentoForte
    Row(modifier.fillMaxWidth().clip(RoundedCornerShape(PadraoVisual.raioDoCampo))
        .background(if (erro) cores.criticoFundo else cores.acentoFundo)
        .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }
        .padding(12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.Top) {
        Icon(if (erro) Icons.Outlined.ErrorOutline else Icons.Outlined.TaskAlt,
            contentDescription = null, tint = cor, modifier = Modifier.size(18.dp))
        Text(mensagem, style = MaterialTheme.typography.bodySmall,
            color = cor, modifier = Modifier.weight(1f))
    }
}

/**
 * Campo de formulário: rótulo em cima, erro embaixo.
 *
 * O erro fica colado no campo, e não numa faixa no topo da tela. Erro agrupado
 * obriga a pessoa a procurar qual dos cinco campos ele descreve — e quem está
 * preenchendo isso está com pressa.
 *
 * A borda muda de cor quando há erro, mas a cor não é o único sinal: o texto do
 * erro aparece de qualquer forma. Cor sozinha não é acessível.
 */
@Composable
fun CampoDeFormulario(
    rotulo: String,
    valor: String,
    aoMudar: (String) -> Unit,
    modifier: Modifier = Modifier,
    dica: String = "",
    erro: String? = null,
    apoio: String? = null,
    segredo: Boolean = false,
    teclado: KeyboardType = KeyboardType.Text,
    acaoDoTeclado: ImeAction = ImeAction.Next,
    habilitado: Boolean = true,
    linhas: Int = 1,
    icone: ImageVector? = null,
    aoConcluir: (() -> Unit)? = null
) {
    val cores = LocalCores.current
    val foco = LocalFocusManager.current
    var senhaVisivel by remember { mutableStateOf(false) }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(rotulo, style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold),
            color = if (erro != null) cores.critico else cores.tinta2)
        OutlinedTextField(
            value = valor, onValueChange = aoMudar, enabled = habilitado,
            singleLine = linhas == 1, minLines = linhas, isError = erro != null,
            textStyle = MaterialTheme.typography.bodyMedium.copy(fontSize = PadraoVisual.textoPrincipal),
            placeholder = { Text(dica, style = MaterialTheme.typography.bodyMedium.copy(fontSize = PadraoVisual.textoPrincipal)) },
            leadingIcon = if (icone == null) null else ({ Icon(icone, null, tint = cores.tinta3, modifier = Modifier.size(20.dp)) }),
            trailingIcon = if (!segredo) null else ({
                IconButton(onClick = { senhaVisivel = !senhaVisivel }, enabled = habilitado) {
                    Icon(if (senhaVisivel) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                        contentDescription = if (senhaVisivel) "Ocultar senha" else "Mostrar senha", tint = cores.tinta3)
                }
            }),
            visualTransformation = if (segredo && !senhaVisivel) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(keyboardType = teclado, imeAction = acaoDoTeclado),
            keyboardActions = KeyboardActions(onNext = { foco.moveFocus(FocusDirection.Next) },
                onDone = { if (aoConcluir == null) foco.clearFocus() else aoConcluir() }),
            shape = RoundedCornerShape(PadraoVisual.raioDoCampo),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = cores.papel2, unfocusedContainerColor = cores.papel2,
                focusedBorderColor = cores.acento, unfocusedBorderColor = cores.linha2,
                focusedTextColor = cores.tinta, unfocusedTextColor = cores.tinta,
                cursorColor = cores.acento, errorBorderColor = cores.critico),
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = rotulo }
        )
        (erro ?: apoio)?.let { Text(it, style = MaterialTheme.typography.bodySmall,
            color = if (erro != null) cores.critico else cores.tinta3) }
    }
}

/**
 * Escolha entre poucas opções, todas visíveis.
 *
 * Botões lado a lado e não lista suspensa: quando as opções são duas ou três e a
 * escolha muda o que a tela mostra — dias ou horas, tabela vertical ou
 * horizontal, ficha ou folha — esconder as alternativas atrás de um toque faz
 * quem usa esquecer que elas existem.
 *
 * Acima de quatro opções o rótulo começa a ser cortado no aparelho estreito;
 * nesse caso a lista suspensa é o componente certo, e este não deve ser usado.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun <T> SeletorDeOpcoes(
    opcoes: List<T>,
    escolhida: T,
    rotulo: (T) -> String,
    modifier: Modifier = Modifier,
    habilitada: (T) -> Boolean = { true },
    aoEscolher: (T) -> Unit
) {
    val cores = LocalCores.current
    FlowRow(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        opcoes.forEach { opcao ->
            val ativa = opcao == escolhida
            val podeEscolher = habilitada(opcao)
            val fundo by animateColorAsState(if (ativa) cores.acentoFundo else cores.papel, tween(180), label = "opcao-selecionada")
            Box(
                Modifier
                    .heightIn(min = 48.dp)
                    .clip(RoundedCornerShape(Medidas.raio1))
                    .background(fundo)
                    .border(1.dp, if (ativa) cores.acento else cores.linha, RoundedCornerShape(Medidas.raio1))
                    .selectable(selected = ativa, role = Role.RadioButton, enabled = podeEscolher) {
                        aoEscolher(opcao)
                    },
                contentAlignment = Alignment.Center
            ) {
                Text(
                    rotulo(opcao),
                    Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                    style = MaterialTheme.typography.bodyMedium.copy(
                        fontWeight = if (ativa) FontWeight.Medium else FontWeight.Normal
                    ),
                    color = when {
                        // Indisponível continua visível: sumir com a opção
                        // esconde que ela existe, e a pessoa fica procurando.
                        !podeEscolher -> cores.tinta4
                        ativa -> cores.acentoForte
                        else -> cores.tinta3
                    },
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    textAlign = TextAlign.Center
                )
            }
        }
    }
}

/**
 * Linha de validade — a `.sc-vl` do site.
 *
 * Barra lateral colorida e fundo tonal, com o prazo em mono à direita. A cor
 * aparece três vezes na mesma linha — barra, fundo e prazo — porque esta é a
 * lista que a cozinha varre com o canto do olho, de luva, com pressa. Um ponto
 * de 6px não sobrevive a essa leitura.
 */
@Composable
fun LinhaDeValidade(
    titulo: String,
    detalhe: String,
    prazo: String,
    tom: TomDeSelo,
    modifier: Modifier = Modifier,
    aoTocar: (() -> Unit)? = null
) {
    val cores = LocalCores.current
    val (frente, fundo) = when (tom) {
        TomDeSelo.CRITICO -> cores.critico to cores.criticoFundo
        TomDeSelo.ATENCAO -> cores.atencao to cores.atencaoFundo
        TomDeSelo.INFO -> cores.info to cores.infoFundo
        TomDeSelo.OK -> cores.ok to Color.Transparent
        TomDeSelo.NEUTRO -> cores.linha to Color.Transparent
    }

    Row(
        modifier
            .fillMaxWidth()
            .padding(horizontal = Medidas.margem, vertical = 5.dp)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(if (fundo == Color.Transparent) cores.papel else fundo)
            .border(1.dp, cores.linha2, RoundedCornerShape(Medidas.raio2))
            .then(if (aoTocar != null) Modifier.clickable(onClick = aoTocar) else Modifier)
            .heightIn(min = 80.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            Modifier
                .width(3.dp)
                .heightIn(min = Medidas.alvoDeToque)
                .background(frente)
        )
        Column(
            Modifier
                .weight(1f)
                .padding(horizontal = 16.dp, vertical = 14.dp)
        ) {
            Text(
                titulo,
                style = MaterialTheme.typography.titleMedium,
                color = cores.tinta,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                detalhe,
                style = MaterialTheme.typography.bodySmall,
                color = cores.tinta3,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        Text(
            prazo,
            Modifier.padding(end = Medidas.espaco),
            // 16sp, e não 14sp: é o número que a cozinha varre de luva, e o iOS
            // já o desenhava em 16pt. Paridade entre as duas plataformas.
            style = MaterialTheme.typography.titleMedium.copy(fontFamily = Monoespacada),
            color = if (tom == TomDeSelo.NEUTRO) cores.tinta3 else frente,
            fontWeight = FontWeight.Medium,
            maxLines = 1
        )
    }
}

/**
 * Par rótulo/valor em uma linha — a `.sc-kv` do site.
 *
 * Rótulo à esquerda em cinza, valor à direita em mono, com fio embaixo. É o
 * formato de conferência: quem lê está comparando o valor com o que vê na
 * bancada, e a coluna alinhada à direita torna a varredura vertical possível.
 *
 * Diferente de `CampoDeLeitura`, que empilha — aquele é para formulário, este é
 * para leitura.
 */
@Composable
fun LinhaDeValor(
    rotulo: String,
    valor: String,
    modifier: Modifier = Modifier,
    corDoValor: Color? = null
) {
    val cores = LocalCores.current
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                rotulo,
                Modifier.weight(1f),
                style = MaterialTheme.typography.bodySmall,
                color = cores.tinta3,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.width(Medidas.espaco))
            Text(
                valor,
                style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada),
                color = corDoValor ?: cores.tinta,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                textAlign = TextAlign.End
            )
        }
        Regua()
    }
}

/**
 * Aviso curto com marcador — a `.sc-note` do site.
 *
 * Fundo `--p2` e raio pequeno. Serve para estado de aparelho: impressora
 * conectada, ação corretiva exigida. Não é erro nem sucesso — é situação.
 */
@Composable
fun Nota(
    texto: String,
    modifier: Modifier = Modifier,
    tom: TomDeSelo = TomDeSelo.NEUTRO
) {
    val cores = LocalCores.current
    val marcador = when (tom) {
        TomDeSelo.OK -> cores.ok
        TomDeSelo.ATENCAO -> cores.atencao
        TomDeSelo.CRITICO -> cores.critico
        TomDeSelo.INFO -> cores.info
        TomDeSelo.NEUTRO -> cores.tinta4
    }
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Medidas.raio1))
            .background(when (tom) {
                TomDeSelo.OK -> cores.okFundo
                TomDeSelo.CRITICO -> cores.criticoFundo
                TomDeSelo.ATENCAO -> cores.atencaoFundo
                TomDeSelo.INFO -> cores.infoFundo
                TomDeSelo.NEUTRO -> cores.papel3
            })
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            Modifier
                .size(6.dp)
                .clip(CircleShape)
                .background(marcador)
        )
        Spacer(Modifier.width(Medidas.espacoCurto))
        Text(
            texto,
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta2
        )
    }
}

/**
 * Número grande centrado — a `.sc-hero` do site.
 *
 * Borda, fundo `--p2` e o número na família de títulos com entrelinha apertada.
 * O complemento (`/40`) sai menor e mais claro: é denominador, não medida.
 */
@Composable
fun Destaque(
    rotulo: String,
    valor: String,
    modifier: Modifier = Modifier,
    complemento: String? = null,
    apoio: String? = null,
    corDoValor: Color? = null
) {
    val cores = LocalCores.current
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.papel2)
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
            .padding(vertical = 14.dp, horizontal = Medidas.espaco),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            rotulo,
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta3,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Spacer(Modifier.height(2.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                valor,
                style = MaterialTheme.typography.displaySmall,
                color = corDoValor ?: cores.tinta,
                maxLines = 1
            )
            if (complemento != null) {
                Text(
                    complemento,
                    Modifier.padding(bottom = 4.dp),
                    style = MaterialTheme.typography.titleLarge,
                    color = cores.tinta4,
                    maxLines = 1
                )
            }
        }
        if (apoio != null) {
            Spacer(Modifier.height(2.dp))
            Text(
                apoio,
                style = MaterialTheme.typography.labelSmall,
                color = cores.tinta3,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}
