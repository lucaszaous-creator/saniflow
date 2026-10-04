package br.com.saniflow.telas

import androidx.compose.foundation.background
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
                bottomEnd = if (ultimo) PadraoVisual.raioDoGrupo else 0.dp)).background(cores.papel) else Modifier)) {
            CompositionLocalProvider(LocalRegistroEmGrupo provides agrupado) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                    linha.forEach { registro -> Box(Modifier.weight(1f)) { conteudo(registro) } }
                    repeat(colunas - linha.size) { Spacer(Modifier.weight(1f)) }
                }
            }
            if (agrupado && !ultimo) Box(Modifier.fillMaxWidth().padding(start = 62.dp, end = 14.dp)
                .heightIn(min = 1.dp).background(cores.linha2))
        }
    }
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
internal fun SecaoDaArea(titulo: String, modifier: Modifier = Modifier, detalhe: String? = null) {
    val cores = LocalCores.current
    Column(modifier.fillMaxWidth().padding(horizontal = PadraoVisual.margem, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(titulo, style = MaterialTheme.typography.titleMedium.copy(fontSize = 18.sp), color = cores.tinta)
        detalhe?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
    }
}

@Composable
internal fun <T> ChipsDaArea(opcoes: List<T>, escolhida: T, rotulo: (T) -> String, aoEscolher: (T) -> Unit,
    modifier: Modifier = Modifier) {
    LazyRow(modifier, contentPadding = PaddingValues(horizontal = PadraoVisual.margem), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(opcoes) { opcao ->
            FilterChip(selected = opcao == escolhida, onClick = { aoEscolher(opcao) },
                label = { Text(rotulo(opcao), style = MaterialTheme.typography.labelMedium) },
                leadingIcon = if (opcao == escolhida) { {
                    Icon(Icons.Outlined.Check, contentDescription = null, modifier = Modifier.size(18.dp))
                } } else null,
                modifier = Modifier.heightIn(min = PadraoVisual.alvoDeToque))
        }
    }
}

@Composable
internal fun IndicadoresDaArea(indicadores: List<Pair<String, String>>) {
    val cores = LocalCores.current
    Row(Modifier.widthIn(max = 600.dp).fillMaxWidth().padding(horizontal = PadraoVisual.margem, vertical = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        indicadores.forEach { (valor, rotulo) ->
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(valor, style = MaterialTheme.typography.titleLarge.copy(fontSize = 24.sp), color = cores.tinta)
                Text(rotulo, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
        }
    }
}

@Composable
internal fun BlocoDaArea(modifier: Modifier = Modifier, espacoInterno: Dp = 16.dp, conteudo: @Composable ColumnScope.() -> Unit) {
    val cores = LocalCores.current
    Column(modifier.fillMaxWidth().padding(horizontal = PadraoVisual.margem, vertical = 6.dp)
        .clip(RoundedCornerShape(PadraoVisual.raioDoCartao)).background(cores.papel).padding(espacoInterno),
        verticalArrangement = Arrangement.spacedBy(12.dp), content = conteudo)
}

@Composable
internal fun CartaoDeRegistro(
    titulo: String, detalhe: String? = null, modifier: Modifier = Modifier,
    marcador: Color? = null, selo: (@Composable () -> Unit)? = null,
    icone: IconeDaArea = IconeDaArea.PRODUTO, aoTocar: (() -> Unit)? = null
) {
    val cores = LocalCores.current
    val agrupado = LocalRegistroEmGrupo.current
    val statusNaDireita = LocalLarguraDaArea.current >= 400.dp
    Row(modifier.fillMaxWidth().then(if (agrupado) Modifier else Modifier.padding(horizontal = PadraoVisual.margem, vertical = 5.dp)
        .clip(RoundedCornerShape(PadraoVisual.raioDoCartao)).background(cores.papel))
        .then(if (aoTocar != null) Modifier.clickable(role = Role.Button, onClick = aoTocar) else Modifier)
        .heightIn(min = 72.dp).padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.size(36.dp).clip(CircleShape).background(marcador?.copy(alpha = 0.08f) ?: cores.acentoFundo), contentAlignment = Alignment.Center) {
            Icon(icone.imagem, contentDescription = null, tint = marcador ?: cores.acento, modifier = Modifier.size(PadraoVisual.icone))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(titulo, style = MaterialTheme.typography.titleMedium.copy(fontSize = 16.sp), color = cores.tinta,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (!detalhe.isNullOrBlank()) Text(detalhe, style = MaterialTheme.typography.bodySmall.copy(fontSize = PadraoVisual.textoPrincipal),
                color = cores.tinta3, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (!statusNaDireita) selo?.invoke()
        }
        if (statusNaDireita) selo?.invoke()
        if (aoTocar != null) Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null,
            tint = cores.tinta4, modifier = Modifier.size(20.dp))
    }
}

@Composable
internal fun EstadoDaArea(titulo: String, detalhe: String, modifier: Modifier = Modifier,
    icone: IconeDaArea = IconeDaArea.DOCUMENTO, acao: (@Composable () -> Unit)? = null) {
    BlocoDaArea(modifier.widthIn(max = 680.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
            Icon(icone.imagem, null, tint = LocalCores.current.tinta4, modifier = Modifier.size(24.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(titulo, style = MaterialTheme.typography.titleMedium, color = LocalCores.current.tinta)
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
        leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = "Buscar", modifier = Modifier.size(PadraoVisual.icone)) },
        trailingIcon = if (valor.isNotEmpty()) { {
            IconButton(onClick = { aoMudar("") }) {
                Icon(Icons.Outlined.Close, contentDescription = "Limpar busca", modifier = Modifier.size(PadraoVisual.icone))
            }
        } } else null,
        shape = RoundedCornerShape(PadraoVisual.raioDoCampo),
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = cores.papel2, unfocusedContainerColor = cores.papel2,
            focusedBorderColor = cores.acento, unfocusedBorderColor = cores.linha2,
            focusedTextColor = cores.tinta, unfocusedTextColor = cores.tinta, cursorColor = cores.acento
        ),
        modifier = Modifier.widthIn(max = 600.dp).fillMaxWidth().padding(horizontal = PadraoVisual.margem, vertical = 8.dp))
}
