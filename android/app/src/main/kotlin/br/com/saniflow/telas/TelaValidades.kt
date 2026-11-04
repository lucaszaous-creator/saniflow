package br.com.saniflow.telas

import androidx.compose.foundation.background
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
import androidx.compose.ui.graphics.Color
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
     */
    data class Reimpressao(
        val selecionando: Boolean = false,
        val selecionados: Set<Id> = emptySet(),
        val motivo: MotivoDeReimpressao? = null,
        val copias: Int = 1,
        val enviando: Boolean = false,
        val aviso: String? = null,
        val erro: String? = null,
        val faltaImpressora: Boolean = false
    )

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
        if (!reimpressaoInterna.value.enviando) reimpressaoInterna.value = Reimpressao(selecionando = sim, aviso = reimpressaoInterna.value.aviso.takeIf { !sim })
    }
    fun alternar(lote: Id) {
        val atual = reimpressaoInterna.value
        if (atual.enviando) return
        reimpressaoInterna.value = atual.copy(erro = null,
            selecionados = if (lote in atual.selecionados) atual.selecionados - lote else atual.selecionados + lote)
    }
    fun motivo(valor: MotivoDeReimpressao?) { reimpressaoInterna.value = reimpressaoInterna.value.copy(motivo = valor, erro = null) }
    fun copias(delta: Int) {
        val atual = reimpressaoInterna.value
        reimpressaoInterna.value = atual.copy(copias = (atual.copias + delta).coerceIn(1, MAXIMO_DE_COPIAS))
    }
    fun impressorasAbertas() { reimpressaoInterna.value = reimpressaoInterna.value.copy(faltaImpressora = false) }

    fun reimprimir() {
        val atual = reimpressaoInterna.value
        if (atual.enviando || atual.selecionados.isEmpty()) return
        val escolhidos = lotes.value.filter { it.id in atual.selecionados }
        if (escolhidos.any { it.etiquetasImpressas > 0 } && atual.motivo == null) {
            reimpressaoInterna.value = atual.copy(erro = "Escolha o motivo da reimpressão.")
            return
        }
        reimpressaoInterna.value = atual.copy(enviando = true, erro = null, aviso = null)
        viewModelScope.launch {
            try {
                if (aplicacao.repositorioDeImpressao.impressoraPadrao() == null) {
                    reimpressaoInterna.value = reimpressaoInterna.value.copy(erro = "Escolha a impressora da cozinha para imprimir.", faltaImpressora = true)
                    return@launch
                }
                val pedidos = escolhidos.map {
                    RepositorioDeImpressao.Pedido(it.id, atual.copias, atual.motivo.takeIf { _ -> it.etiquetasImpressas > 0 })
                }
                val sessao = aplicacao.estadoDaSessao()
                aplicacao.repositorioDeImpressao.enfileirarVarios(pedidos, FormatoDeEtiqueta.ETIQUETA_60X40, sessao.nomeDaUnidadeAtual)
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
                    Selo(if (estado.resumo.criticos == 1) "1 crítico" else "${estado.resumo.criticos} críticos", TomDeSelo.CRITICO)
                }
            }
        )

        reimpressao.aviso?.let { AvisoDeFormulario(it, Modifier.padding(horizontal = Medidas.margem, vertical = 4.dp), erro = false) }
        LazyColumn(Modifier.weight(1f)) {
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
                    modifier = Modifier.padding(horizontal = Medidas.margem)) {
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
                    selo = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Selo(lote.rotuloDePrazo(estado.agora), when (situacao) {
                                SituacaoDeValidade.VENCIDO -> TomDeSelo.CRITICO
                                SituacaoDeValidade.VENCE_EM_48H -> TomDeSelo.ATENCAO
                                SituacaoDeValidade.VENCE_EM_7_DIAS -> TomDeSelo.INFO
                                SituacaoDeValidade.NO_PRAZO -> TomDeSelo.OK
                            })
                            if (reimpressao.selecionando) Checkbox(checked = lote.id in reimpressao.selecionados,
                                onCheckedChange = { modelo.alternar(lote.id) },
                                modifier = Modifier.semantics { contentDescription = "Selecionar o lote ${lote.codigo}" })
                        }
                    },
                    aoTocar = { if (reimpressao.selecionando) modelo.alternar(lote.id) else aoAbrirLote(lote.id) }
                )
            }
            item { Spacer(Modifier.height(24.dp)) }
        }
        if (reimpressao.selecionando && reimpressao.selecionados.isNotEmpty()) BarraDeReimpressao(reimpressao, modelo)
    }
}

/** O cartão escuro da tela: quantos lotes, o motivo uma vez só, as cópias de cada lote e o botão. */
@Composable
private fun BarraDeReimpressao(reimpressao: ModeloDeValidades.Reimpressao, modelo: ModeloDeValidades) {
    val cores = LocalCores.current
    val n = reimpressao.selecionados.size
    Column(
        Modifier.fillMaxWidth().padding(12.dp).clip(RoundedCornerShape(Medidas.raio3)).background(cores.noite).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Text(if (n == 1) "1 lote selecionado" else "$n lotes selecionados", color = Color.White, style = MaterialTheme.typography.titleMedium)
        Text("Motivo da reimpressão", color = cores.noiteTexto, style = MaterialTheme.typography.bodySmall)
        SeletorDeOpcoes(MotivoDeReimpressao.entries, reimpressao.motivo, { it?.rotulo.orEmpty() }, aoEscolher = modelo::motivo)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Etiquetas por lote", Modifier.weight(1f), color = cores.noiteTexto, style = MaterialTheme.typography.bodyMedium)
            TextButton(onClick = { modelo.copias(-1) }, enabled = reimpressao.copias > 1,
                modifier = Modifier.semantics { contentDescription = "Uma etiqueta a menos por lote" }) { Text("−", color = Color.White) }
            Text("${reimpressao.copias}", color = Color.White, style = MaterialTheme.typography.titleMedium)
            TextButton(onClick = { modelo.copias(1) }, enabled = reimpressao.copias < ModeloDeValidades.MAXIMO_DE_COPIAS,
                modifier = Modifier.semantics { contentDescription = "Mais uma etiqueta por lote" }) { Text("+", color = Color.White) }
        }
        reimpressao.erro?.let { AvisoDeFormulario(it) }
        val total = n * reimpressao.copias
        BotaoPrimario(if (reimpressao.enviando) "Enviando…" else if (total == 1) "Reimprimir 1 etiqueta" else "Reimprimir $total etiquetas",
            habilitado = !reimpressao.enviando, emAndamento = reimpressao.enviando, aoTocar = modelo::reimprimir)
    }
}
