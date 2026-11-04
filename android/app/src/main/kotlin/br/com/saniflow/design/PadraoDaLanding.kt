package br.com.saniflow.design

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs
import kotlin.math.min

/*
 * Peças do padrão da landing (`design-system/README.md`, mockups de 01/11/2026).
 *
 * Moram aqui, e não em cada tela, pelo mesmo motivo de `Componentes.kt`: é o que
 * impede uma tela de inventar a própria bolinha, o próprio selo ou a própria
 * barra de temperatura.
 */

/** Frente e fundo claro de cada tom: o par que selo, quadro de ícone e nota usam. */
@Composable
fun coresDoTom(tom: TomDeSelo): Pair<Color, Color> {
    val cores = LocalCores.current
    return when (tom) {
        TomDeSelo.NEUTRO -> cores.tinta2 to cores.papel3
        TomDeSelo.OK -> cores.ok to cores.okFundo
        TomDeSelo.ATENCAO -> cores.atencao to cores.atencaoFundo
        TomDeSelo.CRITICO -> cores.critico to cores.criticoFundo
        TomDeSelo.INFO -> cores.acento to cores.acentoFundo
    }
}

/** Cor da bolinha de estado: crítico, âmbar perto do limite, verde em dia. */
@Composable
fun corDaBolinha(tom: TomDeSelo): Color {
    val cores = LocalCores.current
    return when (tom) {
        TomDeSelo.CRITICO -> cores.critico
        TomDeSelo.ATENCAO -> cores.ambarForte
        TomDeSelo.OK -> cores.ok
        TomDeSelo.INFO -> cores.acento
        TomDeSelo.NEUTRO -> cores.tinta4
    }
}

/** Bolinha de 10dp da linha de pendência. */
@Composable
fun BolinhaDeEstado(cor: Color, modifier: Modifier = Modifier) {
    Box(modifier.size(10.dp).clip(CircleShape).background(cor))
}

/** Ícone em quadro arredondado de 40dp, com o fundo claro da cor do estado. */
@Composable
fun QuadroDeIcone(
    icone: ImageVector,
    tom: TomDeSelo,
    modifier: Modifier = Modifier,
    tamanho: androidx.compose.ui.unit.Dp = 40.dp
) {
    val (frente, fundo) = coresDoTom(tom)
    Box(
        modifier.size(tamanho).clip(RoundedCornerShape(Medidas.raio1)).background(fundo),
        contentAlignment = Alignment.Center
    ) {
        Icon(icone, contentDescription = null, tint = frente, modifier = Modifier.size(tamanho / 2))
    }
}

/**
 * Brilho azul do botão principal: `0 10px 24px -10px rgba(29,78,216,.6)` na web.
 *
 * Sombra colorida só existe a partir do Android 9; antes disso o sistema desenha
 * a sombra cinza de sempre, o que é um degrau aceitável.
 */
fun Modifier.brilhoDeAcao(forma: Shape, cor: Color, ativo: Boolean = true): Modifier =
    if (!ativo) this else this.shadow(
        elevation = 10.dp, shape = forma, clip = false,
        ambientColor = cor.copy(alpha = .45f), spotColor = cor.copy(alpha = .6f)
    )

/**
 * Título de cartão em Bricolage Grotesque, com o atalho à direita (`Ver todas`).
 *
 * É o `h2` de 22px dos mockups. Sem rótulo em caixa alta acima dele.
 */
@Composable
fun TituloDeCartao(
    texto: String,
    modifier: Modifier = Modifier,
    cor: Color? = null,
    acessorio: (@Composable () -> Unit)? = null
) {
    val cores = LocalCores.current
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(texto, Modifier.weight(1f),
            style = MaterialTheme.typography.headlineSmall,
            color = cor ?: cores.tinta, maxLines = 2, overflow = TextOverflow.Ellipsis)
        acessorio?.invoke()
    }
}

/**
 * O cartão escuro da tela: visita em andamento, turno, plano.
 *
 * Um por tela, para dar ritmo. Fundo `noite`, texto branco e `noiteTexto`, e o
 * progresso em `menta`. No tema escuro a `noite` fica abaixo do `papel`, então o
 * cartão ganha a borda para não se dissolver no fundo.
 */
@Composable
fun CartaoNoite(
    modifier: Modifier = Modifier,
    aoTocar: (() -> Unit)? = null,
    conteudo: @Composable ColumnScope.() -> Unit
) {
    val cores = LocalCores.current
    val forma = RoundedCornerShape(Medidas.raio3)
    Column(
        modifier.fillMaxWidth().clip(forma).background(cores.noite)
            .then(if (cores.escuro) Modifier.border(1.dp, cores.linha, forma) else Modifier)
            .then(if (aoTocar != null) Modifier.clickable(role = Role.Button, onClick = aoTocar) else Modifier)
            .padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        content = conteudo
    )
}

/** Texto principal sobre o cartão `noite`. */
val TextoSobreNoite = Color.White

/** Barra de progresso do cartão `noite`: trilho translúcido e preenchimento `menta`. */
@Composable
fun BarraNoite(progresso: Float, modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    val forma = RoundedCornerShape(50)
    Box(modifier.fillMaxWidth().height(8.dp).clip(forma).background(TextoSobreNoite.copy(alpha = .12f))
        .clearAndSetSemantics { }) {
        Box(Modifier.fillMaxWidth(progresso.coerceIn(0f, 1f)).fillMaxHeight().clip(forma).background(cores.menta))
    }
}

/**
 * Barra de temperatura: trilho no fundo claro do estado e preenchimento `acento`
 * (na faixa), `ambar` (perto do limite) ou `coral` (fora da faixa).
 *
 * Sem leitura (`fracao` nula), o trilho sai listrado com borda tracejada; o texto
 * "sem leitura" fica com quem chama, ao lado do nome — a barra nunca é o único
 * sinal.
 */
@Composable
fun BarraDeTemperatura(fracao: Float?, tom: TomDeSelo, modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    val forma = RoundedCornerShape(50)
    if (fracao == null) {
        val listra = cores.linha2
        val borda = cores.linhaForte
        Box(
            modifier.fillMaxWidth().height(10.dp).clip(forma).background(cores.papel)
                .drawBehind {
                    val passo = 12.dp.toPx()
                    var x = -size.height
                    while (x < size.width + size.height) {
                        drawLine(listra, Offset(x, size.height), Offset(x + size.height, 0f), strokeWidth = passo / 2)
                        x += passo
                    }
                    val meia = 0.5.dp.toPx()
                    drawRoundRect(
                        borda, topLeft = Offset(meia, meia), size = Size(size.width - 2 * meia, size.height - 2 * meia),
                        cornerRadius = CornerRadius(size.height / 2),
                        style = Stroke(width = 1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(6f, 4f)))
                    )
                }
                .clearAndSetSemantics { }
        )
        return
    }
    val (trilho, cheio) = when (tom) {
        TomDeSelo.CRITICO -> cores.criticoFundo to cores.coral
        TomDeSelo.ATENCAO -> cores.atencaoFundo to cores.ambar
        else -> cores.acentoFundo to cores.acento
    }
    Box(modifier.fillMaxWidth().height(10.dp).clip(forma).background(trilho).clearAndSetSemantics { }) {
        Box(Modifier.fillMaxWidth(fracao.coerceIn(0.04f, 1f)).fillMaxHeight().clip(forma).background(cheio))
    }
}

/**
 * Linha de pendência: fundo `papel2` (crítica em `criticoFundo`), bolinha da cor
 * do estado, título, detalhe e, à direita, o valor em mono ou um selo.
 *
 * Vai dentro de um cartão branco, como no mockup do celular.
 */
@Composable
fun LinhaDeEstado(
    titulo: String,
    tom: TomDeSelo,
    modifier: Modifier = Modifier,
    detalhe: String? = null,
    valor: String? = null,
    corDoTitulo: Color? = null,
    corDoValor: Color? = null,
    acessorio: (@Composable () -> Unit)? = null,
    aoTocar: (() -> Unit)? = null
) {
    val cores = LocalCores.current
    val critica = tom == TomDeSelo.CRITICO
    val forma = RoundedCornerShape(Medidas.raio2)
    Row(
        modifier.fillMaxWidth().clip(forma)
            .background(if (critica) cores.criticoFundo else cores.papel2)
            .then(if (aoTocar != null) Modifier.clickable(role = Role.Button, onClick = aoTocar) else Modifier)
            .heightIn(min = 64.dp).padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        BolinhaDeEstado(corDaBolinha(tom))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(titulo, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold, fontSize = 15.sp, lineHeight = 20.sp),
                color = corDoTitulo ?: cores.tinta, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (!detalhe.isNullOrBlank()) {
                Text(detalhe, style = MaterialTheme.typography.bodySmall,
                    color = if (critica) cores.tinta2 else cores.tinta3, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        if (valor != null) {
            Text(valor, style = MaterialTheme.typography.bodyLarge.copy(fontFamily = Monoespacada, fontWeight = FontWeight.SemiBold),
                color = corDoValor ?: if (critica) cores.critico else cores.tinta, maxLines = 1)
        }
        acessorio?.invoke()
    }
}

/**
 * Saudação grande do Início: o nome da pessoa em `acento`, com o sublinhado em
 * `ambar` — o "sozinho" da landing.
 *
 * O texto continua o mesmo de antes ("Boa tarde, Ana"); só a aparência mudou.
 */
@Composable
fun Saudacao(
    inicio: String,
    nome: String?,
    modifier: Modifier = Modifier,
    estilo: TextStyle = MaterialTheme.typography.displayMedium
) {
    val cores = LocalCores.current
    val temNome = !nome.isNullOrBlank()
    val texto = remember(inicio, nome, cores.acento) {
        buildAnnotatedString {
            append(inicio)
            if (temNome) {
                append(", ")
                withStyle(SpanStyle(color = cores.acento)) { append(nome.orEmpty()) }
            }
        }
    }
    val inicioDoNome = if (temNome) inicio.length + 2 else -1
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val sublinhado = cores.ambar
    Text(
        texto,
        modifier.drawBehind {
            val medida = layout ?: return@drawBehind
            if (inicioDoNome < 0 || inicioDoNome >= texto.length) return@drawBehind
            if (medida.layoutInput.text.text != texto.text) return@drawBehind
            val fim = texto.length
            val primeira = medida.getLineForOffset(inicioDoNome)
            val ultima = medida.getLineForOffset(fim - 1)
            val espessura = 5.dp.toPx()
            for (linha in primeira..ultima) {
                val de = if (linha == primeira) medida.getHorizontalPosition(inicioDoNome, true) else medida.getLineLeft(linha)
                val ate = if (linha == ultima) medida.getHorizontalPosition(fim, true) else medida.getLineRight(linha)
                drawRoundRect(
                    sublinhado,
                    topLeft = Offset(min(de, ate), medida.getLineBaseline(linha) + 3.dp.toPx()),
                    size = Size(abs(ate - de), espessura),
                    cornerRadius = CornerRadius(espessura / 2)
                )
            }
        },
        style = estilo,
        color = cores.tinta,
        onTextLayout = { layout = it }
    )
}
