package br.com.saniflow.design

import androidx.compose.foundation.background
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.graphics.SolidColor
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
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
                .heightIn(min = 84.dp)
                .padding(horizontal = Medidas.margem, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (aoVoltar != null) {
                Box(
                    Modifier
                        .size(Medidas.alvoDeToque)
                        .clip(RoundedCornerShape(Medidas.raio2))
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
                    style = MaterialTheme.typography.headlineMedium,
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

/** Rótulo monoespaçado em caixa alta, como o `01 O PROBLEMA` do site. */
@Composable
fun RotuloMono(texto: String, modifier: Modifier = Modifier, cor: Color? = null) {
    val cores = LocalCores.current
    Text(
        texto.uppercase(),
        modifier = modifier,
        style = MaterialTheme.typography.labelMedium,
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
            .shadow(1.dp, RoundedCornerShape(Medidas.raio2))
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.papel)
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
            .then(if (aoTocar != null) Modifier.clickable(onClick = aoTocar) else Modifier)
            .heightIn(min = 96.dp)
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
            style = MaterialTheme.typography.headlineMedium,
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
    conteudo: @Composable ColumnScope.() -> Unit
) {
    val cores = LocalCores.current
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio3))
        .background(cores.papel).border(1.dp, cores.linha2, RoundedCornerShape(Medidas.raio3))
        .padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(titulo, style = MaterialTheme.typography.titleLarge, color = cores.tinta)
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
fun BotaoPrimario(
    texto: String,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    aoTocar: () -> Unit
) {
    val cores = LocalCores.current
    Box(
        modifier
            .fillMaxWidth()
            .height(Medidas.alvoDeToque)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(if (habilitado) cores.acento else cores.papel3)
            .clickable(enabled = habilitado, role = Role.Button, onClick = aoTocar),
        contentAlignment = Alignment.Center
    ) {
        Text(
            texto,
            style = MaterialTheme.typography.labelLarge,
            color = if (habilitado) Color.White else cores.tinta4
        )
    }
}

/** Botão secundário — contorno fino, sem preenchimento. */
@Composable
fun BotaoSecundario(
    texto: String,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    aoTocar: () -> Unit
) {
    val cores = LocalCores.current
    Box(
        modifier
            .fillMaxWidth()
            .height(Medidas.alvoDeToque)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.papel)
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
            .clickable(enabled = habilitado, role = Role.Button, onClick = aoTocar),
        contentAlignment = Alignment.Center
    ) {
        Text(
            texto,
            style = MaterialTheme.typography.labelLarge,
            color = if (habilitado) cores.tinta else cores.tinta4
        )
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
            .shadow(1.dp, RoundedCornerShape(Medidas.raio2))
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
        Box(Modifier.size(64.dp).clip(CircleShape).background(cores.acentoFundo),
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
            style = MaterialTheme.typography.bodyMedium,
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
    linhas: Int = 1
) {
    val cores = LocalCores.current
    Box(
        modifier
            .fillMaxWidth()
            .heightIn(min = Medidas.alvoDeToque)
            .clip(RoundedCornerShape(Medidas.raio2))
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
            .background(cores.papel)
            .padding(horizontal = 16.dp, vertical = 16.dp)
    ) {
        if (valor.isEmpty()) {
            Text(dica, style = MaterialTheme.typography.bodyMedium, color = cores.tinta4)
        }
        BasicTextField(
            value = valor,
            onValueChange = aoMudar,
            enabled = habilitado,
            minLines = linhas,
            textStyle = MaterialTheme.typography.bodyMedium.copy(color = cores.tinta),
            cursorBrush = androidx.compose.ui.graphics.SolidColor(cores.acento),
            modifier = Modifier.fillMaxWidth()
        )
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
    linhas: Int = 1
) {
    val cores = LocalCores.current
    val borda = if (erro != null) cores.critico else cores.linha
    var senhaVisivel by remember { mutableStateOf(false) }

    Column(modifier.fillMaxWidth()) {
        Text(
            rotulo,
            style = MaterialTheme.typography.titleMedium,
            color = if (erro != null) cores.critico else cores.tinta
        )
        Spacer(Modifier.height(6.dp))
        Box(
            Modifier
                .fillMaxWidth()
                .heightIn(min = Medidas.alvoDeToque)
                .clip(RoundedCornerShape(Medidas.raio2))
                .border(1.dp, borda, RoundedCornerShape(Medidas.raio2))
                .background(if (habilitado) cores.papel else cores.papel3)
                .padding(horizontal = 16.dp, vertical = if (segredo) 0.dp else 16.dp)
        ) {
            if (valor.isEmpty() && dica.isNotEmpty()) {
                Text(dica, style = MaterialTheme.typography.bodyMedium, color = cores.tinta4)
            }
            BasicTextField(
                value = valor,
                onValueChange = aoMudar,
                enabled = habilitado,
                singleLine = linhas == 1,
                minLines = linhas,
                textStyle = MaterialTheme.typography.bodyMedium.copy(color = cores.tinta),
                cursorBrush = SolidColor(cores.acento),
                visualTransformation =
                    if (segredo && !senhaVisivel) PasswordVisualTransformation() else VisualTransformation.None,
                keyboardOptions = KeyboardOptions(keyboardType = teclado, imeAction = acaoDoTeclado),
                modifier = Modifier.fillMaxWidth()
                    .padding(end = if (segredo) 48.dp else 0.dp)
                    .padding(vertical = if (segredo) 16.dp else 0.dp)
            )
            if (segredo) {
                IconButton(onClick = { senhaVisivel = !senhaVisivel }, enabled = habilitado,
                    modifier = Modifier.align(Alignment.CenterEnd).size(48.dp)) {
                    Icon(if (senhaVisivel) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                        contentDescription = if (senhaVisivel) "Ocultar senha" else "Mostrar senha", tint = cores.tinta3)
                }
            }
        }
        val abaixo = erro ?: apoio
        if (abaixo != null) {
            Spacer(Modifier.height(6.dp))
            Text(
                abaixo,
                style = MaterialTheme.typography.bodySmall,
                color = if (erro != null) cores.critico else cores.tinta3
            )
        }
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
    // Opções agrupadas em até três colunas para manter os rótulos completos.
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.papel3)
            .padding(4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        opcoes.chunked(if (opcoes.size > 4) 3 else 4).forEach { grupo ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        grupo.forEach { opcao ->
            val ativa = opcao == escolhida
            val podeEscolher = habilitada(opcao)
            Box(
                Modifier
                    .weight(1f)
                    .heightIn(min = Medidas.alvoDeToque)
                    .clip(RoundedCornerShape(Medidas.raio1))
                    .then(
                        if (ativa) {
                            Modifier
                                .shadow(1.dp, RoundedCornerShape(Medidas.raio1))
                                .background(cores.acento)
                        } else {
                            Modifier
                        }
                    )
                    .selectable(selected = ativa, role = Role.RadioButton, enabled = podeEscolher) {
                        aoEscolher(opcao)
                    },
                contentAlignment = Alignment.Center
            ) {
                Text(
                    rotulo(opcao),
                    Modifier.padding(horizontal = 6.dp),
                    style = MaterialTheme.typography.labelLarge.copy(
                        fontWeight = if (ativa) FontWeight.Medium else FontWeight.Normal
                    ),
                    color = when {
                        // Indisponível continua visível: sumir com a opção
                        // esconde que ela existe, e a pessoa fica procurando.
                        !podeEscolher -> cores.tinta4
                        ativa -> Color.White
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
