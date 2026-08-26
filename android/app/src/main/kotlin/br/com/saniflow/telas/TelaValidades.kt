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
import androidx.compose.foundation.lazy.item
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
import br.com.saniflow.design.CartaoDeMetrica
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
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

    data class Estado(
        val resumo: ResumoDeValidades = ResumoDeValidades(),
        val lotes: List<Lote> = emptyList(),
        val agora: LocalDateTime = LocalDateTime.now()
    )

    val estado: StateFlow<Estado> = combine(lotes, filtro) { todos, faixa ->
        val agora = LocalDateTime.now()
        Estado(
            resumo = ResumoDeValidades.de(todos.map { it.validade.venceEm }, agora),
            lotes = todos
                .filter { faixa == null || it.situacao(agora) == faixa }
                .sortedBy { it.validade.venceEm },
            agora = agora
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    fun filtrar(faixa: SituacaoDeValidade?) {
        filtro.value = if (filtro.value == faixa) null else faixa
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
    val cores = LocalCores.current

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Validades",
            subtitulo = "Semáforo por câmara, prateleira e lote",
            acessorio = {
                if (estado.resumo.criticos > 0) {
                    Selo("${estado.resumo.criticos} críticos", TomDeSelo.CRITICO)
                }
            }
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
                    horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    CartaoDeMetrica(
                        rotulo = "Vencidos",
                        valor = estado.resumo.vencidos.toString(),
                        modifier = Modifier.weight(1f),
                        corDoValor = if (estado.resumo.vencidos > 0) cores.critico else null,
                        aoTocar = { modelo.filtrar(SituacaoDeValidade.VENCIDO) }
                    )
                    CartaoDeMetrica(
                        rotulo = "Vencem em 48h",
                        valor = estado.resumo.vencemEm48h.toString(),
                        modifier = Modifier.weight(1f),
                        corDoValor = if (estado.resumo.vencemEm48h > 0) cores.atencao else null,
                        aoTocar = { modelo.filtrar(SituacaoDeValidade.VENCE_EM_48H) }
                    )
                }
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Medidas.margem)
                        .padding(bottom = Medidas.espaco),
                    horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    CartaoDeMetrica(
                        rotulo = "Vencem em 7 dias",
                        valor = estado.resumo.vencemEm7Dias.toString(),
                        modifier = Modifier.weight(1f),
                        aoTocar = { modelo.filtrar(SituacaoDeValidade.VENCE_EM_7_DIAS) }
                    )
                    CartaoDeMetrica(
                        rotulo = "Dentro do prazo",
                        valor = estado.resumo.noPrazo.toString(),
                        modifier = Modifier.weight(1f),
                        aoTocar = { modelo.filtrar(SituacaoDeValidade.NO_PRAZO) }
                    )
                }

                filtro?.let { faixa ->
                    Text(
                        "Filtrando por ${faixa.rotulo.lowercase()} · toque de novo para ver tudo",
                        Modifier.padding(horizontal = Medidas.margem, vertical = 4.dp),
                        style = MaterialTheme.typography.labelSmall,
                        color = cores.acento
                    )
                }
                Regua(forte = true)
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
                    LinhaDeLista(
                        titulo = lote.nomeDoProduto,
                        detalhe = listOfNotNull(lote.codigo, lote.nomeDoLocal).joinToString(" · "),
                        marcador = when (situacao) {
                            SituacaoDeValidade.VENCIDO -> cores.critico
                            SituacaoDeValidade.VENCE_EM_48H -> cores.atencao
                            SituacaoDeValidade.VENCE_EM_7_DIAS -> cores.info
                            SituacaoDeValidade.NO_PRAZO -> cores.ok
                        },
                        selo = {
                            Selo(
                                texto = lote.rotuloDePrazo(estado.agora),
                                tom = when (situacao) {
                                    SituacaoDeValidade.VENCIDO -> TomDeSelo.CRITICO
                                    SituacaoDeValidade.VENCE_EM_48H -> TomDeSelo.ATENCAO
                                    SituacaoDeValidade.VENCE_EM_7_DIAS -> TomDeSelo.INFO
                                    SituacaoDeValidade.NO_PRAZO -> TomDeSelo.NEUTRO
                                }
                            )
                        },
                        aoTocar = { aoAbrirLote(lote.id) }
                    )
                    Regua()
                }
                item { Spacer(Modifier.height(96.dp)) }
            }
        }
    }
}
