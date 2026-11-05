package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import br.com.saniflow.core.etiqueta.EtiquetaEmPdf
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.TextoSobreNoite
import br.com.saniflow.design.sobreAcento
import br.com.saniflow.pdf.EtiquetaEmPdfNoAparelho
import br.com.saniflow.pdf.dadosDaEtiqueta
import kotlinx.coroutines.CancellationException
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.TextButton
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.activity.compose.BackHandler
import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import br.com.saniflow.core.etiqueta.MotivoDeReimpressao
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.impressao.RepositorioDeImpressao
import br.com.saniflow.impressao.ServicoDeImpressao
import kotlinx.coroutines.launch
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.validade.ResumoDeValidades
import br.com.saniflow.core.validade.SituacaoDeValidade
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.corDaBolinha
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import java.time.LocalDateTime

/**
 * Validades — o semáforo por câmara, prateleira e lote.
 *
 * A ordenação é sempre pela urgência, nunca alfabética: a lista existe para
 * responder "o que eu preciso resolver agora", e essa pergunta não tem ordem
 * alfabética. O filtro por faixa serve à conferência de rotina.
 */
class ModeloDeValidades(private val aplicacao: SaniflowApp) : ViewModel() {

    private val filtro = MutableStateFlow<SituacaoDeValidade?>(null)
    val filtroAtual: StateFlow<SituacaoDeValidade?> = filtro.asStateFlow()

    @OptIn(ExperimentalCoroutinesApi::class)
    private val lotes: StateFlow<List<Lote>> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            sessao.unidadeAtual
                ?.let { aplicacao.repositorioDeLotes.ativosDaUnidade(it) }
                ?: flowOf(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    /**
     * Filtro por onde o lote está guardado.
     *
     * O mockup mostra `Todos · Freezer · Câmara`, e é por família de
     * equipamento, não por unidade de armazenagem: uma cozinha tem Freezer 1 e
     * Freezer 2, e separar os dois numa barra de três posições não caberia nem
     * ajudaria — quem confere o freezer confere os dois.
     *
     * Declarado antes de `estado` porque `estado` o lê no inicializador: em
     * Kotlin, propriedade usada por outra precisa vir antes dela na classe.
     */
    private val local = MutableStateFlow(TODOS_OS_LOCAIS)
    val localAtual: StateFlow<String> = local.asStateFlow()

    data class Estado(
        val resumo: ResumoDeValidades = ResumoDeValidades(),
        val lotes: List<Lote> = emptyList(),
        val locais: List<String> = emptyList(),
        val agora: LocalDateTime = LocalDateTime.now()
    )

    val estado: StateFlow<Estado> = combine(lotes, filtro, local) { todos, faixa, familia ->
        val agora = LocalDateTime.now()
        Estado(
            resumo = ResumoDeValidades.de(todos.map { it.validade.venceEm }, agora),
            lotes = todos
                .filter { faixa == null || it.situacao(agora) == faixa }
                .filter { familia == TODOS_OS_LOCAIS || familiaDe(it.nomeDoLocal) == familia }
                .sortedBy { it.validade.venceEm },
            // As famílias saem dos lotes que existem, e não de uma lista fixa:
            // cozinha sem câmara não deve ver um botão de câmara vazio.
            locais = listOf(TODOS_OS_LOCAIS) +
                todos.mapNotNull { familiaDe(it.nomeDoLocal) }.distinct().sorted(),
            agora = agora
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    fun filtrar(faixa: SituacaoDeValidade?) {
        filtro.value = if (filtro.value == faixa) null else faixa
    }

    fun filtrarPorLocal(familia: String) {
        local.value = familia
    }

    companion object {
        const val TODOS_OS_LOCAIS = "Todos"
        const val MAXIMO_DE_COPIAS = 50

        /** `Freezer 1` e `Freezer 2` viram `Freezer`. */
        fun familiaDe(nomeDoLocal: String?): String? =
            nomeDoLocal?.trim()?.split(' ')?.firstOrNull()?.takeIf { it.isNotBlank() }
    }

    /**
     * Reimpressão em lote (proposta aprovada em 04/11/2026): marcar vários lotes
     * e reimprimir de uma vez, com o motivo pedido uma vez só, num trabalho só.
     *
     * Enquanto a pessoa marca, a lista fica à vista: a tela mostra só a barra
     * "Reimprimir N", e motivo, cópias e tamanho abrem na folha de baixo
     * ([detalhesAbertos]). As transições são puras para o teste conferir sem tela.
     */
    data class Reimpressao(
        val selecionando: Boolean = false,
        val selecionados: Set<Id> = emptySet(),
        val detalhesAbertos: Boolean = false,
        val motivo: MotivoDeReimpressao? = null,
        val copias: Int = 1,
        val formato: FormatoDeEtiqueta = FormatoDeEtiqueta.ETIQUETA_60X40,
        val enviando: Boolean = false,
        val aviso: String? = null,
        val erro: String? = null,
        val faltaImpressora: Boolean = false,
        /** PDF gerado sem a térmica; os lotes já têm a reimpressão registrada. */
        val pdf: PdfDeEtiquetas? = null
    ) {
        /** A barra fina aparece com pelo menos um lote marcado. */
        val mostraBarra: Boolean get() = selecionando && selecionados.isNotEmpty()
        val totalDeEtiquetas: Int get() = selecionados.size * copias

        fun alternando(lote: Id): Reimpressao {
            if (enviando) return this
            val novos = if (lote in selecionados) selecionados - lote else selecionados + lote
            // Desmarcar o último fecha a folha: não há o que reimprimir.
            return copy(selecionados = novos, erro = null, detalhesAbertos = detalhesAbertos && novos.isNotEmpty())
        }

        fun abrindoDetalhes(): Reimpressao = if (!mostraBarra) this else copy(detalhesAbertos = true, erro = null)
        fun fechandoDetalhes(): Reimpressao = if (enviando) this else copy(detalhesAbertos = false)
        fun comMotivo(valor: MotivoDeReimpressao?) = copy(motivo = valor, erro = null)
        fun comCopias(delta: Int) = copy(copias = (copias + delta).coerceIn(1, ModeloDeValidades.MAXIMO_DE_COPIAS))
        fun comFormato(valor: FormatoDeEtiqueta) = copy(formato = valor)

        /** Lote que já teve etiqueta precisa do motivo; a folha avisa em vez de enviar. */
        fun conferida(lotes: List<Lote>): Reimpressao? =
            if (lotes.any { it.etiquetasImpressas > 0 } && motivo == null) copy(erro = "Escolha o motivo da reimpressão.", detalhesAbertos = true)
            else null

        companion object {
            /** Entrar ou sair da seleção começa do zero; o aviso da última reimpressão fica até a próxima seleção. */
            fun iniciando(sim: Boolean, anterior: Reimpressao) = Reimpressao(selecionando = sim, aviso = anterior.aviso.takeIf { !sim })
        }
    }

    private val reimpressaoInterna = MutableStateFlow(Reimpressao())
    val reimpressao: StateFlow<Reimpressao> = reimpressaoInterna.asStateFlow()
    private var trabalhoAtual: String? = null

    init {
        viewModelScope.launch {
            ServicoDeImpressao.ultimoResultado.collect { resultado ->
                if (resultado == null || resultado.trabalhoId != trabalhoAtual) return@collect
                reimpressaoInterna.value = reimpressaoInterna.value.copy(aviso = resultado.erro ?: "Etiquetas reimpressas e registradas nos lotes.")
            }
        }
    }

    fun selecionar(sim: Boolean) {
        if (!reimpressaoInterna.value.enviando) reimpressaoInterna.value = Reimpressao.iniciando(sim, reimpressaoInterna.value)
    }
    fun alternar(lote: Id) { reimpressaoInterna.value = reimpressaoInterna.value.alternando(lote) }
    fun abrirDetalhes() { reimpressaoInterna.value = reimpressaoInterna.value.abrindoDetalhes() }
    fun fecharDetalhes() { reimpressaoInterna.value = reimpressaoInterna.value.fechandoDetalhes() }
    fun motivo(valor: MotivoDeReimpressao?) { reimpressaoInterna.value = reimpressaoInterna.value.comMotivo(valor) }
    fun copias(delta: Int) { reimpressaoInterna.value = reimpressaoInterna.value.comCopias(delta) }
    fun formato(valor: FormatoDeEtiqueta) { reimpressaoInterna.value = reimpressaoInterna.value.comFormato(valor) }
    fun impressorasAbertas() { reimpressaoInterna.value = reimpressaoInterna.value.copy(faltaImpressora = false) }
    fun fecharPdf() { reimpressaoInterna.value = reimpressaoInterna.value.copy(pdf = null) }

    fun reimprimir() {
        val atual = reimpressaoInterna.value
        if (atual.enviando || atual.selecionados.isEmpty()) return
        val escolhidos = lotes.value.filter { it.id in atual.selecionados }
        atual.conferida(escolhidos)?.let { reimpressaoInterna.value = it; return }
        reimpressaoInterna.value = atual.copy(enviando = true, erro = null, aviso = null, pdf = null)
        viewModelScope.launch {
            try {
                if (aplicacao.repositorioDeImpressao.impressoraPadrao() == null) {
                    reimpressaoInterna.value = reimpressaoInterna.value.copy(detalhesAbertos = false,
                        erro = "Escolha a impressora da cozinha para imprimir, ou gere o PDF.", faltaImpressora = true)
                    return@launch
                }
                val pedidos = escolhidos.map {
                    RepositorioDeImpressao.Pedido(it.id, atual.copias, atual.motivo.takeIf { _ -> it.etiquetasImpressas > 0 })
                }
                val sessao = aplicacao.estadoDaSessao()
                aplicacao.repositorioDeImpressao.enfileirarVarios(pedidos, atual.formato, sessao.nomeDaUnidadeAtual)
                    .onSuccess { trabalho ->
                        trabalhoAtual = trabalho.valor
                        val n = pedidos.sumOf { it.copias }
                        reimpressaoInterna.value = Reimpressao(aviso = "Enviando ${if (n == 1) "1 etiqueta" else "$n etiquetas"} de " +
                            "${if (pedidos.size == 1) "1 lote" else "${pedidos.size} lotes"} para a impressora…")
                        ServicoDeImpressao.iniciar(aplicacao, trabalho)
                    }
                    .onFailure { reimpressaoInterna.value = reimpressaoInterna.value.copy(erro = ServicoDeImpressao.mensagemDeFalha(it)) }
            } finally {
                reimpressaoInterna.value = reimpressaoInterna.value.copy(enviando = false)
            }
        }
    }

    /**
     * Reimpressão em PDF, sem a térmica: um PDF do tamanho do rolo com as cópias
     * de cada lote, e a reimpressão registrada em cada um (motivo, cópias e
     * contagem) só depois que o arquivo existe, como no rastreio do lote.
     */
    fun gerarPdf() {
        val atual = reimpressaoInterna.value
        if (atual.enviando || atual.selecionados.isEmpty()) return
        val escolhidos = lotes.value.filter { it.id in atual.selecionados }
        atual.conferida(escolhidos)?.let { reimpressaoInterna.value = it; return }
        reimpressaoInterna.value = atual.copy(enviando = true, erro = null, aviso = null, pdf = null)
        viewModelScope.launch {
            try {
                val itens = escolhidos.map { EtiquetaEmPdf.conteudo(dadosDaEtiqueta(aplicacao, it), atual.formato) to atual.copias }
                val nome = "reimpressao-${System.currentTimeMillis()}-${atual.formato.name.lowercase()}.pdf"
                val arquivo = EtiquetaEmPdfNoAparelho(aplicacao).gerarVarios(itens, atual.formato, nome)
                val autoria = aplicacao.estadoDaSessao().autoria()
                escolhidos.forEach {
                    aplicacao.repositorioDeLotes.registrarEtiquetaEmPdf(it.id, atual.copias, atual.formato.rotulo,
                        atual.motivo.takeIf { _ -> it.etiquetasImpressas > 0 }, autoria)
                }
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(aplicacao)
                val n = escolhidos.size * atual.copias
                reimpressaoInterna.value = Reimpressao(
                    aviso = "Reimpressão registrada em ${if (escolhidos.size == 1) "1 lote" else "${escolhidos.size} lotes"}.",
                    pdf = PdfDeEtiquetas(arquivo, atual.formato, "Reimpressão de etiquetas", n)
                )
            } catch (cancelada: CancellationException) { throw cancelada
            } catch (erro: Exception) {
                reimpressaoInterna.value = reimpressaoInterna.value.copy(erro = erro.message ?: "Não foi possível gerar o PDF. Tente de novo.")
            } finally {
                reimpressaoInterna.value = reimpressaoInterna.value.copy(enviando = false)
            }
        }
    }

    val locais: StateFlow<List<String>> = lotes
        .map { lista -> lista.mapNotNull { it.nomeDoLocal }.distinct().sorted() }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())
}

@Composable
fun TelaValidades(aoAbrirLote: (Id) -> Unit, aoRegistrarLote: (() -> Unit)? = null, aoAbrirImpressoras: (() -> Unit)? = null,
    aoVoltar: (() -> Unit)? = null) {
    val modelo: ModeloDeValidades = lembrarModelo { ModeloDeValidades(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val filtro by modelo.filtroAtual.collectAsStateWithLifecycle()
    val local by modelo.localAtual.collectAsStateWithLifecycle()
    val reimpressao by modelo.reimpressao.collectAsStateWithLifecycle()
    BackHandler(enabled = reimpressao.selecionando) { modelo.selecionar(false) }
    LaunchedEffect(reimpressao.faltaImpressora) {
        if (reimpressao.faltaImpressora) { modelo.impressorasAbertas(); aoAbrirImpressoras?.invoke() }
    }

    AreaResponsiva {
        val colunas = colunasDaArea()
        CabecalhoDeTela(
            titulo = "Validades",
            subtitulo = "Priorize os lotes e evite perdas",
            aoVoltar = aoVoltar,
            acessorio = {
                if (estado.resumo.criticos > 0) {
                    Selo(if (estado.resumo.criticos == 1) "1 crítico" else "${estado.resumo.criticos} críticos", TomDeSelo.CRITICO,
                        Modifier.semantics {
                            contentDescription = if (estado.resumo.criticos == 1) "1 lote crítico: vencido ou vence em 48 horas"
                                else "${estado.resumo.criticos} lotes críticos: vencidos ou vencem em 48 horas"
                        })
                }
            }
        )

        reimpressao.aviso?.let { AvisoDeFormulario(it, Modifier.padding(horizontal = Medidas.margem, vertical = 4.dp), erro = false) }
        reimpressao.erro?.takeIf { !reimpressao.detalhesAbertos }?.let {
            AvisoDeFormulario(it, Modifier.padding(horizontal = Medidas.margem, vertical = 4.dp))
        }
        // A lista fica visível e rolável durante a seleção: a barra de baixo é fina,
        // e motivo, cópias e tamanho abrem na folha só quando a pessoa pede.
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(bottom = 24.dp)) {
            reimpressao.pdf?.let { pdf ->
                item(key = "pdf") {
                    CartaoDoPdfDeEtiquetas(pdf, aoFechar = modelo::fecharPdf,
                        modifier = Modifier.padding(horizontal = Medidas.margem, vertical = 6.dp))
                }
            }
            item {
                IndicadoresDaArea(listOf(
                    estado.resumo.criticos.toString() to "Precisam de atenção",
                    estado.resumo.noPrazo.toString() to "Mais de 7 dias"
                ))
                ChipsDaArea(
                    opcoes = listOf<SituacaoDeValidade?>(null) + SituacaoDeValidade.entries,
                    escolhida = filtro,
                    rotulo = { it?.rotuloCurto ?: "Todos" },
                    aoEscolher = modelo::filtrar
                )
            }
            if (estado.locais.size > 1) item {
                SecaoDaArea("Armazenamento")
                ChipsDaArea(estado.locais, local, { it }, modelo::filtrarPorLocal)
            }
            item {
                SecaoDaArea("Lotes ativos", detalhe = "${estado.lotes.size} nesta seleção · mais urgentes primeiro")
                if (estado.lotes.isNotEmpty()) TextButton(onClick = { modelo.selecionar(!reimpressao.selecionando) },
                    modifier = Modifier.padding(horizontal = Medidas.margem).heightIn(min = 48.dp)) {
                    Text(if (reimpressao.selecionando) "Cancelar seleção" else "Reimprimir vários lotes")
                }
            }
            if (estado.lotes.isEmpty()) item {
                EstadoDaArea("Nenhum lote nesta seleção", if (estado.resumo.total == 0) "Os lotes registrados aparecem aqui com seus prazos." else "Ajuste os filtros para consultar outros prazos.",
                    icone = IconeDaArea.PRAZOS, acao = when {
                        estado.resumo.total == 0 && aoRegistrarLote != null -> {
                            { BotaoPrimario("Registrar lote", aoTocar = aoRegistrarLote) }
                        }
                        filtro != null || local != ModeloDeValidades.TODOS_OS_LOCAIS -> { {
                            androidx.compose.material3.TextButton(onClick = {
                                modelo.filtrar(null)
                                modelo.filtrarPorLocal(ModeloDeValidades.TODOS_OS_LOCAIS)
                            }) { Text("Limpar filtros") }
                        } }
                        else -> null
                    })
            } else registrosEmColunas(estado.lotes, colunas, key = { it.id.valor }) { lote ->
                val situacao = lote.situacao(estado.agora)
                CartaoDeRegistro(
                    titulo = lote.nomeDoProduto,
                    detalhe = listOfNotNull(lote.nomeDoLocal, lote.codigo).joinToString(" · "),
                    icone = IconeDaArea.PRAZOS,
                    // A bolinha do padrão: crítico, âmbar perto do limite, azul no resto.
                    marcador = corDaBolinha(when (situacao) {
                        SituacaoDeValidade.VENCIDO -> TomDeSelo.CRITICO
                        SituacaoDeValidade.VENCE_EM_48H -> TomDeSelo.ATENCAO
                        else -> TomDeSelo.INFO
                    }),
                    modifier = if (reimpressao.selecionando) Modifier.semantics {
                        stateDescription = if (lote.id in reimpressao.selecionados) "Selecionado para reimprimir" else "Não selecionado"
                    } else Modifier,
                    selo = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Selo(lote.rotuloDePrazo(estado.agora), when (situacao) {
                                SituacaoDeValidade.VENCIDO -> TomDeSelo.CRITICO
                                SituacaoDeValidade.VENCE_EM_48H -> TomDeSelo.ATENCAO
                                SituacaoDeValidade.VENCE_EM_7_DIAS -> TomDeSelo.INFO
                                SituacaoDeValidade.NO_PRAZO -> TomDeSelo.OK
                            })
                            // A marca só mostra o estado: o toque é no cartão inteiro, um alvo só.
                            if (reimpressao.selecionando) Checkbox(checked = lote.id in reimpressao.selecionados,
                                onCheckedChange = null, modifier = Modifier.padding(start = 8.dp))
                        }
                    },
                    aoTocar = { if (reimpressao.selecionando) modelo.alternar(lote.id) else aoAbrirLote(lote.id) }
                )
            }
        }
        if (reimpressao.mostraBarra) BarraDeReimpressao(reimpressao, modelo::abrirDetalhes)
    }
    if (reimpressao.mostraBarra && reimpressao.detalhesAbertos) FolhaDeReimpressao(reimpressao, modelo)
}

/**
 * A barra fina de baixo, no cartão escuro da tela: quantos lotes e o botão
 * "Reimprimir N". Fica pequena para a lista continuar à vista enquanto a pessoa
 * marca; os detalhes abrem na folha.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BarraDeReimpressao(reimpressao: ModeloDeValidades.Reimpressao, aoAbrir: () -> Unit) {
    val cores = LocalCores.current
    val n = reimpressao.selecionados.size
    val forma = RoundedCornerShape(Medidas.raio3)
    FlowRow(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp).clip(forma).background(cores.noite)
            .then(if (cores.escuro) Modifier.border(1.dp, cores.linha, forma) else Modifier)
            .padding(start = 18.dp, end = 10.dp, top = 8.dp, bottom = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Text(if (n == 1) "1 lote selecionado" else "$n lotes selecionados",
            Modifier.weight(1f).widthIn(min = 120.dp).align(Alignment.CenterVertically)
                .semantics { liveRegion = LiveRegionMode.Polite },
            color = TextoSobreNoite, style = MaterialTheme.typography.titleMedium)
        BotaoPrimario("Reimprimir $n", Modifier.widthIn(max = 220.dp), aoTocar = aoAbrir)
    }
}

/** Motivo (uma vez só), etiquetas por lote, tamanho e o envio: térmica ou PDF. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun FolhaDeReimpressao(reimpressao: ModeloDeValidades.Reimpressao, modelo: ModeloDeValidades) {
    val cores = LocalCores.current
    val n = reimpressao.selecionados.size
    val folha = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(onDismissRequest = modelo::fecharDetalhes, sheetState = folha, containerColor = cores.papel) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding()
                .padding(start = Medidas.margem, end = Medidas.margem, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(if (n == 1) "Reimprimir 1 lote" else "Reimprimir $n lotes", Modifier.semantics { heading() },
                style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
            Text("Motivo da reimpressão", style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
            SeletorDeOpcoes(MotivoDeReimpressao.entries, reimpressao.motivo, { it?.rotulo.orEmpty() }, aoEscolher = modelo::motivo)
            FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Etiquetas por lote", Modifier.weight(1f).widthIn(min = 140.dp).align(Alignment.CenterVertically),
                    color = cores.tinta2, style = MaterialTheme.typography.bodyMedium)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    BotaoDeCopias("−", "Uma etiqueta a menos por lote", cheio = false, habilitado = reimpressao.copias > 1) { modelo.copias(-1) }
                    Text("${reimpressao.copias}", Modifier.widthIn(min = 44.dp).padding(horizontal = 8.dp)
                        .semantics { contentDescription = if (reimpressao.copias == 1) "1 etiqueta por lote" else "${reimpressao.copias} etiquetas por lote" },
                        color = cores.tinta, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                    BotaoDeCopias("+", "Mais uma etiqueta por lote", cheio = true,
                        habilitado = reimpressao.copias < ModeloDeValidades.MAXIMO_DE_COPIAS) { modelo.copias(1) }
                }
            }
            Text("Tamanho da etiqueta", style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
            SeletorDeOpcoes(listOf(FormatoDeEtiqueta.ETIQUETA_60X40, FormatoDeEtiqueta.ETIQUETA_100X50), reimpressao.formato,
                ::rotuloDoTamanho, aoEscolher = modelo::formato)
            reimpressao.erro?.let { AvisoDeFormulario(it) }
            val total = reimpressao.totalDeEtiquetas
            BotaoPrimario(if (reimpressao.enviando) "Enviando…" else if (total == 1) "Reimprimir 1 etiqueta" else "Reimprimir $total etiquetas",
                habilitado = !reimpressao.enviando, emAndamento = reimpressao.enviando, aoTocar = modelo::reimprimir)
            // Sem a térmica: um PDF do tamanho do rolo, como no rastreio do lote.
            BotaoSecundario("Gerar PDF", habilitado = !reimpressao.enviando, aoTocar = modelo::gerarPdf)
        }
    }
}

@Composable
private fun BotaoDeCopias(texto: String, descricao: String, cheio: Boolean, habilitado: Boolean, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    val forma = RoundedCornerShape(Medidas.raio2)
    Box(
        Modifier.size(48.dp).clip(forma)
            .background(if (cheio && habilitado) cores.acento else cores.papel)
            .border(1.dp, if (cheio && habilitado) cores.acento else cores.linhaForte, forma)
            .clickable(enabled = habilitado, role = Role.Button, onClick = aoTocar)
            .semantics { contentDescription = descricao },
        contentAlignment = Alignment.Center
    ) {
        Text(texto, Modifier.clearAndSetSemantics { }, style = MaterialTheme.typography.titleLarge,
            color = when {
                !habilitado -> cores.tinta4
                cheio -> cores.sobreAcento
                else -> cores.tinta
            })
    }
}
