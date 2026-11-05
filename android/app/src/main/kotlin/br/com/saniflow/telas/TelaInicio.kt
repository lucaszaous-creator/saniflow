package br.com.saniflow.telas

import br.com.saniflow.design.sobreAcento
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.platform.LocalDensity
import br.com.saniflow.design.Medidas
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.NotificationsNone
import androidx.compose.material.icons.outlined.RestaurantMenu
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.Thermostat
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.relatorio.ResumoDaUnidade
import br.com.saniflow.core.sync.FilaDeSaida
import br.com.saniflow.design.EntradaSuave
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.MarcaSaniflow
import br.com.saniflow.design.Saudacao
import br.com.saniflow.sync.paraDominio
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Início por perfil.
 *
 * A responsável técnica e a nutricionista abrem no dia e na carteira
 * ([InicioDeCampo]); a equipe da cozinha, no turno ([InicioDaCozinha]); o cliente
 * continua no resumo somente leitura da unidade ([InicioCompacto] e
 * [InicioAmplo]). Os módulos que antes ficavam em «Todos os módulos» moram agora
 * na aba Mais. Ver `design/proposta-v4/inicio.html`.
 */
@Composable
fun TelaInicio(acoes: AcoesDoInicio, somenteLeitura: Boolean = false) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsStateWithLifecycle(initialValue = null)
    val contexto = LocalContext.current
    val preferencias = remember { contexto.getSharedPreferences("apresentacao", android.content.Context.MODE_PRIVATE) }
    var apresentar by remember { mutableStateOf(false) }
    val chaveDeApresentacao = sessao?.profissionalId?.valor?.let { "vista-$it" }
    LaunchedEffect(chaveDeApresentacao, sessao?.emDemonstracao) {
        // Só abre a apresentação da primeira vez; nunca fecha uma que a pessoa
        // abriu em "Conhecer o app" quando a sessão é relida.
        if (chaveDeApresentacao != null && sessao?.emDemonstracao == false &&
            !preferencias.getBoolean(chaveDeApresentacao, false)) apresentar = true
    }
    if (apresentar) ApresentacaoDoApp {
        chaveDeApresentacao?.let { preferencias.edit().putBoolean(it, true).apply() }
        apresentar = false
    }
    var mostrandoPendencias by remember { mutableStateOf(false) }
    if (mostrandoPendencias) PendenciasDeSincronizacao { mostrandoPendencias = false }

    if (somenteLeitura || sessao?.perfil == Perfil.CLIENTE) {
        InicioDoCliente(acoes, aoVerSincronizacao = { mostrandoPendencias = true }, aoConhecerApp = { apresentar = true })
        return
    }

    val modelo: ModeloDoPainel = lembrarModelo { ModeloDoPainel(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { modelo.atualizar() }
    // O perfil da sessão chega antes do painel: a cozinha não vê o Início de campo piscar.
    if ((sessao?.perfil ?: estado.perfil) == Perfil.EQUIPE_COZINHA) {
        InicioDaCozinha(estado, acoes, aoVerSincronizacao = { mostrandoPendencias = true }, aoConhecerApp = { apresentar = true })
    } else {
        InicioDeCampo(
            estado = estado,
            acoes = acoes,
            aoAbrirNaUnidade = { unidade -> modelo.abrirNaUnidade(unidade.unidadeId, unidade.nome) },
            aoContinuarVisita = { item ->
                item.visitaId?.let { visita -> modelo.abrirNaUnidade(item.unidadeId, item.titulo) { acoes.aoAbrirVisita(visita) } }
            },
            aoVerSincronizacao = { mostrandoPendencias = true },
            aoConhecerApp = { apresentar = true }
        )
    }
}

// ── Cliente ───────────────────────────────────────────────────────────────

/** Resumo somente leitura da unidade, o mesmo que o portal do cliente mostra. */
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

@Composable
private fun InicioDoCliente(acoes: AcoesDoInicio, aoVerSincronizacao: () -> Unit, aoConhecerApp: () -> Unit) {
    val modelo: ModeloDeInicio = lembrarModelo { ModeloDeInicio(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val app = LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsStateWithLifecycle(initialValue = null)
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { modelo.atualizar() }
    val atalhos = listOf(
        AtalhoDoInicio("Fichas técnicas", "Receitas e rótulos", Icons.Outlined.RestaurantMenu, acoes.aoAbrirFichas),
        AtalhoDoInicio("Documentos", "Pasta da unidade", Icons.Outlined.Description, acoes.aoAbrirDocumentos)
    )
    BoxWithConstraints(Modifier.fillMaxSize()) {
        if (maxWidth >= 840.dp) {
            InicioAmplo(estado, sessao?.nome.orEmpty(), acoes, atalhos, aoVerSincronizacao, aoConhecerApp)
        } else {
            InicioCompacto(estado, sessao?.nome.orEmpty(), acoes, atalhos, aoVerSincronizacao, aoConhecerApp)
        }
    }
}

@Composable
private fun InicioCompacto(
    estado: ModeloDeInicio.Estado, nome: String, acoes: AcoesDoInicio, atalhos: List<AtalhoDoInicio>,
    aoVerSincronizacao: () -> Unit, aoConhecerApp: () -> Unit
) {
    val cores = LocalCores.current
    LazyColumn(Modifier.fillMaxSize().background(cores.papel2).windowInsetsPadding(WindowInsets.statusBars),
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item {
            EntradaSuave(ordem = 0) {
                CabecalhoDoInicio(nome, estado.nomeDaUnidade.ifBlank { "Selecionar unidade" }, estado.temPendencia,
                    acoes.aoAbrirConta, acoes.aoTrocarUnidade, aoVerSincronizacao, aoConhecerApp)
            }
        }
        val resumo = estado.resumo
        if (resumo == null) item {
            EntradaSuave(ordem = 1) { EstadoVazio(if (estado.carregando) "Carregando" else "Escolha uma unidade", "Sua operação aparece aqui.") }
        } else {
            item {
                EntradaSuave(ordem = 2) {
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel)
                        .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3)).padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Column(Modifier.semantics(mergeDescendants = true) { contentDescription = "Lotes ativos: ${resumo.lotesAtivos}" }) {
                            Text("Lotes ativos", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
                            AnimatedContent(resumo.lotesAtivos, label = "contagem-de-lotes") { total ->
                                Text(total.toString(), style = MaterialTheme.typography.displayMedium.copy(fontSize = 38.sp, lineHeight = 44.sp), color = cores.tinta)
                            }
                        }
                        HorizontalDivider(color = cores.linha2)
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Column(Modifier.weight(1f).clip(RoundedCornerShape(Medidas.raio2))
                                .background(if (resumo.criticas > 0) cores.criticoFundo else cores.papel2)
                                .border(1.dp, if (resumo.criticas > 0) cores.criticoBorda else cores.papel2, RoundedCornerShape(Medidas.raio2)).padding(12.dp)
                                .semantics(mergeDescendants = true) { contentDescription = "Críticas: ${resumo.criticas}" }) {
                                Text("Validades críticas", style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = cores.tinta3)
                                Text(resumo.criticas.toString(), style = MaterialTheme.typography.headlineSmall,
                                    color = if (resumo.criticas > 0) cores.critico else cores.tinta)
                            }
                            Column(Modifier.weight(1f).clip(RoundedCornerShape(Medidas.raio2)).background(cores.papel2).padding(12.dp)
                                .semantics(mergeDescendants = true) { contentDescription = "Equipamentos: ${resumo.equipamentosAtivos}" }) {
                                Text("Equipamentos", style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = cores.tinta3)
                                Text(resumo.equipamentosAtivos.toString(), style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                            }
                        }
                    }
                }
            }
            item {
                EntradaSuave(ordem = 3) {
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel)
                        .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3)).padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("Sua unidade", style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                        // Com letra grande, dois atalhos por linha: quatro lado a lado partiam "Temperaturas" no meio.
                        val porLinha = if (LocalDensity.current.fontScale >= 1.3f) 2 else 4
                        atalhos.chunked(porLinha).forEach { linhaDeAtalhos ->
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            linhaDeAtalhos.forEach { atalho ->
                                Column(Modifier.weight(1f).clip(RoundedCornerShape(Medidas.raio1)).clickable(role = Role.Button, onClick = atalho.aoTocar)
                                    .heightIn(min = 56.dp).padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Box(Modifier.size(44.dp).clip(RoundedCornerShape(Medidas.raio1)).background(cores.acentoFundo), contentAlignment = Alignment.Center) {
                                        Icon(atalho.icone, null, tint = cores.acento, modifier = Modifier.size(21.dp))
                                    }
                                    Text(atalho.titulo, style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp, lineHeight = 14.sp),
                                        color = cores.tinta2, textAlign = TextAlign.Center)
                                }
                            }
                            repeat(porLinha - linhaDeAtalhos.size) { Spacer(Modifier.weight(1f)) }
                        }
                        }
                    }
                }
            }
            item { LinhaDeSincronizacao(estado, aoVerSincronizacao) }
        }
    }
}

@Composable
private fun InicioAmplo(
    estado: ModeloDeInicio.Estado, nome: String, acoes: AcoesDoInicio, atalhos: List<AtalhoDoInicio>,
    aoVerSincronizacao: () -> Unit, aoConhecerApp: () -> Unit
) {
    val cores = LocalCores.current
    Box(Modifier.fillMaxSize().background(cores.papel2).windowInsetsPadding(WindowInsets.statusBars), contentAlignment = Alignment.TopCenter) {
        LazyColumn(Modifier.widthIn(max = 1360.dp).fillMaxSize(),
            contentPadding = PaddingValues(horizontal = 36.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp)) {
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Saudacao(saudacao(), if (nome.isBlank()) null else br.com.saniflow.core.painel.primeiroNome(nome),
                            estilo = MaterialTheme.typography.displayMedium.copy(fontSize = 44.sp, lineHeight = 48.sp))
                        Text(LocalDate.now().format(DateTimeFormatter.ofPattern("EEEE, d 'de' MMMM", Locale("pt", "BR"))),
                            style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                    }
                    IconButton(onClick = aoConhecerApp) { Icon(Icons.Outlined.HelpOutline, "Conhecer o app", tint = cores.tinta3) }
                    IconButton(onClick = aoVerSincronizacao) {
                        Icon(Icons.Outlined.NotificationsNone, "Ver pendências de sincronização",
                            tint = if (estado.temPendencia) cores.atencao else cores.tinta3)
                    }
                    Row(Modifier.clip(RoundedCornerShape(Medidas.raio2)).background(cores.papel)
                        .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
                        .clickable(role = Role.Button, onClick = acoes.aoTrocarUnidade)
                        .semantics(mergeDescendants = true) { contentDescription = "Trocar unidade: ${estado.nomeDaUnidade.ifBlank { "nenhuma escolhida" }}" }
                        .heightIn(min = 48.dp).padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        MarcaSaniflow(tamanho = 22.dp)
                        Text(estado.nomeDaUnidade.ifBlank { "Selecionar unidade" }, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = cores.tinta3, modifier = Modifier.size(18.dp))
                    }
                    Box(Modifier.size(46.dp).clip(CircleShape).background(cores.acento)
                        .clickable(role = Role.Button, onClick = acoes.aoAbrirConta).semantics { contentDescription = "Minha conta" },
                        contentAlignment = Alignment.Center) {
                        Text(br.com.saniflow.core.painel.iniciais(nome.ifBlank { "Bopra" }), style = MaterialTheme.typography.titleMedium,
                            color = cores.sobreAcento, modifier = Modifier.clearAndSetSemantics { })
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
                            Icons.Outlined.Inventory2, Modifier.weight(1f))
                        IndicadorAmplo("Críticas", resumo.criticas.toString(), if (resumo.criticas > 0) "Em avaliação pela equipe" else "Nenhuma validade crítica",
                            Icons.Outlined.WarningAmber, Modifier.weight(1f), resumo.criticas > 0)
                        IndicadorAmplo("Equipamentos", resumo.equipamentosAtivos.toString(), "Controle de temperaturas",
                            Icons.Outlined.Thermostat, Modifier.weight(1f))
                    }
                }
                item {
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel)
                        .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3)).padding(28.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Explore sua unidade", style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                            Icon(Icons.Outlined.Shield, null, tint = cores.acento)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            atalhos.forEach { atalho -> CartaoDeAtalho(atalho, Modifier.weight(1f)) }
                            repeat(4 - atalhos.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
                item { LinhaDeSincronizacao(estado, aoVerSincronizacao) }
            }
        }
    }
}

@Composable
private fun LinhaDeSincronizacao(estado: ModeloDeInicio.Estado, aoVerSincronizacao: () -> Unit) {
    val cores = LocalCores.current
    Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = aoVerSincronizacao).heightIn(min = 48.dp)
        .padding(horizontal = 2.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.Sync, null, tint = if (estado.temPendencia) cores.atencao else cores.ok, modifier = Modifier.size(16.dp))
        Text("Sincronização: ${estado.sincronizacao}", style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = cores.tinta3)
    }
}

@Composable
private fun IndicadorAmplo(rotulo: String, valor: String, apoio: String, icone: ImageVector,
    modifier: Modifier, alerta: Boolean = false) {
    val cores = LocalCores.current
    Row(modifier.clip(RoundedCornerShape(Medidas.raio3)).background(if (alerta) cores.criticoFundo else cores.papel)
        .border(1.dp, if (alerta) cores.criticoBorda else cores.linha, RoundedCornerShape(Medidas.raio3))
        .semantics(mergeDescendants = true) { contentDescription = "$rotulo: $valor" }.padding(22.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(18.dp)) {
        Box(Modifier.size(48.dp).clip(RoundedCornerShape(Medidas.raio2)).background(if (alerta) cores.papel else cores.acentoFundo),
            contentAlignment = Alignment.Center) {
            Icon(icone, null, tint = if (alerta) cores.critico else cores.acento, modifier = Modifier.size(24.dp))
        }
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(valor, style = MaterialTheme.typography.displayMedium, color = if (alerta) cores.critico else cores.tinta)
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
    Column(modifier.clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel2)
        .clickable(role = Role.Button, onClick = atalho.aoTocar).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(atalho.icone, null, tint = cores.acento, modifier = Modifier.size(22.dp))
        Text(atalho.titulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold, fontSize = 13.sp),
            color = cores.tinta)
        Text(atalho.apoio, style = MaterialTheme.typography.bodySmall.copy(fontSize = 11.sp), color = cores.tinta3,
            maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}
