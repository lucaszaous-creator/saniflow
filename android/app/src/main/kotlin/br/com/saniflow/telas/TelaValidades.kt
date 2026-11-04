package br.com.saniflow.telas

import androidx.compose.foundation.layout.Column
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

        /** `Freezer 1` e `Freezer 2` viram `Freezer`. */
        fun familiaDe(nomeDoLocal: String?): String? =
            nomeDoLocal?.trim()?.split(' ')?.firstOrNull()?.takeIf { it.isNotBlank() }
    }

    val locais: StateFlow<List<String>> = lotes
        .map { lista -> lista.mapNotNull { it.nomeDoLocal }.distinct().sorted() }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())
}

@Composable
fun TelaValidades(aoAbrirLote: (Id) -> Unit, aoRegistrarLote: (() -> Unit)? = null, aoVoltar: (() -> Unit)? = null) {
    val modelo: ModeloDeValidades = lembrarModelo { ModeloDeValidades(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val filtro by modelo.filtroAtual.collectAsStateWithLifecycle()
    val local by modelo.localAtual.collectAsStateWithLifecycle()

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

        LazyColumn(Modifier.fillMaxSize()) {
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
            item { SecaoDaArea("Lotes ativos", detalhe = "${estado.lotes.size} nesta seleção · mais urgentes primeiro") }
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
                    selo = { Selo(lote.rotuloDePrazo(estado.agora), when (situacao) {
                        SituacaoDeValidade.VENCIDO -> TomDeSelo.CRITICO
                        SituacaoDeValidade.VENCE_EM_48H -> TomDeSelo.ATENCAO
                        SituacaoDeValidade.VENCE_EM_7_DIAS -> TomDeSelo.INFO
                        SituacaoDeValidade.NO_PRAZO -> TomDeSelo.OK
                    }) },
                    aoTocar = { aoAbrirLote(lote.id) }
                )
            }
            item { Spacer(Modifier.height(24.dp)) }
        }
    }
}
