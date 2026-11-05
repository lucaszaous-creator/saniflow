package br.com.saniflow.telas

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.clearAndSetSemantics
import br.com.saniflow.design.TextoSobreNoite
import br.com.saniflow.design.sobreAcento
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.cadastro.CategoriasDeProduto
import br.com.saniflow.core.etiqueta.EtiquetaEmPdf
import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.formatoBr
import br.com.saniflow.core.modelo.formatoCompletoBr
import br.com.saniflow.core.validade.CalculadoraDeValidade
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.impressao.RepositorioDeImpressao
import br.com.saniflow.impressao.ServicoDeImpressao
import br.com.saniflow.pdf.EtiquetaEmPdfNoAparelho
import br.com.saniflow.pdf.dadosDaEtiqueta
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * Etiquetar (proposta aprovada em 04/11/2026): do produto à etiqueta, uma ou muitas.
 *
 * Toque no produto para pô-lo na lista e use o −/+ para quantas etiquetas. Na
 * revisão, a validade vem da regra de cada produto; um botão só registra um lote
 * por produto (a quantidade do lote é o número de etiquetas) e imprime tudo num
 * trabalho só na impressora padrão.
 */
class ModeloDeEtiquetar(private val app: SaniflowApp) : ViewModel() {
    /** Um produto na lista: quantas etiquetas e em qual conservação. */
    data class Escolha(val quantidade: Int, val conservacao: Conservacao)

    data class Estado(
        /** Falso até a primeira leitura do catálogo: sem isso, "Nenhum produto" piscava ao abrir. */
        val carregado: Boolean = false,
        val produtos: List<Produto> = emptyList(),
        val usos: Map<Id, Int> = emptyMap(),
        val escolhas: Map<Id, Escolha> = emptyMap(),
        val busca: String = "",
        val filtro: String = MAIS_USADOS,
        val revisando: Boolean = false,
        val formato: FormatoDeEtiqueta = FormatoDeEtiqueta.ETIQUETA_60X40,
        val enviando: Boolean = false,
        val aviso: String? = null,
        val erro: String? = null,
        val faltaImpressora: Boolean = false,
        /** PDF gerado sem a térmica: os lotes já estão registrados, falta imprimir ou compartilhar. */
        val pdf: PdfDeEtiquetas? = null,
        val fuso: ZoneId = ZoneId.of("America/Sao_Paulo")
    ) {
        val total get() = escolhas.values.sumOf { it.quantidade }
        val categorias get() = CategoriasDeProduto.sugeridas(produtos.mapNotNull { it.categoria })
            .filter { c -> produtos.any { it.categoria == c } }
        /** Categoria que ficou sem produto volta para "Mais usados", em vez de uma grade vazia sem chip marcado. */
        val filtroEfetivo: String get() = filtro.takeIf { it == MAIS_USADOS || it == TODAS || it in categorias } ?: MAIS_USADOS
        val visiveis: List<Produto> get() {
            val termo = busca.trim()
            val filtro = filtroEfetivo
            return when {
                termo.isNotEmpty() -> produtos.filter { it.nome.contains(termo, true) || it.categoria.orEmpty().contains(termo, true) }.sortedBy { it.nome }
                filtro == MAIS_USADOS && usos.isNotEmpty() -> produtos.filter { (usos[it.id] ?: 0) > 0 }.sortedByDescending { usos[it.id] ?: 0 }
                filtro == MAIS_USADOS || filtro == TODAS -> produtos.sortedBy { it.nome }
                else -> produtos.filter { it.categoria == filtro }.sortedBy { it.nome }
            }
        }
    }

    private val interno = MutableStateFlow(Estado())
    val estado = interno.asStateFlow()
    private var trabalhoAtual: String? = null

    init {
        viewModelScope.launch {
            app.sessao.estado.map { it.unidadeAtual }.distinctUntilChanged().collectLatest { unidade ->
                if (unidade == null) return@collectLatest
                interno.value = Estado(fuso = app.fusoDoLote(unidade.valor))
                combine(app.repositorioDeCadastro.produtos(unidade), app.repositorioDeLotes.ativosDaUnidade(unidade)) { produtos, lotes ->
                    produtos.filter { it.ativo && conservacoesDeEtiqueta(it).isNotEmpty() } to lotes.groupingBy { it.produtoId }.eachCount()
                }.collect { (produtos, usos) ->
                    val atual = interno.value
                    // Produto que saiu do catálogo (ou perdeu a regra) sai da lista; conservação que sumiu volta à primeira.
                    val escolhas = atual.escolhas.mapNotNull { (id, escolha) ->
                        val produto = produtos.firstOrNull { it.id == id } ?: return@mapNotNull null
                        val opcoes = conservacoesDeEtiqueta(produto)
                        id to escolha.copy(conservacao = escolha.conservacao.takeIf { it in opcoes } ?: opcoes.first())
                    }.toMap()
                    interno.value = atual.copy(carregado = true, produtos = produtos, usos = usos, escolhas = escolhas,
                        revisando = atual.revisando && escolhas.isNotEmpty())
                }
            }
        }
        viewModelScope.launch {
            ServicoDeImpressao.ultimoResultado.collect { resultado ->
                if (resultado == null || resultado.trabalhoId != trabalhoAtual) return@collect
                interno.value = interno.value.copy(aviso = resultado.erro ?: "Etiquetas impressas e registradas nos lotes.")
            }
        }
    }

    fun buscar(valor: String) { interno.value = interno.value.copy(busca = valor) }
    fun filtrar(valor: String) { interno.value = interno.value.copy(filtro = valor, busca = "") }
    fun formato(valor: FormatoDeEtiqueta) { interno.value = interno.value.copy(formato = valor) }
    fun revisar(sim: Boolean) {
        val atual = interno.value
        if (!atual.enviando) interno.value = atual.copy(revisando = sim && atual.total > 0, erro = null)
    }
    fun impressorasAbertas() { interno.value = interno.value.copy(faltaImpressora = false) }
    fun fecharPdf() { interno.value = interno.value.copy(pdf = null) }

    fun mudar(produto: Produto, delta: Int) {
        val atual = interno.value
        if (atual.enviando) return
        val escolha = atual.escolhas[produto.id]
        val nova = ((escolha?.quantidade ?: 0) + delta).coerceAtMost(MAXIMO_POR_PRODUTO)
        val escolhas = if (nova <= 0) atual.escolhas - produto.id
            else atual.escolhas + (produto.id to Escolha(nova, escolha?.conservacao ?: conservacoesDeEtiqueta(produto).first()))
        interno.value = atual.copy(escolhas = escolhas, aviso = null, erro = null, revisando = atual.revisando && escolhas.isNotEmpty())
    }

    fun conservacao(produto: Produto, valor: Conservacao) {
        val atual = interno.value
        val escolha = atual.escolhas[produto.id] ?: return
        if (!atual.enviando) interno.value = atual.copy(escolhas = atual.escolhas + (produto.id to escolha.copy(conservacao = valor)))
    }

    /**
     * Um lote por produto escolhido, todos com a mesma hora de manipulação. Cada
     * lote criado sai da lista na hora: se o próximo falhar, tocar de novo não
     * duplica este. Os criados vão para [criados] (lote e quantas etiquetas).
     */
    private suspend fun registrarLotes(atual: Estado, criados: MutableList<Pair<Lote, Int>>) {
        val sessao = app.estadoDaSessao()
        val unidade = requireNotNull(sessao.unidadeAtual) { "Selecione uma unidade." }
        val agora = LocalDateTime.now(atual.fuso).withSecond(0).withNano(0)
        for ((id, escolha) in atual.escolhas) {
            val produto = atual.produtos.firstOrNull { it.id == id } ?: continue
            val (lote, _) = app.repositorioDeLotes.etiquetar(
                unidadeId = unidade, produtoId = produto.id, nomeDoProduto = produto.nome,
                conservacao = escolha.conservacao, manipuladoEm = agora,
                quantidade = escolha.quantidade.toDouble(), unidadeDeMedida = "un.",
                localId = null, nomeDoLocal = null, autoria = sessao.autoria(), nomeDaUnidade = sessao.nomeDaUnidadeAtual
            )
            criados += lote to escolha.quantidade
            interno.value = interno.value.copy(escolhas = interno.value.escolhas - id)
        }
    }

    private fun jaFeitos(criados: List<Pair<Lote, Int>>) = if (criados.isEmpty()) "" else
        " ${if (criados.size == 1) "1 lote já registrado saiu" else "${criados.size} lotes já registrados saíram"} da lista; imprima pela tela do lote."

    private fun lotesRegistrados(n: Int) = if (n == 1) "1 lote registrado" else "$n lotes registrados"

    /**
     * Sem impressora padrão, abre as impressoras antes de criar qualquer lote:
     * lote registrado sem etiqueta é o que a cozinha mais esquece de reimprimir.
     */
    fun imprimir() {
        val atual = interno.value
        if (atual.enviando || atual.escolhas.isEmpty()) return
        interno.value = atual.copy(enviando = true, erro = null, aviso = null, pdf = null)
        viewModelScope.launch {
            val criados = mutableListOf<Pair<Lote, Int>>()
            try {
                if (app.repositorioDeImpressao.impressoraPadrao() == null) {
                    interno.value = interno.value.copy(erro = "Escolha a impressora da cozinha para imprimir.", faltaImpressora = true)
                    return@launch
                }
                val sessao = app.estadoDaSessao()
                registrarLotes(atual, criados)
                val pedidos = criados.map { (lote, copias) -> RepositorioDeImpressao.Pedido(lote.id, copias, null) }
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(app)
                val lotes = lotesRegistrados(pedidos.size)
                app.repositorioDeImpressao.enfileirarVarios(pedidos, atual.formato, sessao.nomeDaUnidadeAtual)
                    .onSuccess { trabalho ->
                        trabalhoAtual = trabalho.valor
                        val n = pedidos.sumOf { it.copias }
                        interno.value = interno.value.copy(revisando = false,
                            aviso = "$lotes. Enviando ${if (n == 1) "1 etiqueta" else "$n etiquetas"} para a impressora…")
                        ServicoDeImpressao.iniciar(app, trabalho)
                    }
                    .onFailure {
                        interno.value = interno.value.copy(revisando = false,
                            erro = "$lotes, mas a impressão não começou: ${ServicoDeImpressao.mensagemDeFalha(it)} Reimprima em Validades.")
                    }
            } catch (cancelada: CancellationException) { throw cancelada
            } catch (erro: Exception) {
                interno.value = interno.value.copy(erro = (erro.message ?: "Não foi possível registrar.") + jaFeitos(criados))
            } finally {
                interno.value = interno.value.copy(enviando = false)
            }
        }
    }

    /**
     * Sem a térmica (ou por escolha), as etiquetas saem num PDF do tamanho do
     * rolo, uma por página, como no portal e no iOS. Os lotes são registrados do
     * mesmo jeito que na impressão, e a emissão em PDF fica no histórico de cada
     * lote (movimento, cópias e contagem) só depois que o arquivo existe.
     */
    fun gerarPdf() {
        val atual = interno.value
        if (atual.enviando || atual.escolhas.isEmpty()) return
        interno.value = atual.copy(enviando = true, erro = null, aviso = null, pdf = null)
        viewModelScope.launch {
            val criados = mutableListOf<Pair<Lote, Int>>()
            try {
                registrarLotes(atual, criados)
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(app)
            } catch (cancelada: CancellationException) { throw cancelada
            } catch (erro: Exception) {
                interno.value = interno.value.copy(enviando = false, erro = (erro.message ?: "Não foi possível registrar.") + jaFeitos(criados))
                return@launch
            }
            val lotes = lotesRegistrados(criados.size)
            try {
                val itens = criados.map { (lote, copias) -> EtiquetaEmPdf.conteudo(dadosDaEtiqueta(app, lote), atual.formato) to copias }
                val nome = "etiquetas-${System.currentTimeMillis()}-${atual.formato.name.lowercase()}.pdf"
                val arquivo = EtiquetaEmPdfNoAparelho(app).gerarVarios(itens, atual.formato, nome)
                val autoria = app.estadoDaSessao().autoria()
                criados.forEach { (lote, copias) ->
                    app.repositorioDeLotes.registrarEtiquetaEmPdf(lote.id, copias, atual.formato.rotulo, null, autoria)
                }
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(app)
                val n = criados.sumOf { it.second }
                interno.value = interno.value.copy(revisando = false, aviso = "$lotes.",
                    pdf = PdfDeEtiquetas(arquivo, atual.formato, if (criados.size == 1) "Etiqueta" else "Etiquetas", n))
            } catch (cancelada: CancellationException) { throw cancelada
            } catch (erro: Exception) {
                interno.value = interno.value.copy(revisando = false,
                    erro = "$lotes, mas o PDF não foi gerado: ${erro.message ?: "tente de novo"}. Imprima pela tela do lote em Validades.")
            } finally {
                interno.value = interno.value.copy(enviando = false)
            }
        }
    }

    companion object {
        const val MAIS_USADOS = "Mais usados"
        const val TODAS = "Todas"
        const val MAXIMO_POR_PRODUTO = 200

        /** As conservações de produção com regra no cadastro; o descongelamento sai do lote congelado. */
        fun conservacoesDeEtiqueta(produto: Produto): List<Conservacao> =
            produto.conservacoesDisponiveis.filter { it != Conservacao.DESCONGELAMENTO }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TelaEtiquetar(
    aoAbrirImpressoras: () -> Unit,
    aoAbrirProdutos: () -> Unit,
    aoRegistrarPassoAPasso: () -> Unit,
    aoVoltar: (() -> Unit)? = null
) {
    val modelo: ModeloDeEtiquetar = lembrarModelo { ModeloDeEtiquetar(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val app = LocalContext.current.applicationContext as SaniflowApp
    val impressoras by app.repositorioDeImpressao.impressoras().collectAsStateWithLifecycle(initialValue = emptyList())
    val impressora = impressoras.firstOrNull { it.padrao }
    val cores = LocalCores.current
    // Letra grande (1,5×) pede cartão mais largo: duas colunas estreitas quebram
    // "Acompanhamento" no meio da palavra.
    val escalaDaLetra = LocalDensity.current.fontScale.coerceAtLeast(1f)
    BackHandler(enabled = estado.revisando) { modelo.revisar(false) }
    LaunchedEffect(estado.faltaImpressora) {
        if (estado.faltaImpressora) { modelo.impressorasAbertas(); aoAbrirImpressoras() }
    }

    AreaResponsiva {
        CabecalhoDeTela(
            titulo = if (estado.revisando) "Revisar e imprimir" else "Etiquetar",
            subtitulo = if (estado.revisando) "A validade sai da regra de cada produto" else "Escolha o que foi produzido",
            aoVoltar = if (estado.revisando) ({ modelo.revisar(false) }) else aoVoltar
        )

        if (!estado.carregado) return@AreaResponsiva

        if (estado.produtos.isEmpty()) {
            Column(Modifier.padding(horizontal = Medidas.margem)) {
                EstadoDaArea(
                    titulo = "Nenhum produto para etiquetar",
                    detalhe = "Cadastre os produtos da unidade com a categoria e o prazo de cada conservação.",
                    acao = { BotaoPrimario("Cadastrar produtos", aoTocar = aoAbrirProdutos) }
                )
                TextButton(onClick = aoRegistrarPassoAPasso, modifier = Modifier.heightIn(min = 48.dp)) { Text("Registrar lote passo a passo") }
            }
            return@AreaResponsiva
        }

        if (!estado.revisando) {
            BuscaDaArea(estado.busca, "Buscar produto", modelo::buscar)
            Column(Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto)) {
                SeletorDeOpcoes(listOf(ModeloDeEtiquetar.MAIS_USADOS, ModeloDeEtiquetar.TODAS) + estado.categorias,
                    if (estado.busca.isBlank()) estado.filtroEfetivo else "", { it }, aoEscolher = modelo::filtrar)
            }
            estado.aviso?.takeIf { estado.pdf == null }?.let {
                AvisoDeFormulario(it, Modifier.padding(horizontal = Medidas.margem, vertical = 4.dp), erro = false)
            }
            estado.erro?.let { AvisoDeFormulario(it, Modifier.padding(horizontal = Medidas.margem, vertical = 4.dp)) }
            val visiveis = estado.visiveis
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 160.dp * escalaDaLetra),
                modifier = Modifier.weight(1f).padding(horizontal = Medidas.margem),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(bottom = 12.dp)
            ) {
                // O PDF pronto vem antes da grade: os lotes já estão registrados, falta imprimir ou enviar.
                estado.pdf?.let { pdf ->
                    item(span = { GridItemSpan(maxLineSpan) }, key = "pdf") {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            estado.aviso?.let { AvisoDeFormulario(it, erro = false) }
                            CartaoDoPdfDeEtiquetas(pdf, aoFechar = modelo::fecharPdf)
                        }
                    }
                }
                if (visiveis.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                    Text("Nenhum produto encontrado. Tente outra busca ou a categoria Todas.",
                        style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                }
                items(visiveis, key = { it.id.valor }) { produto ->
                    CartaoDeProdutoParaEtiquetar(produto, estado.escolhas[produto.id]?.quantidade ?: 0,
                        aoMais = { modelo.mudar(produto, 1) }, aoMenos = { modelo.mudar(produto, -1) })
                }
                item(span = { GridItemSpan(maxLineSpan) }) {
                    TextButton(onClick = aoRegistrarPassoAPasso, modifier = Modifier.heightIn(min = 48.dp)) { Text("Registrar lote passo a passo") }
                }
            }
            if (estado.total > 0) {
                val forma = RoundedCornerShape(Medidas.raio3)
                FlowRow(
                    Modifier.fillMaxWidth().padding(12.dp).clip(forma).background(cores.noite)
                        .then(if (cores.escuro) Modifier.border(1.dp, cores.linha, forma) else Modifier)
                        .padding(start = 18.dp, end = 10.dp, top = 10.dp, bottom = 10.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Column(Modifier.weight(1f).widthIn(min = 120.dp).align(Alignment.CenterVertically)
                        .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }) {
                        Text(if (estado.total == 1) "1 etiqueta" else "${estado.total} etiquetas", color = TextoSobreNoite,
                            style = MaterialTheme.typography.titleMedium)
                        Text(if (estado.escolhas.size == 1) "1 produto" else "${estado.escolhas.size} produtos",
                            color = cores.noiteTexto, style = MaterialTheme.typography.bodySmall)
                    }
                    BotaoPrimario("Revisar e imprimir", modifier = Modifier.widthIn(max = 220.dp)) { modelo.revisar(true) }
                }
            }
            return@AreaResponsiva
        }

        val agora = LocalDateTime.now(estado.fuso)
        LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(estado.escolhas.entries.toList(), key = { it.key.valor }) { (id, escolha) ->
                val produto = estado.produtos.firstOrNull { it.id == id } ?: return@items
                val validade = CalculadoraDeValidade.calcular(agora, escolha.conservacao, produto.regraPara(escolha.conservacao))
                BlocoDaArea(espacoInterno = 16.dp) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(produto.nome, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleMedium,
                            color = cores.tinta)
                        Contador(produto, escolha.quantidade, aoMais = { modelo.mudar(produto, 1) }, aoMenos = { modelo.mudar(produto, -1) })
                    }
                    val opcoes = ModeloDeEtiquetar.conservacoesDeEtiqueta(produto)
                    if (opcoes.size > 1) {
                        SeletorDeOpcoes(opcoes, escolha.conservacao, { it.rotulo }) { modelo.conservacao(produto, it) }
                    } else {
                        Text(escolha.conservacao.rotulo, style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                    }
                    val vence = validade.venceEm
                    val data = if (vence.hour == 23 && vence.minute == 59) vence.toLocalDate().formatoBr() else vence.formatoCompletoBr()
                    Text("Validade $data", style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                }
            }
            item {
                BlocoDaArea(espacoInterno = 16.dp) {
                    Text("Tamanho da etiqueta", style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                    SeletorDeOpcoes(listOf(FormatoDeEtiqueta.ETIQUETA_60X40, FormatoDeEtiqueta.ETIQUETA_100X50), estado.formato,
                        ::rotuloDoTamanho, aoEscolher = modelo::formato)
                    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                        verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Column(Modifier.align(Alignment.CenterVertically).semantics(mergeDescendants = true) { }) {
                            Text("Impressora", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                            Text(impressora?.nome ?: "Nenhuma escolhida", style = MaterialTheme.typography.titleSmall, color = cores.tinta)
                        }
                        TextButton(onClick = aoAbrirImpressoras, modifier = Modifier.heightIn(min = 48.dp).semantics {
                            contentDescription = if (impressora == null) "Escolher impressora" else "Trocar impressora"
                        }) { Text(if (impressora == null) "Escolher" else "Trocar") }
                    }
                }
            }
            estado.erro?.let { item { AvisoDeFormulario(it, Modifier.padding(horizontal = Medidas.margem)) } }
        }
        Column(Modifier.align(Alignment.End).widthIn(max = 460.dp).fillMaxWidth().padding(Medidas.margem),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val etiquetas = if (estado.total == 1) "1 etiqueta" else "${estado.total} etiquetas"
            BotaoPrimario(
                texto = when {
                    estado.enviando -> "Registrando…"
                    impressora == null -> "Escolher a impressora"
                    else -> "Imprimir $etiquetas"
                },
                habilitado = estado.total > 0 && !estado.enviando, emAndamento = estado.enviando
            ) { if (impressora == null) aoAbrirImpressoras() else modelo.imprimir() }
            // Sem a térmica, as etiquetas saem em PDF do tamanho do rolo, como no portal e no iOS.
            BotaoSecundario("Gerar PDF", habilitado = estado.total > 0 && !estado.enviando, aoTocar = modelo::gerarPdf)
            val lotes = if (estado.escolhas.size == 1) "1 lote" else "${estado.escolhas.size} lotes"
            Text(if (impressora == null) "Registra $lotes. Sem impressora, o PDF sai no tamanho do rolo para imprimir ou compartilhar."
                else "Registra $lotes e imprime em seguida, ou gera o PDF no tamanho do rolo.",
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
    }
}

internal fun rotuloDoTamanho(formato: FormatoDeEtiqueta) =
    if (formato == FormatoDeEtiqueta.ETIQUETA_60X40) "60 × 40 mm" else "100 × 50 mm"

@Composable
private fun CartaoDeProdutoParaEtiquetar(produto: Produto, quantidade: Int, aoMais: () -> Unit, aoMenos: () -> Unit) {
    val cores = LocalCores.current
    val escolhido = quantidade > 0
    val forma = RoundedCornerShape(Medidas.raio2)
    Column(
        Modifier.fillMaxWidth().clip(forma).background(cores.papel)
            .border(if (escolhido) 2.dp else 1.dp, if (escolhido) cores.acento else cores.linha, forma)
            .semantics { if (escolhido) stateDescription = if (quantidade == 1) "1 etiqueta na lista" else "$quantidade etiquetas na lista" }
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        // O nome cresce em linhas, sem reticências: é por ele que a cozinha acha o produto.
        Text(produto.nome, style = MaterialTheme.typography.titleSmall, color = cores.tinta)
        Text(
            listOfNotNull(produto.categoria?.takeIf { it.isNotBlank() },
                ModeloDeEtiquetar.conservacoesDeEtiqueta(produto).joinToString(" · ") { it.rotulo }).joinToString(" · "),
            style = MaterialTheme.typography.bodySmall, color = cores.tinta3
        )
        Spacer(Modifier.height(6.dp))
        if (escolhido) Contador(produto, quantidade, aoMais, aoMenos, Modifier.fillMaxWidth())
        else BotaoSecundario("Adicionar", Modifier.semantics { contentDescription = "Adicionar ${produto.nome}" }, aoTocar = aoMais)
    }
}

@Composable
private fun Contador(produto: Produto, quantidade: Int, aoMais: () -> Unit, aoMenos: () -> Unit, modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        BotaoDoContador("−", "Uma etiqueta a menos de ${produto.nome}", cheio = false, aoTocar = aoMenos)
        Text("$quantidade", Modifier.widthIn(min = 44.dp).padding(horizontal = 8.dp)
            .semantics { contentDescription = if (quantidade == 1) "1 etiqueta de ${produto.nome}" else "$quantidade etiquetas de ${produto.nome}" },
            style = MaterialTheme.typography.titleMedium, color = cores.tinta, textAlign = TextAlign.Center, maxLines = 1)
        BotaoDoContador("+", "Mais uma etiqueta de ${produto.nome}", cheio = true,
            habilitado = quantidade < ModeloDeEtiquetar.MAXIMO_POR_PRODUTO, aoTocar = aoMais)
    }
}

@Composable
private fun BotaoDoContador(texto: String, descricao: String, cheio: Boolean, habilitado: Boolean = true, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    val forma = RoundedCornerShape(Medidas.raio2)
    Box(
        Modifier.size(48.dp).clip(forma)
            .background(if (cheio) cores.acento else cores.papel)
            .border(1.dp, if (cheio) cores.acento else cores.linhaForte, forma)
            .clickable(enabled = habilitado, role = Role.Button, onClick = aoTocar)
            .semantics { contentDescription = descricao },
        contentAlignment = Alignment.Center
    ) {
        // O símbolo não é lido: a descrição do botão já diz o que ele faz.
        Text(texto, Modifier.clearAndSetSemantics { }, style = MaterialTheme.typography.titleLarge, color = if (cheio) cores.sobreAcento else cores.tinta)
    }
}
