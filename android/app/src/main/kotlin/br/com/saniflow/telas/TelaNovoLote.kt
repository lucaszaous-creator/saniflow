package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.animateFloatAsState
import br.com.saniflow.design.BarraDeProgresso
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.Icon
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.TextButton
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.activity.compose.BackHandler
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.formatoCompletoBr
import br.com.saniflow.core.validade.ValidadeCalculada
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.CampoDeLeitura
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.SeletorDeOpcoes
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import java.time.ZoneId

/** Registro de produção gravado com autoria e fila offline, sem criar impressão. */
class ModeloDeNovoLote(private val app: SaniflowApp) : ViewModel() {
    data class Estado(
        val produtos: List<Produto> = emptyList(),
        val nomeDaUnidade: String = "",
        val produto: Produto? = null,
        val conservacao: Conservacao = Conservacao.RESFRIADO,
        val manipuladoEm: LocalDateTime = LocalDateTime.now(ZoneId.of("America/Sao_Paulo")),
        val quantidade: String = "1",
        val etapa: Int = 0,
        val unidade: String = "un.",
        val validade: ValidadeCalculada? = null,
        val salvando: Boolean = false,
        val loteSalvo: Id? = null,
        val erro: String? = null
    ) {
        val quantidadeNumerica get() = quantidade.trim().replace(',', '.').toDoubleOrNull()
            ?.takeIf { it.isFinite() && it > 0 && it <= 1_000_000_000 }
        val podeSalvar get() = !salvando && loteSalvo == null && produto != null && validade != null && quantidadeNumerica != null
    }

    private val interno = MutableStateFlow(Estado())
    val estado = interno.asStateFlow()
    private var calculo: Job? = null
    private var fuso = ZoneId.of("America/Sao_Paulo")

    init {
        viewModelScope.launch {
            app.sessao.estado.map { Triple(it.profissionalId, it.emDemonstracao, it.unidadeAtual) }
                .distinctUntilChanged().collectLatest { (_, _, unidadeAtual) ->
                val unidade = unidadeAtual ?: return@collectLatest
                calculo?.cancel()
                fuso = app.fusoDoLote(unidade.valor)
                interno.value = Estado(manipuladoEm = LocalDateTime.now(fuso), nomeDaUnidade = app.estadoDaSessao().nomeDaUnidadeAtual)
                app.repositorioDeCadastro.produtos(unidade).collect { produtos ->
                    interno.value = interno.value.copy(produtos = produtos)
                    val anterior = interno.value.produto
                    if (!interno.value.salvando && interno.value.loteSalvo == null) {
                        val atualizado = produtos.firstOrNull { it.id == anterior?.id }
                        when {
                            anterior == null -> produtos.firstOrNull()?.let(::escolher)
                            atualizado == null -> {
                                calculo?.cancel()
                                interno.value = interno.value.copy(produto = null, validade = null, etapa = 0,
                                    erro = "O produto selecionado não está mais disponível. Escolha outro produto.")
                            }
                            atualizado != anterior -> {
                                interno.value = interno.value.copy(produto = atualizado,
                                    conservacao = interno.value.conservacao.takeIf { it in atualizado.conservacoesDisponiveis }
                                        ?: atualizado.conservacoesDisponiveis.firstOrNull() ?: Conservacao.RESFRIADO)
                                recalcular()
                            }
                        }
                    }
                }
            }
        }
    }

    fun escolher(produto: Produto) {
        if (interno.value.salvando) return
        interno.value = interno.value.copy(produto = produto,
            conservacao = produto.conservacoesDisponiveis.firstOrNull() ?: Conservacao.RESFRIADO,
            loteSalvo = null)
        recalcular()
    }
    fun conservacao(valor: Conservacao) {
        if (interno.value.salvando) return
        interno.value = interno.value.copy(conservacao = valor, loteSalvo = null)
        recalcular()
    }
    fun quantidade(valor: String) { if (!interno.value.salvando) interno.value = interno.value.copy(quantidade = valor, loteSalvo = null) }
    fun unidade(valor: String) { if (!interno.value.salvando) interno.value = interno.value.copy(unidade = valor, loteSalvo = null) }
    fun atualizarHorario() {
        if (interno.value.salvando) return
        interno.value = interno.value.copy(manipuladoEm = LocalDateTime.now(fuso), loteSalvo = null)
        recalcular()
    }
    fun avancar() {
        val atual = interno.value
        if (atual.salvando || atual.loteSalvo != null) return
        if ((atual.etapa == 0 && atual.produto != null) || (atual.etapa == 1 && atual.validade != null))
            interno.value = atual.copy(etapa = atual.etapa + 1)
    }
    fun voltar() {
        if (!interno.value.salvando && interno.value.loteSalvo == null)
            interno.value = interno.value.copy(etapa = (interno.value.etapa - 1).coerceAtLeast(0))
    }
    fun outroLote() {
        val atual = interno.value
        val produto = atual.produtos.firstOrNull { it.id == atual.produto?.id }
            ?: atual.produtos.firstOrNull()
        interno.value = atual.copy(etapa = 0, loteSalvo = null, erro = null, produto = produto, validade = null)
        produto?.let(::escolher)
        atualizarHorario()
    }

    private fun recalcular() {
        calculo?.cancel()
        val atual = interno.value
        val produto = atual.produto ?: return
        if (atual.conservacao !in produto.conservacoesDisponiveis) {
            interno.value = atual.copy(validade = null, erro = "Cadastre uma regra de conservação para este produto antes de registrar o lote.")
            return
        }
        interno.value = atual.copy(validade = null, erro = null)
        calculo = viewModelScope.launch {
            try {
                val validade = app.repositorioDeLotes.previsaoDeValidade(produto.id, atual.conservacao, atual.manipuladoEm)
                interno.value = interno.value.copy(validade = validade)
            } catch (cancelada: CancellationException) { throw cancelada
            } catch (erro: Exception) { interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível calcular a validade.") }
        }
    }

    fun salvar() {
        val atual = interno.value
        if (!atual.podeSalvar) return
        val produto = atual.produto ?: return
        interno.value = atual.copy(salvando = true, erro = null)
        viewModelScope.launch {
            try {
                val sessao = app.estadoDaSessao()
                val unidade = requireNotNull(sessao.unidadeAtual) { "Selecione uma unidade." }
                val (lote, _) = app.repositorioDeLotes.etiquetar(
                    unidadeId = unidade, produtoId = produto.id, nomeDoProduto = produto.nome,
                    conservacao = atual.conservacao, manipuladoEm = atual.manipuladoEm,
                    quantidade = requireNotNull(atual.quantidadeNumerica), unidadeDeMedida = atual.unidade,
                    localId = null, nomeDoLocal = null, autoria = sessao.autoria(), nomeDaUnidade = sessao.nomeDaUnidadeAtual
                )
                interno.value = interno.value.copy(loteSalvo = lote.id, validade = lote.validade)
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(app)
            } catch (cancelada: CancellationException) { throw cancelada
            } catch (erro: Exception) { interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível registrar o lote.")
            } finally { interno.value = interno.value.copy(salvando = false) }
        }
    }
}

@Composable
fun TelaNovoLote(aoAbrirLote: (Id) -> Unit, aoAbrirProdutos: () -> Unit, aoVoltar: (() -> Unit)? = null) {
    val modelo: ModeloDeNovoLote = lembrarModelo { ModeloDeNovoLote(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    var escolherProduto by remember { mutableStateOf(false) }
    BackHandler(enabled = estado.etapa > 0 && estado.loteSalvo == null) { modelo.voltar() }

    MolduraDoFormulario(larguraMaxima = 920.dp, modifier = Modifier.imePadding()) { amplo ->
        CabecalhoDeTela(titulo = "Registrar produção", subtitulo = "Novo lote da unidade", aoVoltar = aoVoltar)
        Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Column(Modifier.weight(1f).fillMaxHeight()) {
                PassosDaProducao(estado.etapa)
                AnimatedContent(targetState = if (estado.loteSalvo != null) 3 else estado.etapa,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    transitionSpec = {
                        val direcao = if (targetState > initialState) 1 else -1
                        (slideInHorizontally(tween(220)) { it / 10 * direcao } + fadeIn(tween(180))) togetherWith
                            (slideOutHorizontally(tween(180)) { -it / 10 * direcao } + fadeOut(tween(140)))
                    }, label = "etapa da produção") { passo ->
                    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())
                        .padding(horizontal = Medidas.margem, vertical = 20.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)) {
                                    if (passo == 3) {
                                        Text("Produção registrada", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                                        AvisoDeFormulario("Lote salvo neste aparelho. O envio ocorrerá na sincronização.", erro = false)
                                        if (!amplo) ResumoDoLote(estado)
                                    } else when (passo) {
                                        0 -> {
                                            Text("O que foi produzido?", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                                            Text("Selecione um produto do catálogo desta unidade.", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                                            Box(Modifier.fillMaxWidth()) {
                                                Row(
                                                    Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio3))
                                                        .background(cores.papel).border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3))
                                                        .clickable(enabled = !estado.salvando && estado.produtos.isNotEmpty(), role = Role.Button,
                                                            onClick = { escolherProduto = true })
                                                        .heightIn(min = 76.dp).padding(16.dp),
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                                                ) {
                                                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                                        Text(estado.produto?.nome ?: "Selecionar produto", style = MaterialTheme.typography.titleMedium,
                                                            color = cores.tinta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                                        Text(estado.produto?.categoria?.takeIf { it.isNotBlank() } ?: "Catálogo da unidade",
                                                            style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                                                    }
                                                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = cores.tinta3)
                                                }
                                                DropdownMenu(expanded = escolherProduto, onDismissRequest = { escolherProduto = false }) {
                                                    estado.produtos.forEach { produto ->
                                                        DropdownMenuItem(text = {
                                                            Column {
                                                                Text(produto.nome, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                                                produto.categoria?.takeIf { it.isNotBlank() }?.let {
                                                                    Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                                                                }
                                                            }
                                                        }, onClick = { modelo.escolher(produto); escolherProduto = false })
                                                    }
                                                }
                                            }
                                            TextButton(onClick = aoAbrirProdutos, enabled = !estado.salvando) { Text("Gerenciar produtos") }
                                            estado.produto?.let { produto ->
                                                Text("Nesta produção", style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                                                CampoDeLeitura("Unidade", estado.nomeDaUnidade)
                                                if (produto.conservacoesDisponiveis.isNotEmpty()) {
                                                    CampoDeLeitura("Conservações cadastradas", produto.conservacoesDisponiveis.joinToString(" · ") { it.rotulo })
                                                    Text("Na próxima etapa, confirme a conservação e o prazo deste lote.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                                                }
                                            }
                                            if (estado.produtos.isEmpty())
                                                Text("Cadastre o primeiro produto para registrar um lote.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                                        }
                                        1 -> {
                                            Text("Conservação e validade", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                                            estado.produto?.let { produto ->
                                                Text(produto.nome, style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                                                SeletorDeOpcoes(opcoes = produto.conservacoesDisponiveis, escolhida = estado.conservacao,
                                                    rotulo = { it.rotulo }, aoEscolher = modelo::conservacao)
                                                CampoDeLeitura("Manipulação", estado.manipuladoEm.formatoCompletoBr())
                                                TextButton(onClick = modelo::atualizarHorario, enabled = !estado.salvando) { Text("Usar horário atual") }
                                                estado.validade?.let { validade ->
                                                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio3))
                                                        .background(cores.acentoFundo).padding(18.dp)) {
                                                        CampoDeLeitura("Vence em", validade.venceEm.formatoCompletoBr())
                                                        Text("Calculado pela regra de conservação do produto.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                                                    }
                                                    if (validade.regraSugerida)
                                                        Text("Prazo sugerido. Revise a regra do produto com o responsável técnico antes de usar em produção.",
                                                            style = MaterialTheme.typography.bodySmall, color = cores.atencao)
                                                }
                    }
                }
                2 -> {
                    Text("Quantidade e revisão", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                    CampoDeFormulario(rotulo = "Quantidade do lote", valor = estado.quantidade,
                        aoMudar = modelo::quantidade, teclado = KeyboardType.Decimal, habilitado = !estado.salvando,
                        erro = if (estado.quantidadeNumerica == null) "Informe uma quantidade maior que zero." else null)
                    SeletorDeOpcoes(opcoes = listOf("un.", "porções", "g", "kg", "ml", "L"),
                        escolhida = estado.unidade, rotulo = { it }, aoEscolher = modelo::unidade)
                    if (!amplo) ResumoDoLote(estado)
                }
            }
            estado.erro?.let { AvisoDeFormulario(it) }

                    }
                }
                Column(Modifier.align(Alignment.End).widthIn(max = 420.dp).fillMaxWidth().background(cores.papel).padding(horizontal = Medidas.margem, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (estado.loteSalvo != null) {
                        BotaoPrimario("Consultar lote") { estado.loteSalvo?.let(aoAbrirLote) }
                        BotaoSecundario("Registrar outro lote", aoTocar = modelo::outroLote)
                    } else Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (estado.etapa > 0) TextButton(onClick = modelo::voltar, enabled = !estado.salvando) { Text("Voltar") }
                        if (estado.etapa < 2) {
                            BotaoPrimario("Avançar", modifier = Modifier.weight(1f),
                                habilitado = !estado.salvando && (if (estado.etapa == 0) estado.produto != null else estado.validade != null),
                                aoTocar = modelo::avancar)
                        } else BotaoPrimario(if (estado.salvando) "Salvando…" else "Registrar lote", modifier = Modifier.weight(1f),
                            habilitado = estado.podeSalvar, emAndamento = estado.salvando, aoTocar = modelo::salvar)
                    }

                }
            }
            if (amplo) Column(Modifier.width(300.dp).fillMaxHeight().padding(top = 24.dp, end = Medidas.margem),
                verticalArrangement = Arrangement.spacedBy(16.dp)) {
                ResumoDoLote(estado)
                Text("Confira produto, conservação e quantidade antes de registrar.",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
        }
    }

}

@Composable
private fun PassosDaProducao(etapa: Int) {
    val cores = LocalCores.current
    val progresso by animateFloatAsState(targetValue = (etapa + 1) / 3f, label = "progresso da produção")
    Column {
        Row(Modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("Produto", "Prazo", "Quantidade").forEachIndexed { indice, titulo ->
                Row(Modifier.weight(1f).semantics(mergeDescendants = true) { contentDescription = "Etapa ${indice + 1} de 3: $titulo${if (indice == etapa) ", atual" else ""}" },
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    // Etapa atual em `acento` cheio; as já feitas em `acentoFundo`.
                    Box(Modifier.size(28.dp).clip(CircleShape)
                        .background(when {
                            indice == etapa -> cores.acento
                            indice < etapa -> cores.acentoFundo
                            else -> cores.papel3
                        }), contentAlignment = Alignment.Center) {
                        Text("${indice + 1}", style = MaterialTheme.typography.labelMedium,
                            color = when {
                                indice == etapa -> if (cores.escuro) cores.papel else androidx.compose.ui.graphics.Color.White
                                indice < etapa -> cores.acentoForte
                                else -> cores.tinta3
                            })
                    }
                    Text(titulo, style = MaterialTheme.typography.labelMedium,
                        color = if (indice == etapa) cores.acentoForte else cores.tinta3)
                }
            }
        }
        BarraDeProgresso(progresso, modifier = Modifier.padding(horizontal = Medidas.margem))
    }
}

@Composable
private fun ResumoDoLote(estado: ModeloDeNovoLote.Estado) {
    val cores = LocalCores.current
    Column(Modifier.fillMaxWidth().animateContentSize().clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel)
        .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3)).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Resumo do lote", style = MaterialTheme.typography.labelLarge, color = cores.tinta3)
        Text(estado.produto?.nome.orEmpty(), style = MaterialTheme.typography.titleMedium, color = cores.tinta)
        Text("${estado.quantidade} ${estado.unidade} · ${estado.conservacao.rotulo}",
            style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
        estado.validade?.let {
            Text("Validade: ${it.venceEm.formatoCompletoBr()}", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
    }
}
