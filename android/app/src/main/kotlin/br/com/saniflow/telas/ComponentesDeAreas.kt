package br.com.saniflow.telas

import br.com.saniflow.design.Medidas
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.PersonOutline
import androidx.compose.material.icons.outlined.RestaurantMenu
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material.icons.outlined.Thermostat
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import br.com.saniflow.design.sobreAcento
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.sp
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.PadraoVisual

private val LocalLarguraDaArea = staticCompositionLocalOf { 360.dp }
private val LocalRegistroEmGrupo = staticCompositionLocalOf { false }

/** Limita o corpo, sem confundir largura física em pixels com espaço Compose em dp. */
@Composable
internal fun AreaResponsiva(larguraMaxima: Dp = 1120.dp, conteudo: @Composable ColumnScope.() -> Unit) {
    BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        val largura = maxWidth.coerceAtMost(larguraMaxima)
        CompositionLocalProvider(LocalLarguraDaArea provides largura) {
            Column(Modifier.widthIn(max = larguraMaxima).fillMaxSize(), content = conteudo)
        }
    }
}

@Composable
internal fun colunasDaArea(): Int = if (LocalLarguraDaArea.current >= 840.dp) 2 else 1

/** Dois painéis relacionados compartilham a altura em tablet; leitura linear no telefone. */
@Composable
internal fun DuasColunasDaArea(
    mostrarApoioNoCompacto: Boolean = true,
    principal: @Composable () -> Unit,
    apoio: @Composable () -> Unit
) {
    if (colunasDaArea() == 2) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f)) { principal() }
            Column(Modifier.weight(1f)) { apoio() }
        }
    } else {
        Column { principal(); if (mostrarApoioNoCompacto) apoio() }
    }
}

/** Uma única lista vertical virtualizada; formulários expandidos acompanham seu registro. */
internal fun <T> LazyListScope.registrosEmColunas(
    registros: List<T>, colunas: Int, key: (T) -> String, agruparNoCompacto: Boolean = true,
    conteudo: @Composable (T) -> Unit
) {
    items(registros.chunked(colunas), key = { linha -> linha.joinToString("|") { key(it) } }) { linha ->
        val agrupado = colunas == 1 && agruparNoCompacto
        val primeiro = key(linha.first()) == key(registros.first())
        val ultimo = key(linha.last()) == key(registros.last())
        val cores = LocalCores.current
        Column(Modifier.fillMaxWidth().then(if (agrupado) Modifier.padding(horizontal = PadraoVisual.margem)
            .clip(RoundedCornerShape(topStart = if (primeiro) PadraoVisual.raioDoGrupo else 0.dp,
                topEnd = if (primeiro) PadraoVisual.raioDoGrupo else 0.dp, bottomStart = if (ultimo) PadraoVisual.raioDoGrupo else 0.dp,
                bottomEnd = if (ultimo) PadraoVisual.raioDoGrupo else 0.dp)).background(cores.papel)
            .bordaDoGrupo(primeiro, ultimo, cores.linha) else Modifier)) {
            CompositionLocalProvider(LocalRegistroEmGrupo provides agrupado) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                    linha.forEach { registro -> Box(Modifier.weight(1f)) { conteudo(registro) } }
                    repeat(colunas - linha.size) { Spacer(Modifier.weight(1f)) }
                }
            }
            if (agrupado && !ultimo) Box(Modifier.fillMaxWidth().padding(start = 66.dp, end = 14.dp)
                .heightIn(min = 1.dp).background(cores.linha2))
        }
    }
}

/**
 * Borda `linha` do cartão agrupado, desenhada em pedaços.
 *
 * Cada registro do grupo é um item da lista; uma `border` em cada um riscaria
 * uma linha entre todos. O contorno arredondado é desenhado como se o cartão
 * continuasse acima e abaixo, e o recorte do próprio item corta o que sobra:
 * o primeiro fica com o topo, o último com a base e os do meio só com as laterais.
 */
private fun Modifier.bordaDoGrupo(primeiro: Boolean, ultimo: Boolean, cor: Color): Modifier = drawWithContent {
    drawContent()
    val espessura = 1.dp.toPx()
    val raio = PadraoVisual.raioDoGrupo.toPx()
    val topo = if (primeiro) espessura / 2 else -raio * 2
    val base = if (ultimo) size.height - espessura / 2 else size.height + raio * 2
    drawRoundRect(cor, topLeft = Offset(espessura / 2, topo), size = Size(size.width - espessura, base - topo),
        cornerRadius = CornerRadius(raio), style = Stroke(espessura))
}

internal enum class IconeDaArea(val imagem: ImageVector) {
    PRAZOS(Icons.Outlined.Schedule), TEMPERATURA(Icons.Outlined.Thermostat),
    VISITA(Icons.Outlined.Checklist), AGENDA(Icons.Outlined.CalendarMonth),
    DOCUMENTO(Icons.Outlined.Description), EQUIPE(Icons.Outlined.PersonOutline),
    PRODUTO(Icons.Outlined.Inventory2), INSUMO(Icons.Outlined.RestaurantMenu),
    FICHA(Icons.Outlined.RestaurantMenu), ACAO(Icons.Outlined.TaskAlt), HISTORICO(Icons.Outlined.History)
}

/** Seções editoriais pequenas: o dado principal aparece antes da explicação. */
@Composable
internal fun SecaoDaArea(titulo: String, modifier: Modifier = Modifier, detalhe: String? = null,
    acao: Pair<String, () -> Unit>? = null) {
    val cores = LocalCores.current
    // Mais ar antes do título que depois: a seção abre um grupo novo e fica
    // colada ao que ela apresenta, o mesmo ritmo em todas as áreas.
    // Com link, a linha do título já cresce para o alvo de 48dp; sem os 3dp
    // a dica fica à mesma distância do título que nas seções sem link.
    Column(modifier.fillMaxWidth().padding(start = PadraoVisual.margem, end = PadraoVisual.margem, top = if (acao != null) 12.dp else 20.dp, bottom = 8.dp),
        verticalArrangement = Arrangement.spacedBy(if (acao != null) 0.dp else 3.dp)) {
        // O link divide a linha com o título, não com o bloco: fica na altura dele.
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(titulo, Modifier.weight(1f), style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
            // Ação secundária da seção como link, para não virar um segundo botão grande.
            acao?.let { (rotulo, aoTocar) -> LinkDaArea(rotulo, Modifier.padding(start = 12.dp), aoTocar) }
        }
        detalhe?.let { Text(it, if (acao != null) Modifier.offset(y = (-6).dp) else Modifier, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
    }
}

/**
 * Ação secundária em texto azul, com alvo de 48dp. Fica ao lado do título da
 * seção ou embaixo da ação principal: dois botões grandes empilhados disputam
 * a atenção e deixam a tela sem uma ação clara.
 */
@Composable
internal fun LinkDaArea(texto: String, modifier: Modifier = Modifier, aoTocar: () -> Unit) {
    Text(texto, modifier.clip(RoundedCornerShape(Medidas.raio1)).clickable(role = Role.Button, onClick = aoTocar)
        .heightIn(min = 48.dp).wrapContentHeight(Alignment.CenterVertically),
        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold), color = LocalCores.current.acento)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun <T> ChipsDaArea(opcoes: List<T>, escolhida: T, rotulo: (T) -> String, aoEscolher: (T) -> Unit,
    modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    // Pílulas: a escolhida em `acento` cheio com texto branco, as outras brancas
    // com a borda `linhaForte` — o menu e os filtros do padrão da landing.
    val frenteEscolhida = cores.sobreAcento
    // Quebram em linhas em vez de sair pela borda: com letra grande, os prazos de
    // Validades ficavam cortados no canto da tela.
    FlowRow(modifier.fillMaxWidth().padding(horizontal = PadraoVisual.margem),
        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        opcoes.forEach { opcao ->
            val escolhidaAgora = opcao == escolhida
            FilterChip(selected = escolhidaAgora, onClick = { aoEscolher(opcao) },
                label = { Text(rotulo(opcao), style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold)) },
                leadingIcon = if (escolhidaAgora) { {
                    Icon(Icons.Outlined.Check, contentDescription = null, modifier = Modifier.size(18.dp))
                } } else null,
                shape = CircleShape,
                colors = FilterChipDefaults.filterChipColors(
                    containerColor = cores.papel, labelColor = cores.tinta2, iconColor = cores.tinta2,
                    selectedContainerColor = cores.acento, selectedLabelColor = frenteEscolhida,
                    selectedLeadingIconColor = frenteEscolhida
                ),
                border = FilterChipDefaults.filterChipBorder(
                    enabled = true, selected = escolhidaAgora,
                    borderColor = cores.linhaForte, selectedBorderColor = cores.acento
                ),
                modifier = Modifier.heightIn(min = PadraoVisual.alvoDeToque))
        }
    }
}

@Composable
internal fun IndicadoresDaArea(indicadores: List<Pair<String, String>>) {
    val cores = LocalCores.current
    // Indicadores em grade de dois: cartão branco, rótulo e número grande em Bricolage.
    // Altura do mais alto: um rótulo de duas linhas ("Lotes baixados") não deixa
    // um cartão maior que o vizinho, e o número fica na mesma linha em todos.
    Row(Modifier.widthIn(max = 600.dp).fillMaxWidth().height(IntrinsicSize.Max).padding(horizontal = PadraoVisual.margem, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        indicadores.forEach { (valor, rotulo) ->
            Column(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel)
                .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3))
                .semantics(mergeDescendants = true) { contentDescription = "$rotulo: $valor" }.padding(16.dp),
                verticalArrangement = Arrangement.SpaceBetween) {
                Text(rotulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
                Text(valor, style = MaterialTheme.typography.displayMedium.copy(fontSize = 36.sp, lineHeight = 38.sp), color = cores.tinta,
                    maxLines = 1)
            }
        }
    }
}

@Composable
internal fun BlocoDaArea(modifier: Modifier = Modifier, espacoInterno: Dp = 20.dp, conteudo: @Composable ColumnScope.() -> Unit) {
    val cores = LocalCores.current
    Column(modifier.fillMaxWidth().padding(horizontal = PadraoVisual.margem, vertical = 6.dp)
        .clip(RoundedCornerShape(PadraoVisual.raioDoCartao)).background(cores.papel)
        .border(1.dp, cores.linha, RoundedCornerShape(PadraoVisual.raioDoCartao)).padding(espacoInterno),
        verticalArrangement = Arrangement.spacedBy(12.dp), content = conteudo)
}

@Composable
internal fun CartaoDeRegistro(
    titulo: String, detalhe: String? = null, modifier: Modifier = Modifier,
    marcador: Color? = null, selo: (@Composable () -> Unit)? = null,
    icone: IconeDaArea = IconeDaArea.PRODUTO, aoTocar: (() -> Unit)? = null,
    rodape: (@Composable () -> Unit)? = null
) {
    val cores = LocalCores.current
    val agrupado = LocalRegistroEmGrupo.current
    val statusNaDireita = LocalLarguraDaArea.current >= 400.dp
    val forma = RoundedCornerShape(PadraoVisual.raioDoCartao)
    Row(modifier.fillMaxWidth().then(if (agrupado) Modifier else Modifier.padding(horizontal = PadraoVisual.margem, vertical = 5.dp)
        .clip(forma).background(cores.papel).border(1.dp, cores.linha, forma))
        .then(if (aoTocar != null) Modifier.clickable(role = Role.Button, onClick = aoTocar)
            else Modifier.semantics(mergeDescendants = true) { })
        .heightIn(min = 72.dp).padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        // Quadro de ícone de 40dp com o fundo claro da cor do estado.
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(Medidas.raio1)).background(marcador?.copy(alpha = 0.12f) ?: cores.acentoFundo), contentAlignment = Alignment.Center) {
            Icon(icone.imagem, contentDescription = null, tint = marcador ?: cores.acento, modifier = Modifier.size(PadraoVisual.icone))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            // O selo divide a linha com o título, não com o bloco inteiro: o
            // detalhe e o rodapé usam a largura toda e não quebram por causa dele.
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                // O nome cresce em linhas, sem reticências: é por ele que se acha o registro.
                Text(titulo, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium.copy(fontSize = 16.sp, fontWeight = FontWeight.SemiBold),
                    color = cores.tinta)
                if (statusNaDireita) selo?.invoke()
            }
            if (!detalhe.isNullOrBlank()) Text(detalhe, style = MaterialTheme.typography.bodySmall.copy(fontSize = PadraoVisual.textoPrincipal),
                color = cores.tinta3, maxLines = 3, overflow = TextOverflow.Ellipsis)
            if (!statusNaDireita) selo?.invoke()
            rodape?.invoke()
        }
        if (aoTocar != null) Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null,
            tint = cores.tinta4, modifier = Modifier.size(20.dp))
    }
}

@Composable
internal fun EstadoDaArea(titulo: String, detalhe: String, modifier: Modifier = Modifier,
    icone: IconeDaArea = IconeDaArea.DOCUMENTO, acao: (@Composable () -> Unit)? = null) {
    BlocoDaArea(modifier.widthIn(max = 680.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
            Box(Modifier.size(40.dp).clip(RoundedCornerShape(Medidas.raio1)).background(LocalCores.current.acentoFundo),
                contentAlignment = Alignment.Center) {
                Icon(icone.imagem, null, tint = LocalCores.current.acento, modifier = Modifier.size(PadraoVisual.icone))
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(titulo, style = MaterialTheme.typography.titleLarge, color = LocalCores.current.tinta)
                Text(detalhe, style = MaterialTheme.typography.bodySmall, color = LocalCores.current.tinta3)
            }
        }
        acao?.invoke()
    }
}

@Composable
internal fun DetalheDaArea(rotulo: String, valor: String?, modifier: Modifier = Modifier, corDoValor: Color? = null) {
    Column(modifier.padding(vertical = 3.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(rotulo, style = MaterialTheme.typography.labelMedium, color = LocalCores.current.tinta3)
        Text(valor.orEmpty().ifBlank { "Não informado" }, style = MaterialTheme.typography.bodyMedium,
            color = corDoValor ?: LocalCores.current.tinta, fontWeight = FontWeight.Medium)
    }
}

@Composable
internal fun BuscaDaArea(valor: String, dica: String, aoMudar: (String) -> Unit) {
    val cores = LocalCores.current
    OutlinedTextField(value = valor, onValueChange = aoMudar, singleLine = true,
        textStyle = MaterialTheme.typography.bodyMedium.copy(fontSize = PadraoVisual.textoPrincipal),
        placeholder = { Text(dica, style = MaterialTheme.typography.bodyMedium.copy(fontSize = PadraoVisual.textoPrincipal)) },
        leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null, modifier = Modifier.size(PadraoVisual.icone)) },
        trailingIcon = if (valor.isNotEmpty()) { {
            IconButton(onClick = { aoMudar("") }) {
                Icon(Icons.Outlined.Close, contentDescription = "Limpar busca", modifier = Modifier.size(PadraoVisual.icone))
            }
        } } else null,
        shape = RoundedCornerShape(PadraoVisual.raioDoCampo),
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = cores.papel, unfocusedContainerColor = cores.papel,
            focusedBorderColor = cores.acento, unfocusedBorderColor = cores.linhaForte,
            focusedTextColor = cores.tinta, unfocusedTextColor = cores.tinta, cursorColor = cores.acento
        ),
        modifier = Modifier.widthIn(max = 600.dp).fillMaxWidth().padding(horizontal = PadraoVisual.margem, vertical = 8.dp))
}
