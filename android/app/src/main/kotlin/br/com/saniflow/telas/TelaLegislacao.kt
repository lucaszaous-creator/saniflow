package br.com.saniflow.telas

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import br.com.saniflow.dados.CatalogoDeLegislacao
import br.com.saniflow.dados.FiltroDeEsfera
import br.com.saniflow.dados.FiltroDeSituacao
import br.com.saniflow.dados.Legislacao
import br.com.saniflow.dados.Norma
import br.com.saniflow.dados.SituacaoDaNorma
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Nota
import br.com.saniflow.design.PadraoVisual
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.LocalDate

/**
 * Legislação: o mesmo catálogo do portal, empacotado no app e lido sem rede
 * (docs/plano-ondas-1-4.md, item 8). Lista com busca e filtros; o detalhe abre
 * na mesma tela, e o voltar do sistema retorna à lista.
 */
@Composable
fun TelaLegislacao(aoVoltar: () -> Unit) {
    val contexto = LocalContext.current
    val leitura by produceState<Result<CatalogoDeLegislacao>?>(null) {
        value = withContext(Dispatchers.IO) { runCatching { Legislacao.ler(contexto.applicationContext) } }
    }
    var escolhida by rememberSaveable { mutableStateOf<String?>(null) }
    val catalogo = leitura?.getOrNull()
    val norma = catalogo?.normas?.firstOrNull { it.id == escolhida }
    BackHandler(enabled = norma != null) { escolhida = null }

    AreaResponsiva(larguraMaxima = 840.dp) {
        when {
            leitura == null -> {
                CabecalhoDeTela(titulo = "Legislação", aoVoltar = aoVoltar)
                EstadoVazio("Carregando a legislação", "Um instante.")
            }
            catalogo == null -> {
                CabecalhoDeTela(titulo = "Legislação", aoVoltar = aoVoltar)
                EstadoVazio("Não foi possível abrir a legislação", "Feche e abra a tela de novo. Se continuar, reinstale o app pela loja.")
            }
            norma != null -> DetalheDaNorma(catalogo, norma, aoVoltar = { escolhida = null })
            else -> ListaDeNormas(catalogo, aoVoltar = aoVoltar, aoAbrir = { escolhida = it })
        }
    }
}

private fun tomDe(situacao: SituacaoDaNorma) = when (situacao.chave) {
    SituacaoDaNorma.Chave.VIGENTE -> TomDeSelo.OK
    SituacaoDaNorma.Chave.MUDANCA -> TomDeSelo.ATENCAO
    SituacaoDaNorma.Chave.REVOGADA -> TomDeSelo.NEUTRO
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ListaDeNormas(catalogo: CatalogoDeLegislacao, aoVoltar: () -> Unit, aoAbrir: (String) -> Unit) {
    val cores = LocalCores.current
    val hoje = remember { LocalDate.now() }
    var busca by rememberSaveable { mutableStateOf("") }
    var esfera by rememberSaveable { mutableStateOf(FiltroDeEsfera.TODAS) }
    var tema by rememberSaveable { mutableStateOf<String?>(null) }
    var situacao by rememberSaveable { mutableStateOf(FiltroDeSituacao.TODAS) }
    val normas = remember(busca, esfera, tema, situacao) { Legislacao.filtrar(catalogo, busca, esfera, tema, situacao, hoje) }
    val mudancas = remember { Legislacao.proximasMudancas(catalogo, hoje) }
    val filtrando = busca.isNotBlank() || esfera != FiltroDeEsfera.TODAS || tema != null || situacao != FiltroDeSituacao.TODAS

    CabecalhoDeTela(titulo = "Legislação", subtitulo = "Situação conferida em ${Legislacao.dataBr(catalogo.conferidaEm)}", aoVoltar = aoVoltar)
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item { BuscaDaArea(busca, "Buscar norma ou assunto", aoMudar = { busca = it }) }
        item {
            FlowRow(Modifier.fillMaxWidth().padding(horizontal = PadraoVisual.margem, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                FiltroSuspenso("Esfera", esfera.rotulo, FiltroDeEsfera.entries.map { it.name to it.rotulo }) { esfera = FiltroDeEsfera.valueOf(it) }
                FiltroSuspenso("Tema", tema?.let(catalogo::nomeDoTema) ?: "Todos os temas",
                    listOf("" to "Todos os temas") + catalogo.temas.map { it.id to it.nome }) { tema = it.ifBlank { null } }
                FiltroSuspenso("Situação", situacao.rotulo, FiltroDeSituacao.entries.map { it.name to it.rotulo }) { situacao = FiltroDeSituacao.valueOf(it) }
            }
        }
        if (mudancas.isNotEmpty() && !filtrando) {
            item {
                Column(Modifier.fillMaxWidth().padding(horizontal = PadraoVisual.margem, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    SecaoDoInicio("Mudança programada", Modifier.semantics { heading() })
                    CartaoDoInicio {
                        mudancas.forEach { n ->
                            val data = Legislacao.dataBr(n.mudanca!!.data)
                            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio1)).clickable(role = Role.Button) { aoAbrir(n.id) }
                                .semantics(mergeDescendants = true) { contentDescription = "$data, ${n.sigla}: ${n.mudanca.texto} Abrir norma." }
                                .heightIn(min = 48.dp).padding(vertical = 4.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                                Text(data, style = MaterialTheme.typography.bodyMedium.copy(fontFamily = Monoespacada, fontWeight = FontWeight.SemiBold), color = cores.atencao)
                                Column(Modifier.weight(1f)) {
                                    Text(n.sigla + (n.uf?.let { " ($it)" } ?: ""), style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium), color = cores.tinta)
                                    Text(n.mudanca.texto, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                                }
                            }
                        }
                    }
                }
            }
        }
        item {
            Text(if (normas.size == 1) "1 norma" else "${normas.size} normas",
                Modifier.padding(horizontal = PadraoVisual.margem, vertical = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
        if (normas.isEmpty()) {
            item {
                EstadoVazio("Nenhuma norma encontrada", "Limpe a busca ou escolha outra esfera, tema ou situação.") {
                    BotaoSecundario("Limpar filtros") { busca = ""; esfera = FiltroDeEsfera.TODAS; tema = null; situacao = FiltroDeSituacao.TODAS }
                }
            }
        }
        items(normas, key = { it.first.id }) { (n, s) -> LinhaDeNorma(n, s) { aoAbrir(n.id) } }
        item {
            Text(catalogo.aviso, Modifier.padding(horizontal = PadraoVisual.margem, vertical = 16.dp),
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
    }
}

@Composable
private fun LinhaDeNorma(norma: Norma, situacao: SituacaoDaNorma, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    val forma = RoundedCornerShape(PadraoVisual.raioDoCartao)
    Row(
        Modifier.fillMaxWidth().padding(horizontal = PadraoVisual.margem, vertical = 5.dp).clip(forma).background(cores.papel)
            .border(1.dp, cores.linha, forma).clickable(role = Role.Button, onClick = aoTocar)
            .semantics(mergeDescendants = true) { contentDescription = "${norma.sigla}, ${situacao.rotulo}. ${norma.titulo}. ${norma.lugar}" }
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(norma.sigla, style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
            Text(norma.titulo, style = MaterialTheme.typography.bodySmall, color = cores.tinta2, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Selo(situacao.rotulo, tomDe(situacao))
                Text(Legislacao.ESFERAS[norma.esfera] + (norma.uf?.let { " · $it" } ?: ""),
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Spacer(Modifier.width(8.dp))
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = cores.tinta4, modifier = Modifier.size(20.dp))
    }
}

/** Filtro compacto que abre uma lista: três cabem numa linha do telefone sem empurrar a lista para baixo. */
@Composable
private fun FiltroSuspenso(rotulo: String, valor: String, opcoes: List<Pair<String, String>>, aoEscolher: (String) -> Unit) {
    val cores = LocalCores.current
    var aberto by remember { mutableStateOf(false) }
    val forma = RoundedCornerShape(PadraoVisual.raioDoCampo)
    Box {
        Row(
            Modifier.heightIn(min = PadraoVisual.alvoDeToque).clip(forma).background(cores.papel).border(1.dp, cores.linhaForte, forma)
                .clickable(role = Role.DropdownList) { aberto = true }
                .semantics(mergeDescendants = true) { contentDescription = "$rotulo: $valor" }
                .padding(start = 14.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(valor, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta, maxLines = 1)
            Icon(Icons.Filled.ArrowDropDown, contentDescription = null, tint = cores.tinta3)
        }
        DropdownMenu(expanded = aberto, onDismissRequest = { aberto = false }) {
            opcoes.forEach { (id, nome) ->
                DropdownMenuItem(text = { Text(nome) }, onClick = { aberto = false; aoEscolher(id) })
            }
        }
    }
}

@Composable
private fun DetalheDaNorma(catalogo: CatalogoDeLegislacao, norma: Norma, aoVoltar: () -> Unit) {
    val cores = LocalCores.current
    val abrirLink = LocalUriHandler.current
    var falhaDoLink by remember { mutableStateOf(false) }
    val situacao = remember(norma) { Legislacao.situacaoEm(norma, LocalDate.now()) }
    val modulos = norma.modulos.mapNotNull { Legislacao.MODULOS[it] }

    CabecalhoDeTela(titulo = norma.sigla, subtitulo = norma.lugar, aoVoltar = aoVoltar)
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = PadraoVisual.margem, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text(norma.titulo, style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
        Selo(situacao.rotulo, tomDe(situacao))
        if (situacao.chave == SituacaoDaNorma.Chave.MUDANCA && norma.mudanca != null) {
            Nota("${Legislacao.dataBr(norma.mudanca.data)}: ${norma.mudanca.texto}", tom = TomDeSelo.ATENCAO)
        }
        Text(norma.resumo, style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
        DetalheDaArea("Para quem", norma.paraQuem)
        if (norma.alteradaPor.isNotEmpty()) DetalheDaArea("Alterada por", norma.alteradaPor.joinToString(", "))
        norma.substituidaPor?.let { DetalheDaArea("Substituída por", it) }
        norma.revogadaPor?.let { DetalheDaArea("Revogada por", it) }

        TituloDoDetalhe("O que exige na prática")
        norma.pontosChave.forEach { ponto ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("•", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                Text(ponto.texto + (ponto.referencia?.let { " ($it)" } ?: ""), style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
            }
        }
        if (modulos.isNotEmpty()) {
            TituloDoDetalhe("Onde o Bopra ajuda")
            Text(modulos.joinToString(" · "), style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
        }
        norma.conferir?.let { Nota("A conferir: $it") }
        norma.observacao?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }

        TituloDoDetalhe("Texto oficial")
        if (falhaDoLink) Nota("Não há navegador para abrir o link neste aparelho.", tom = TomDeSelo.CRITICO)
        norma.fontes.forEach { fonte ->
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio1))
                    .clickable(role = Role.Button) { falhaDoLink = runCatching { abrirLink.openUri(fonte.url) }.isFailure }
                    .semantics(mergeDescendants = true) { contentDescription = "${fonte.rotulo}. Abre no navegador." }
                    .heightIn(min = PadraoVisual.alvoDeToque).padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(fonte.rotulo, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium), color = cores.acento)
                Icon(Icons.AutoMirrored.Outlined.OpenInNew, contentDescription = null, tint = cores.acento, modifier = Modifier.size(18.dp))
            }
        }
        Text("Situação conferida em ${Legislacao.dataBr(norma.conferidaEm)}. ${catalogo.aviso}",
            style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        Spacer(Modifier.height(16.dp))
    }
}

@Composable
private fun TituloDoDetalhe(texto: String) {
    Text(texto, Modifier.padding(top = 6.dp).semantics { heading() },
        style = MaterialTheme.typography.titleLarge, color = LocalCores.current.tinta)
}
