package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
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
import br.com.saniflow.design.ResumoDeArea
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.FaixaDeValidade
import br.com.saniflow.design.LinhaDeValidade
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.ReguaDeFaixas
import br.com.saniflow.design.SeletorDeOpcoes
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
fun TelaValidades(aoAbrirLote: (Id) -> Unit) {
    val modelo: ModeloDeValidades = lembrarModelo { ModeloDeValidades(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val filtro by modelo.filtroAtual.collectAsStateWithLifecycle()
    val local by modelo.localAtual.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Validades",
            subtitulo = "Priorize os lotes e evite perdas",
            acessorio = {
                if (estado.resumo.criticos > 0) {
                    Selo("${estado.resumo.criticos} críticos", TomDeSelo.CRITICO)
                }
            }
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                ResumoDeArea(
                    titulo = if (estado.resumo.criticos > 0) "${estado.resumo.criticos} lote(s) para revisar agora" else "Seus prazos, sob controle",
                    detalhe = "Use os filtros para localizar os lotes. Toque em um produto para consultar o histórico e registrar a destinação.",
                    tom = if (estado.resumo.criticos > 0) TomDeSelo.ATENCAO else TomDeSelo.OK
                )
            }
            item {
                // A régua é filtro e contador ao mesmo tempo, no lugar dos quatro
                // cartões em 2×2: 96dp a menos no topo, e a lista começa acima da
                // dobra em vez de logo abaixo dela.
                ReguaDeFaixas(
                    faixas = listOf(
                        FaixaDeValidade(
                            SituacaoDeValidade.VENCIDO.rotuloCurto,
                            estado.resumo.vencidos.toString(),
                            if (estado.resumo.vencidos > 0) cores.critico else cores.tinta4
                        ),
                        FaixaDeValidade(
                            SituacaoDeValidade.VENCE_EM_48H.rotuloCurto,
                            estado.resumo.vencemEm48h.toString(),
                            if (estado.resumo.vencemEm48h > 0) cores.atencao else cores.tinta4
                        ),
                        FaixaDeValidade(
                            SituacaoDeValidade.VENCE_EM_7_DIAS.rotuloCurto,
                            estado.resumo.vencemEm7Dias.toString(),
                            cores.tinta2
                        ),
                        FaixaDeValidade(
                            SituacaoDeValidade.NO_PRAZO.rotuloCurto,
                            estado.resumo.noPrazo.toString(),
                            cores.tinta2
                        )
                    ),
                    escolhida = filtro?.rotuloCurto,
                    aoEscolher = { curto ->
                        SituacaoDeValidade.entries
                            .firstOrNull { it.rotuloCurto == curto }
                            ?.let(modelo::filtrar)
                    }
                )

                filtro?.let { faixa ->
                    Text(
                        "Filtrando por ${faixa.rotulo.lowercase()} · toque de novo para ver tudo",
                        Modifier.padding(
                            horizontal = Medidas.margem,
                            vertical = Medidas.espacoCurto
                        ),
                        style = MaterialTheme.typography.labelSmall,
                        color = cores.acento
                    )
                }
            }

            if (estado.locais.size > 1) {
                item {
                    SeletorDeOpcoes(
                        opcoes = estado.locais,
                        escolhida = local,
                        rotulo = { it },
                        modifier = Modifier.padding(Medidas.margem, Medidas.espaco),
                        aoEscolher = modelo::filtrarPorLocal
                    )
                }
            }

            if (estado.lotes.isEmpty()) {
                item {
                    Spacer(Modifier.height(Medidas.espacoLongo))
                    EstadoVazio(
                        titulo = "Nada nesta faixa",
                        detalhe = "Nenhum lote ativo corresponde ao filtro escolhido."
                    )
                }
            } else {
                items(estado.lotes, key = { it.id.valor }) { lote ->
                    val situacao = lote.situacao(estado.agora)
                    LinhaDeValidade(
                        titulo = lote.nomeDoProduto,
                        detalhe = listOfNotNull(lote.codigo, lote.nomeDoLocal).joinToString(" · "),
                        prazo = lote.rotuloDePrazo(estado.agora),
                        tom = when (situacao) {
                            SituacaoDeValidade.VENCIDO -> TomDeSelo.CRITICO
                            SituacaoDeValidade.VENCE_EM_48H -> TomDeSelo.ATENCAO
                            SituacaoDeValidade.VENCE_EM_7_DIAS -> TomDeSelo.INFO
                            SituacaoDeValidade.NO_PRAZO -> TomDeSelo.OK
                        },
                        aoTocar = { aoAbrirLote(lote.id) }
                    )
                }
                item { Spacer(Modifier.height(96.dp)) }
            }
        }
    }
}
