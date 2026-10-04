package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Assignment
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.RestaurantMenu
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.Thermostat
import androidx.compose.material.icons.outlined.TrendingDown
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material.icons.outlined.NotificationsNone
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.relatorio.AcaoPendente
import br.com.saniflow.core.relatorio.HorizonteDaAcao
import br.com.saniflow.core.relatorio.ResumoDaUnidade
import br.com.saniflow.core.relatorio.SituacaoDaUnidade
import br.com.saniflow.core.relatorio.TipoDeAcao
import br.com.saniflow.core.sync.FilaDeSaida
import br.com.saniflow.dados.Sessao
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.EntradaSuave
import br.com.saniflow.design.MarcaSaniflow
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.sync.paraDominio
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

class ModeloDeInicio(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val carregando: Boolean = true,
        val nomeDaUnidade: String = "",
        val resumo: ResumoDaUnidade? = null,
        val sincronizacao: String = "",
        val temPendencia: Boolean = false
    )

    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()

    val sessao: StateFlow<Sessao.Estado?> = aplicacao.sessao.estado
        .map { it }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    init {
        viewModelScope.launch {
            combine(
                aplicacao.sessao.estado,
                aplicacao.banco.sincronizacaoDao().observarPendentes()
            ) { sessao, pendentes -> sessao to pendentes }
                .collect { (sessao, pendentes) ->
                    val unidade = sessao.unidadeAtual
                    val estadoDaFila = FilaDeSaida.estado(
                        pendentes.map { it.paraDominio() },
                        sessao.ultimaSincronizacao
                    )

                    interno.value = Estado(
                        carregando = false,
                        nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                        resumo = unidade?.let {
                            aplicacao.repositorioDeCadastro.resumoDaUnidade(
                                unidadeId = it,
                                nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                                agora = LocalDateTime.now()
                            )
                        },
                        sincronizacao = estadoDaFila.rotulo(Instant.now()),
                        temPendencia = !estadoDaFila.emDia
                    )
                }
        }
    }

    fun atualizar() {
        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch
            val resumo = aplicacao.repositorioDeCadastro.resumoDaUnidade(
                unidade, sessao.nomeDaUnidadeAtual, LocalDateTime.now()
            )
            val atual = aplicacao.estadoDaSessao()
            if (atual.unidadeAtual != unidade || atual.profissionalId != sessao.profissionalId) return@launch
            interno.value = interno.value.copy(carregando = false,
                nomeDaUnidade = atual.nomeDaUnidadeAtual, resumo = resumo)
        }
    }
}

/** Dashboard operacional: prioridade, atalhos e registros derivados do banco local. */
@Composable
fun TelaInicio(
    aoAbrirValidades: () -> Unit,
    aoAbrirTemperaturas: () -> Unit,
    aoRegistrarLote: () -> Unit,
    aoAbrirAgenda: () -> Unit,
    aoAbrirFichas: () -> Unit,
    aoAbrirProdutos: () -> Unit,
    aoAbrirDocumentos: () -> Unit,
    aoAbrirEquipe: () -> Unit,
    aoAbrirPerdas: () -> Unit,
    aoAbrirPlanoDeAcao: () -> Unit,
    aoAbrirConta: () -> Unit,
    aoTrocarUnidade: () -> Unit,
    aoAbrirLote: (Id) -> Unit,
    somenteLeitura: Boolean = false
) {
    val modelo: ModeloDeInicio = lembrarModelo { ModeloDeInicio(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val sessao by modelo.sessao.collectAsStateWithLifecycle()
    val contexto = LocalContext.current
    val preferencias = remember { contexto.getSharedPreferences("apresentacao", android.content.Context.MODE_PRIVATE) }
    var apresentar by remember { mutableStateOf(false) }
    val chaveDeApresentacao = sessao?.profissionalId?.valor?.let { "vista-$it" }
    LaunchedEffect(chaveDeApresentacao, sessao?.emDemonstracao) {
        apresentar = chaveDeApresentacao != null && sessao?.emDemonstracao == false &&
            !preferencias.getBoolean(chaveDeApresentacao, false)
    }
    if (apresentar) ApresentacaoDoApp {
        chaveDeApresentacao?.let { preferencias.edit().putBoolean(it, true).apply() }
        apresentar = false
    }
    var mostrandoPendencias by remember { mutableStateOf(false) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { modelo.atualizar() }
    if (mostrandoPendencias) PendenciasDeSincronizacao { mostrandoPendencias = false }

    val acoes = estado.resumo?.acoes.orEmpty().filter { it.tipo != TipoDeAcao.IMPRIMIR }
    fun abrirAcao(acao: AcaoPendente) {
        when (acao.tipo) {
            TipoDeAcao.DESCARTAR -> aoAbrirLote(acao.referencia)
            TipoDeAcao.MEDIR, TipoDeAcao.ACAO_CORRETIVA -> aoAbrirTemperaturas()
            TipoDeAcao.DOCUMENTO -> aoAbrirDocumentos()
            TipoDeAcao.PLANO_DE_ACAO -> aoAbrirPlanoDeAcao()
            TipoDeAcao.VISITA -> aoAbrirAgenda()
            TipoDeAcao.IMPRIMIR -> Unit
        }
    }
    val iniciais = sessao?.nome.orEmpty().split(' ').filter { it.isNotBlank() }.take(2)
        .map { it.first().uppercaseChar() }.joinToString("").ifEmpty { "SF" }
    BoxWithConstraints(Modifier.fillMaxSize()) {
    if (maxWidth >= 840.dp) {
        InicioAmplo(estado, acoes, iniciais, somenteLeitura, aoAbrirConta, aoTrocarUnidade,
            aoRegistrarLote, aoAbrirValidades, aoAbrirTemperaturas, ::abrirAcao,
            listOf(
                AtalhoDoInicio("Agenda e roteiro", "Próximas visitas", Icons.Outlined.Event, aoAbrirAgenda),
                AtalhoDoInicio("Fichas técnicas", "Receitas e custos", Icons.Outlined.RestaurantMenu, aoAbrirFichas),
                AtalhoDoInicio("Produtos", "Seu catálogo", Icons.Outlined.Inventory2, aoAbrirProdutos),
                AtalhoDoInicio("Documentos", "Pasta da unidade", Icons.Outlined.Description, aoAbrirDocumentos),
                AtalhoDoInicio("Relatório de perdas", "Baixas do período", Icons.Outlined.TrendingDown, aoAbrirPerdas),
                AtalhoDoInicio("Ações corretivas", "Responsáveis e prazos", Icons.Outlined.Assignment, aoAbrirPlanoDeAcao),
                AtalhoDoInicio("Equipe e carteira", "Pessoas e acessos", Icons.Outlined.Groups, aoAbrirEquipe)
            ), aoVerSincronizacao = { mostrandoPendencias = true }, aoConhecerApp = { apresentar = true })
    } else {
        InicioCompacto(estado, acoes, iniciais, sessao?.nome.orEmpty(), somenteLeitura,
            aoAbrirConta, aoTrocarUnidade, aoRegistrarLote, aoAbrirValidades, aoAbrirTemperaturas,
            ::abrirAcao, listOf(
                AtalhoDoInicio("Agenda e roteiro", "Próximas visitas", Icons.Outlined.Event, aoAbrirAgenda),
                AtalhoDoInicio("Fichas técnicas", "Receitas e custos", Icons.Outlined.RestaurantMenu, aoAbrirFichas),
                AtalhoDoInicio("Produtos", "Seu catálogo", Icons.Outlined.Inventory2, aoAbrirProdutos),
                AtalhoDoInicio("Documentos", "Pasta da unidade", Icons.Outlined.Description, aoAbrirDocumentos),
                AtalhoDoInicio("Relatório de perdas", "Baixas do período", Icons.Outlined.TrendingDown, aoAbrirPerdas),
                AtalhoDoInicio("Ações corretivas", "Responsáveis e prazos", Icons.Outlined.Assignment, aoAbrirPlanoDeAcao),
                AtalhoDoInicio("Equipe e carteira", "Pessoas e acessos", Icons.Outlined.Groups, aoAbrirEquipe)
            ), aoVerSincronizacao = { mostrandoPendencias = true }, aoConhecerApp = { apresentar = true })
    }
    }
}

@Composable
private fun InicioCompacto(
    estado: ModeloDeInicio.Estado, acoes: List<AcaoPendente>, iniciais: String, nome: String,
    somenteLeitura: Boolean, aoAbrirConta: () -> Unit, aoTrocarUnidade: () -> Unit,
    aoRegistrarLote: () -> Unit, aoAbrirValidades: () -> Unit, aoAbrirTemperaturas: () -> Unit,
    aoAbrirAcao: (AcaoPendente) -> Unit, modulos: List<AtalhoDoInicio>,
    aoVerSincronizacao: () -> Unit, aoConhecerApp: () -> Unit
) {
    val cores = LocalCores.current
    var todos by remember { mutableStateOf(false) }
    var todasPrioridades by remember { mutableStateOf(false) }
    val saudacao = when (java.time.LocalTime.now().hour) { in 5..11 -> "Bom dia"; in 12..17 -> "Boa tarde"; else -> "Boa noite" }
    LazyColumn(Modifier.fillMaxSize().background(cores.papel2).windowInsetsPadding(WindowInsets.statusBars),
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item {
            EntradaSuave(ordem = 0) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(42.dp).clip(CircleShape).background(cores.acentoFundo)
                    .clickable(role = Role.Button, onClick = aoAbrirConta).semantics { contentDescription = "Minha conta" },
                    contentAlignment = Alignment.Center) {
                    Text(iniciais, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.acento)
                }
                Column(Modifier.weight(1f).padding(start = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(if (nome.isBlank()) saudacao else "$saudacao, ${nome.substringBefore(' ')}",
                        style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Row {
                        Text("Visão geral", style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = cores.tinta3)
                        Text(" · ${LocalDate.now().format(DateTimeFormatter.ofPattern("d MMM", Locale("pt", "BR")))}",
                            style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = cores.tinta3)
                    }
                }
                IconButton(onClick = aoConhecerApp) { Icon(Icons.Outlined.HelpOutline, "Conhecer o app", tint = cores.tinta3, modifier = Modifier.size(21.dp)) }
                IconButton(onClick = aoVerSincronizacao) {
                    Icon(Icons.Outlined.NotificationsNone, "Ver pendências de sincronização", tint = if (estado.temPendencia) cores.atencao else cores.tinta3,
                        modifier = Modifier.size(21.dp))
                }
            }

            }
        }
        item {
            EntradaSuave(ordem = 1) {
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                .clickable(role = Role.Button, onClick = aoTrocarUnidade).padding(vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MarcaSaniflow(tamanho = 24.dp)
                Text(estado.nomeDaUnidade.ifBlank { "Selecionar unidade" }, style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta2, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, "Trocar unidade", tint = cores.tinta3, modifier = Modifier.size(18.dp))
            }

            }
        }
        val resumo = estado.resumo
        if (resumo == null) item {
            EntradaSuave(ordem = 2) { EstadoVazio(if (estado.carregando) "Carregando" else "Escolha uma unidade", "Sua operação aparece aqui.")
            }
        }
        else {
            item {
            EntradaSuave(ordem = 3) {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(cores.papel)
                    .padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f).then(if (somenteLeitura) Modifier else Modifier.clickable(role = Role.Button, onClick = aoAbrirValidades))
                            .semantics(mergeDescendants = true) { contentDescription = "Lotes ativos: ${resumo.lotesAtivos}" }) {
                            Text("Lotes ativos", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                            AnimatedContent(resumo.lotesAtivos, label = "contagem-de-lotes") { total ->
                                Text(total.toString(), style = MaterialTheme.typography.displaySmall.copy(fontSize = 38.sp, lineHeight = 44.sp), color = cores.tinta)
                            }
                        }
                        if (!somenteLeitura) Button(onClick = aoRegistrarLote, shape = RoundedCornerShape(12.dp),
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp)) {
                            Icon(Icons.Outlined.Add, null, Modifier.size(18.dp))
                            Text("Registrar lote", Modifier.padding(start = 6.dp), style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold))
                        }
                    }
                    HorizontalDivider(color = cores.linha2)
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Column(Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(if (resumo.criticas > 0) cores.criticoFundo else cores.papel2)
                            .then(if (somenteLeitura) Modifier else Modifier.clickable(role = Role.Button, onClick = aoAbrirValidades)).padding(12.dp)
                            .semantics(mergeDescendants = true) { contentDescription = "Críticas: ${resumo.criticas}" }) {
                            Text("Validades críticas", style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = cores.tinta3)
                            Text(resumo.criticas.toString(), style = MaterialTheme.typography.headlineSmall,
                                color = if (resumo.criticas > 0) cores.critico else cores.tinta)
                        }
                        Column(Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(cores.papel2)
                            .then(if (somenteLeitura) Modifier else Modifier.clickable(role = Role.Button, onClick = aoAbrirTemperaturas)).padding(12.dp)
                            .semantics(mergeDescendants = true) { contentDescription = "Equipamentos: ${resumo.equipamentosAtivos}" }) {
                            Text("Equipamentos", style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = cores.tinta3)
                            Text(resumo.equipamentosAtivos.toString(), style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                        }
                    }
                }

            }
        }
            if (!somenteLeitura) item {
            EntradaSuave(ordem = 4) {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(cores.papel).animateContentSize().padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Para acompanhar", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                        Selo("${acoes.size}", if (acoes.any { it.urgente }) TomDeSelo.ATENCAO else TomDeSelo.NEUTRO)
                    }
                    if (acoes.isEmpty()) Row(Modifier.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Icon(Icons.Outlined.CheckCircle, null, tint = cores.ok, modifier = Modifier.size(24.dp))
                        Column {
                            Text("Nada pendente agora", style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                            Text("As próximas ações aparecem aqui.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                        }
                    } else {
                        (if (todasPrioridades) acoes else acoes.take(3)).forEachIndexed { indice, acao ->
                            if (indice > 0) HorizontalDivider(color = cores.linha2)
                            LinhaDePrioridade(acao) { aoAbrirAcao(acao) }
                        }
                        if (acoes.size > 3) TextButton(onClick = { todasPrioridades = !todasPrioridades }) {
                            Text(if (todasPrioridades) "Mostrar menos" else "Ver todas as prioridades", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }

            }
        }
            item {
            EntradaSuave(ordem = 4) {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(cores.papel).padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Sua unidade", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                        if (!somenteLeitura) TextButton(onClick = { todos = !todos }) {
                            Text(if (todos) "Mostrar menos" else "Todos os módulos", style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp))
                        }
                    }
                    val principais = if (somenteLeitura) modulos.filter { it.titulo in setOf("Fichas técnicas", "Documentos") } else modulos.take(4)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        principais.forEach { atalho ->
                            Column(Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClick = atalho.aoTocar)
                                .padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Box(Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(cores.acentoFundo), contentAlignment = Alignment.Center) {
                                    Icon(atalho.icone, null, tint = cores.acento, modifier = Modifier.size(21.dp))
                                }
                                Text(atalho.titulo, style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.sp, lineHeight = 14.sp),
                                    color = cores.tinta2, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                            }
                        }
                    }
                    AnimatedVisibility(todos && !somenteLeitura) {
                        Column {
                            modulos.drop(4).forEach { atalho ->
                                HorizontalDivider(color = cores.linha2)
                                Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = atalho.aoTocar).padding(vertical = 14.dp),
                                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Icon(atalho.icone, null, tint = cores.acento, modifier = Modifier.size(20.dp))
                                    Text(atalho.titulo, style = MaterialTheme.typography.bodyMedium, color = cores.tinta, modifier = Modifier.weight(1f))
                                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = cores.tinta3, modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }
                }

            }
        }
            item {
            EntradaSuave(ordem = 4) {
                Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = aoVerSincronizacao).heightIn(min = 48.dp).padding(horizontal = 2.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.Sync, null, tint = if (estado.temPendencia) cores.atencao else cores.ok, modifier = Modifier.size(16.dp))
                    Text("Sincronização: ${estado.sincronizacao}", style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = cores.tinta3)
                }

            }
        }
        }
    }
}

@Composable
private fun LinhaDePrioridade(acao: AcaoPendente, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable(role = Role.Button, onClick = aoTocar).padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.size(34.dp).clip(RoundedCornerShape(10.dp)).background(if (acao.urgente) cores.criticoFundo else cores.acentoFundo),
            contentAlignment = Alignment.Center) {
            Icon(if (acao.urgente) Icons.Outlined.WarningAmber else when (acao.tipo) {
                TipoDeAcao.MEDIR -> Icons.Outlined.Thermostat
                TipoDeAcao.DOCUMENTO -> Icons.Outlined.Description
                TipoDeAcao.VISITA -> Icons.Outlined.Event
                else -> Icons.Outlined.Assignment
            }, null, tint = if (acao.urgente) cores.critico else cores.acento, modifier = Modifier.size(18.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(acao.titulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium), color = cores.tinta)
            Text(acao.detalhe, style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp, lineHeight = 16.sp), color = cores.tinta3,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        acao.prazo?.let { Text(it, style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = if (acao.urgente) cores.critico else cores.tinta3) }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = cores.tinta3, modifier = Modifier.size(16.dp))
    }
}

@Composable
private fun InicioAmplo(
    estado: ModeloDeInicio.Estado, acoes: List<AcaoPendente>, iniciais: String, somenteLeitura: Boolean,
    aoAbrirConta: () -> Unit, aoTrocarUnidade: () -> Unit, aoRegistrarLote: () -> Unit,
    aoAbrirValidades: () -> Unit, aoAbrirTemperaturas: () -> Unit, aoAbrirAcao: (AcaoPendente) -> Unit,
    modulos: List<AtalhoDoInicio>, aoVerSincronizacao: () -> Unit, aoConhecerApp: () -> Unit
) {
    val cores = LocalCores.current
    var todos by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars), contentAlignment = Alignment.TopCenter) {
        LazyColumn(Modifier.widthIn(max = 1360.dp).fillMaxSize(),
            contentPadding = PaddingValues(horizontal = 36.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp)) {
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Visão geral", style = MaterialTheme.typography.displaySmall, color = cores.tinta)
                        Text(LocalDate.now().format(DateTimeFormatter.ofPattern("EEEE, d 'de' MMMM", Locale("pt", "BR"))),
                            style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                    }
                    IconButton(onClick = aoConhecerApp) { Icon(Icons.Outlined.HelpOutline, "Conhecer o app", tint = cores.tinta3) }
                    Row(Modifier.clip(RoundedCornerShape(12.dp)).background(cores.papel)
                        .clickable(role = Role.Button, onClick = aoTrocarUnidade).padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Icon(Icons.Outlined.RestaurantMenu, null, tint = cores.acento, modifier = Modifier.size(20.dp))
                        Text(estado.nomeDaUnidade.ifBlank { "Selecionar unidade" }, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, "Trocar unidade", tint = cores.tinta3, modifier = Modifier.size(18.dp))
                    }
                    Box(Modifier.size(46.dp).clip(CircleShape).background(cores.acentoFundo)
                        .clickable(role = Role.Button, onClick = aoAbrirConta).semantics { contentDescription = "Minha conta" },
                        contentAlignment = Alignment.Center) {
                        Text(iniciais, style = MaterialTheme.typography.titleMedium, color = cores.acento)
                    }
                }
            }
            val resumo = estado.resumo
            if (resumo == null) {
                item { EstadoVazio(if (estado.carregando) "Carregando" else "Escolha uma unidade",
                    "Sua operação aparece aqui assim que a unidade estiver disponível.") }
            } else {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        IndicadorAmplo("Lotes ativos", resumo.lotesAtivos.toString(), "Produção em acompanhamento",
                            Icons.Outlined.Inventory2, Modifier.weight(1f), aoTocar = aoAbrirValidades.takeUnless { somenteLeitura })
                        IndicadorAmplo("Críticas", resumo.criticas.toString(), if (resumo.criticas > 0) "Exigem avaliação da equipe" else "Nenhuma validade crítica",
                            Icons.Outlined.WarningAmber, Modifier.weight(1f), resumo.criticas > 0, aoAbrirValidades.takeUnless { somenteLeitura })
                        IndicadorAmplo("Equipamentos", resumo.equipamentosAtivos.toString(), "Controle de temperaturas",
                            Icons.Outlined.Thermostat, Modifier.weight(1f), aoTocar = aoAbrirTemperaturas.takeUnless { somenteLeitura })
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(22.dp)) {
                        Column(Modifier.weight(.9f).clip(RoundedCornerShape(24.dp))
                            .background(cores.papel)
                            .padding(28.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("Sua operação hoje", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                                Icon(Icons.Outlined.Shield, null, tint = cores.acento)
                            }
                            Text(if (acoes.any { it.urgente }) "Vamos cuidar das prioridades." else if (acoes.isNotEmpty()) "Seu próximo passo está aqui." else "Tudo em dia por aqui.",
                                style = MaterialTheme.typography.displaySmall, color = cores.tinta)
                            Text(acoes.firstOrNull()?.titulo ?: "Nenhuma pendência identificada na unidade.",
                                style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                            if (!somenteLeitura) Button(onClick = aoRegistrarLote, shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = cores.acento, contentColor = Color.White),
                                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp)) {
                                Icon(Icons.Outlined.Add, null, Modifier.size(20.dp))
                                Text("Registrar lote", Modifier.padding(start = 10.dp), style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold))
                            }
                        }
                        Column(Modifier.weight(1.1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("Para acompanhar", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                                Text("${acoes.size} pendências", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                            }
                            if (somenteLeitura) {
                                Text("Consulte os documentos e fichas da unidade abaixo.", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                            } else if (acoes.isEmpty()) {
                                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(cores.okFundo).padding(24.dp),
                                    horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Icon(Icons.Outlined.CheckCircle, null, tint = cores.ok)
                                    Column {
                                        Text("Nada pendente agora", style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                                        Text("As próximas ações aparecem aqui.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                                    }
                                }
                            } else acoes.take(3).forEach { acao -> CartaoDeAcao(acao) { aoAbrirAcao(acao) } }
                        }
                    }
                }
                if (!somenteLeitura && acoes.size > 3) items(acoes.drop(3), key = { it.referencia.valor + it.tipo.name }) { acao ->
                    CartaoDeAcao(acao) { aoAbrirAcao(acao) }
                }
                item {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Explore sua unidade", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                        if (!somenteLeitura) TextButton(onClick = { todos = !todos }) {
                            Text(if (todos) "Mostrar menos" else "Todos os módulos", style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                    val visiveis = if (somenteLeitura) modulos.filter { it.titulo in setOf("Fichas técnicas", "Documentos") }
                        else if (todos) modulos else modulos.take(4)
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        visiveis.chunked(4).forEach { linha ->
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                linha.forEach { atalho -> CartaoDeAtalho(atalho, Modifier.weight(1f)) }
                                repeat(4 - linha.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                }
                item {
                    Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = aoVerSincronizacao).padding(vertical = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.Sync, null, tint = if (estado.temPendencia) cores.atencao else cores.acento, modifier = Modifier.size(18.dp))
                        Text("Sincronização: ${estado.sincronizacao}", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                        Text("Ver pendências", style = MaterialTheme.typography.bodySmall, color = cores.acento)
                    }
                }
            }
        }
    }
}

@Composable
private fun IndicadorAmplo(rotulo: String, valor: String, apoio: String, icone: ImageVector,
    modifier: Modifier, alerta: Boolean = false, aoTocar: (() -> Unit)? = null) {
    val cores = LocalCores.current
    Row(modifier.clip(RoundedCornerShape(18.dp)).background(cores.papel)
        .then(if (aoTocar == null) Modifier else Modifier.clickable(role = Role.Button, onClick = aoTocar))
        .semantics(mergeDescendants = true) { contentDescription = "$rotulo: $valor" }.padding(22.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(18.dp)) {
        Box(Modifier.size(48.dp).clip(RoundedCornerShape(14.dp)).background(if (alerta) cores.criticoFundo else cores.acentoFundo),
            contentAlignment = Alignment.Center) {
            Icon(icone, null, tint = if (alerta) cores.critico else cores.acento, modifier = Modifier.size(24.dp))
        }
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(valor, style = MaterialTheme.typography.displaySmall, color = if (alerta) cores.critico else cores.tinta)
                Text(rotulo, style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
            }
            Text(apoio, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
    }
}

private data class AtalhoDoInicio(val titulo: String, val apoio: String, val icone: ImageVector, val aoTocar: () -> Unit)

@Composable
private fun CartaoDeAtalho(atalho: AtalhoDoInicio, modifier: Modifier) {
    val cores = LocalCores.current
    Column(modifier.clip(RoundedCornerShape(16.dp)).background(cores.papel)
        .clickable(role = Role.Button, onClick = atalho.aoTocar).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(atalho.icone, null, tint = cores.acento, modifier = Modifier.size(22.dp))
        Text(atalho.titulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold, fontSize = 13.sp),
            color = cores.tinta, minLines = 1, maxLines = 2, overflow = TextOverflow.Ellipsis)
        Text(atalho.apoio, style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = cores.tinta3,
            maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun MetricaDoInicio(rotulo: String, valor: String, icone: ImageVector, modifier: Modifier,
    destaque: Boolean = false, aoTocar: (() -> Unit)? = null) {
    val cores = LocalCores.current
    Column(modifier.then(if (aoTocar == null) Modifier else Modifier.clickable(role = Role.Button, onClick = aoTocar))
        .semantics(mergeDescendants = true) { contentDescription = "$rotulo: $valor" },
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Icon(icone, null, tint = if (destaque) cores.critico else cores.tinta3, modifier = Modifier.size(17.dp))
        Text(valor, style = MaterialTheme.typography.headlineSmall.copy(fontSize = 24.sp), color = if (destaque) cores.critico else cores.tinta)
        Text(rotulo, style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.sp), color = cores.tinta3,
            maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun CartaoDeAcao(acao: AcaoPendente, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(cores.papel)
        .clickable(role = Role.Button, onClick = aoTocar).padding(16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(38.dp).clip(RoundedCornerShape(12.dp)).background(if (acao.urgente) cores.criticoFundo else cores.acentoFundo),
            contentAlignment = Alignment.Center) {
            Icon(if (acao.urgente) Icons.Outlined.WarningAmber else Icons.Outlined.Assignment, null,
                tint = if (acao.urgente) cores.critico else cores.acento, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(acao.titulo, style = MaterialTheme.typography.titleMedium.copy(fontSize = 14.sp), color = cores.tinta, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(acao.detalhe, style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp), color = cores.tinta3, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        acao.prazo?.let { Selo(it, if (acao.urgente) TomDeSelo.CRITICO else TomDeSelo.NEUTRO) }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = cores.tinta4, modifier = Modifier.size(18.dp))
    }
}
