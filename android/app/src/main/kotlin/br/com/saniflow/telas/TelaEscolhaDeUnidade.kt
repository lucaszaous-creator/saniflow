package br.com.saniflow.telas

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.ViewAgenda
import androidx.compose.material.icons.outlined.ViewCarousel
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.carousel.HorizontalMultiBrowseCarousel
import androidx.compose.material3.carousel.rememberCarouselState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.cadastro.CarteiraDeUnidades
import br.com.saniflow.core.cadastro.SituacaoDaUnidade
import br.com.saniflow.dados.repositorio.situacoesDasUnidades
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CartaoDeCozinha
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeCozinha
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import kotlinx.coroutines.launch

/**
 * Escolha do estabelecimento.
 *
 * Uma consultoria atende dezenas de unidades e a mesma pessoa troca de cozinha
 * três vezes no mesmo dia. A unidade escolhida decide o que aparece em toda tela
 * seguinte — quais lotes, quais câmaras, qual roteiro — e é por isso que ela é
 * uma escolha explícita, e não algo inferido da última visita.
 *
 * As cozinhas vêm em ordem de urgência (visita aberta, lote vencido, demais
 * pendências, em dia), num carrossel quando são poucas e numa lista com busca
 * quando passam de [CarteiraDeUnidades.LIMITE_DO_CARROSSEL]. A pessoa alterna
 * entre as duas vistas pelo botão do cabeçalho.
 *
 * Também é acessível depois, pelo cabeçalho da tela inicial: trocar de unidade
 * não pode exigir sair e entrar de novo.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TelaEscolhaDeUnidade(
    aoEscolher: () -> Unit,
    aoVoltar: (() -> Unit)? = null,
    aoAtualizarCarteira: (suspend () -> Result<Unit>)? = null,
    /** Cartão com visita aberta: entra na unidade e vai direto ao checklist, como o cartão promete. */
    aoContinuarVisita: ((visitaId: br.com.saniflow.core.modelo.Id) -> Unit)? = null
) {
    val cores = LocalCores.current
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    val escopo = rememberCoroutineScope()
    val vibracao = LocalHapticFeedback.current

    /*
     * A sessão inteira, e não um operador de fluxo sobre ela para tirar só a unidade atual.
     *
     * Operador de fluxo dentro da composição constrói um Flow novo a cada
     * recomposição, e `collectAsState` reassina o novo a cada vez. Ler o campo
     * do estado já coletado custa nada e não tem esse efeito.
     */
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val carteiraCarregando by app.sessao.carteiraEmAtualizacao.collectAsState()
    val atual = sessao?.unidadeAtual
    val profissional = sessao?.profissionalId
    // O fluxo não depende da unidade em uso: trocar de unidade não pode recriá-lo
    // e fazer a tela piscar vazia no meio do toque. "Em uso" entra por cima.
    val doBanco by remember(profissional) {
        situacoesDasUnidades(app.repositorioDeCadastro, app.repositorioDeLotes, app.repositorioDeVisitas, app.repositorioDoPainel, profissional)
    }.collectAsState(initial = null)
    val situacoes = remember(doBanco, atual) {
        doBanco?.let { lista -> CarteiraDeUnidades.ordenar(lista.map { it.copy(emUso = it.unidade.id == atual) }) }
    }
    var atualizando by remember { mutableStateOf(false) }
    var falhaDaAtualizacao by remember { mutableStateOf<String?>(null) }
    val falha = falhaDaAtualizacao ?: sessao?.falhaDeSincronizacao
    fun atualizar() {
        if (atualizando) return
        atualizando = true
        escopo.launch {
            try {
                val resultado = aoAtualizarCarteira?.invoke() ?: app.repositorioDeAcesso.atualizarCarteira()
                falhaDaAtualizacao = resultado.exceptionOrNull()?.message
            } finally { atualizando = false }
        }
    }
    fun escolher(situacao: SituacaoDaUnidade) {
        vibracao.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        escopo.launch {
            app.sessao.escolherUnidade(situacao.unidade.id, situacao.unidade.nome)
            val visita = situacao.visita
            if (visita != null && aoContinuarVisita != null) aoContinuarVisita(visita.visitaId) else aoEscolher()
        }
    }
    val emAtualizacao = atualizando || carteiraCarregando
    val botaoDeAtualizar: @Composable () -> Unit = {
        BotaoPrimario(if (emAtualizacao) "Atualizando…" else "Tentar novamente", habilitado = !emAtualizacao,
            emAndamento = emAtualizacao, aoTocar = ::atualizar)
    }

    // Nulo é "ainda lendo o banco": nada aparece, para a lista não piscar vazia.
    val lista = situacoes ?: return
    var emLista by rememberSaveable(lista.size > CarteiraDeUnidades.LIMITE_DO_CARROSSEL) {
        mutableStateOf(lista.size > CarteiraDeUnidades.LIMITE_DO_CARROSSEL)
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(cores.papel2).windowInsetsPadding(WindowInsets.statusBars),
        contentAlignment = Alignment.TopCenter) {
        val larguraDoCartao = (minOf(maxWidth, 520.dp) * 0.8f).coerceAtMost(340.dp)
        Column(Modifier.widthIn(max = 900.dp).fillMaxSize()) {
            CabecalhoDaCarteira(
                resumo = CarteiraDeUnidades.resumo(lista),
                aoVoltar = aoVoltar,
                emLista = emLista,
                alternavel = lista.isNotEmpty(),
                aoAlternar = { emLista = !emLista }
            )

            if (lista.isEmpty()) {
                EstadoVazio(
                    titulo = if (carteiraCarregando) "Carregando suas unidades" else if (falha != null) "Vamos tentar carregar suas unidades?" else "Nenhuma unidade disponível",
                    detalhe = if (carteiraCarregando) "Sua conta está conectada. Estamos buscando a carteira desta sessão." else falha ?: "Sua conta ainda não tem estabelecimento vinculado. Atualize a carteira ou fale com quem administra a consultoria.",
                    acao = {
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            botaoDeAtualizar()
                            BotaoSecundario("Sair da conta", habilitado = !emAtualizacao) {
                                escopo.launch { app.repositorioDeAcesso.sair() }
                            }
                        }
                    }
                )
                return@Column
            }

            if (falha != null) Column(Modifier.padding(horizontal = Medidas.margem, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                AvisoDeFormulario(falha)
                botaoDeAtualizar()
            }

            AnimatedContent(targetState = emLista, transitionSpec = { fadeIn() togetherWith fadeOut() },
                label = "vista da carteira", modifier = Modifier.weight(1f)) { vistaEmLista ->
                if (vistaEmLista) ListaDeCozinhas(lista, ::escolher)
                else Column {
                    // Uma cozinha só (todo plano Essencial): o carrossel reservaria espaço
                    // para vizinhos que não existem. O cartão ocupa a largura toda.
                    if (lista.size == 1) {
                        val situacao = lista.single()
                        BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = Medidas.margem)) {
                            CartaoDeCozinha(
                                situacao = situacao,
                                largura = maxWidth,
                                modifier = Modifier.fillMaxWidth().height(380.dp)
                                    .clip(RoundedCornerShape(Medidas.raio4))
                                    .clickable(role = Role.Button, onClickLabel = "Entrar em ${situacao.unidade.nome}") { escolher(situacao) }
                            )
                        }
                        return@Column
                    }
                    val estado = rememberCarouselState { lista.size }
                    HorizontalMultiBrowseCarousel(
                        state = estado,
                        preferredItemWidth = larguraDoCartao,
                        itemSpacing = 10.dp,
                        contentPadding = PaddingValues(horizontal = Medidas.margem),
                        modifier = Modifier.fillMaxWidth().height(380.dp)
                    ) { indice ->
                        val situacao = lista[indice]
                        val info = carouselItemInfo
                        val faixa = info.maxSize - info.minSize
                        // Sem faixa (uma cozinha só, ou antes da primeira medida) o cartão fica inteiro.
                        val visibilidade = if (faixa < 1f || info.size >= info.maxSize - 0.5f) 1f
                            else ((info.size - info.minSize) / faixa).coerceIn(0f, 1f).let { it * it }
                        CartaoDeCozinha(
                            situacao = situacao,
                            largura = larguraDoCartao,
                            visibilidade = visibilidade,
                            modifier = Modifier
                                .maskClip(RoundedCornerShape(Medidas.raio4))
                                .clickable(role = Role.Button, onClickLabel = "Entrar em ${situacao.unidade.nome}") { escolher(situacao) }
                        )
                    }
                    Spacer(Modifier.weight(1f))
                    if (lista.size > 1) Text(
                        "Ver todas em lista",
                        style = MaterialTheme.typography.titleMedium,
                        color = cores.acento,
                        modifier = Modifier
                            .padding(horizontal = Medidas.margem, vertical = 8.dp)
                            .clip(RoundedCornerShape(Medidas.raio1))
                            .clickable(role = Role.Button) { emLista = true }
                            .padding(vertical = 14.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun CabecalhoDaCarteira(resumo: String, aoVoltar: (() -> Unit)?, emLista: Boolean,
    alternavel: Boolean, aoAlternar: () -> Unit) {
    val cores = LocalCores.current
    Column(Modifier.fillMaxWidth().padding(start = Medidas.margem, end = Medidas.margem, top = 16.dp, bottom = 18.dp)) {
        if (aoVoltar != null) {
            BotaoRedondo(aoTocar = aoVoltar, descricao = "Voltar") {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, tint = cores.tinta)
            }
            Spacer(Modifier.height(20.dp))
        }
        Row(verticalAlignment = Alignment.Bottom) {
            Text("Suas\ncozinhas", style = MaterialTheme.typography.displayMedium, color = cores.tinta, modifier = Modifier.weight(1f))
            if (alternavel) BotaoRedondo(aoTocar = aoAlternar, descricao = if (emLista) "Ver em cartões" else "Ver em lista") {
                Icon(if (emLista) Icons.Outlined.ViewCarousel else Icons.Outlined.ViewAgenda, contentDescription = null, tint = cores.tinta)
            }
        }
        if (resumo.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            Text(resumo, style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
        }
    }
}

@Composable
private fun BotaoRedondo(aoTocar: () -> Unit, descricao: String, conteudo: @Composable () -> Unit) {
    val cores = LocalCores.current
    Box(
        Modifier.size(48.dp).clip(CircleShape).background(cores.papel2)
            .clickable(role = Role.Button, onClick = aoTocar)
            .semantics { contentDescription = descricao },
        contentAlignment = Alignment.Center
    ) { conteudo() }
}

@Composable
private fun ListaDeCozinhas(situacoes: List<SituacaoDaUnidade>, aoEscolher: (SituacaoDaUnidade) -> Unit) {
    val cores = LocalCores.current
    var busca by rememberSaveable { mutableStateOf("") }
    val filtradas = remember(situacoes, busca) { CarteiraDeUnidades.filtrar(situacoes, busca) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = Medidas.margem, end = Medidas.margem, bottom = 24.dp)) {
        item {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(Medidas.raio2))
                    .background(cores.papel2).padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(Icons.Outlined.Search, contentDescription = null, tint = cores.tinta3)
                Box(Modifier.weight(1f)) {
                    if (busca.isEmpty()) Text("Buscar cozinha ou cidade", style = MaterialTheme.typography.bodyLarge, color = cores.tinta3)
                    BasicTextField(busca, { busca = it }, singleLine = true,
                        textStyle = MaterialTheme.typography.bodyLarge.copy(color = cores.tinta),
                        cursorBrush = SolidColor(cores.acento),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Buscar cozinha ou cidade" })
                }
            }
            Spacer(Modifier.height(6.dp))
        }
        if (filtradas.isEmpty()) item {
            Text("Nenhuma cozinha com “$busca”.", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3,
                modifier = Modifier.padding(vertical = 20.dp))
        }
        items(filtradas, key = { it.unidade.id.valor }) { situacao ->
            LinhaDeCozinha(situacao, Modifier.clickable(role = Role.Button) { aoEscolher(situacao) })
            HorizontalDivider(color = cores.linha2)
        }
    }
}

/**
 * Faixa do cabeçalho que abre a troca de unidade.
 *
 * Fica na tela inicial. O nome da unidade é a única coisa na interface que muda
 * o significado de tudo o que está abaixo dela, então precisa estar visível o
 * tempo todo — não escondido atrás de um menu.
 */
@Composable
fun FaixaDeUnidade(nome: String, aoTrocar: () -> Unit, modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    Row(
        modifier
            .fillMaxWidth()
            .padding(horizontal = Medidas.margem, vertical = 8.dp)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.acentoFundo)
            .clickable(role = Role.Button, onClick = aoTrocar)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Column(Modifier.weight(1f)) {
        Text("Unidade atual", style = MaterialTheme.typography.labelMedium, color = cores.acentoForte)
        Spacer(Modifier.height(4.dp))
        Text(
            nome.ifBlank { "Nenhuma unidade selecionada" },
            style = MaterialTheme.typography.titleMedium,
            color = cores.tinta
        )
        Text(
            "Trocar unidade",
            style = MaterialTheme.typography.bodySmall,
            color = cores.acento
        )
        }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = cores.acento)
    }
}
