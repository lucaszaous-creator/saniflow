package br.com.saniflow.telas

import androidx.compose.animation.core.animateFloatAsState

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.items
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
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.design.BarraDeProgresso
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/**
 * Checklist da visita — o roteiro preenchido em campo, item a item.
 *
 * O progresso mostrado é `respondidos de total`, não o score: durante a visita o
 * que importa é quanto falta. O score aparece no encerramento, quando ele já
 * significa alguma coisa.
 */
class ModeloDeChecklist(
    private val aplicacao: SaniflowApp,
    private val visitaId: Id
) : ViewModel() {

    private val roteiroInterno = MutableStateFlow<Roteiro?>(null)
    val roteiro: StateFlow<Roteiro?> = roteiroInterno.asStateFlow()

    val visita: StateFlow<Visita?> = aplicacao.repositorioDeVisitas.observar(visitaId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val score: StateFlow<ScoreDeConformidade?> = combine(visita, roteiroInterno) { visita, roteiro ->
        if (visita != null && roteiro != null) ScoreDeConformidade.de(visita, roteiro) else null
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    init {
        viewModelScope.launch {
            val cabecalho = aplicacao.banco.visitaDao().buscar(visitaId.valor) ?: return@launch
            roteiroInterno.value = aplicacao.repositorioDeVisitas.roteiro(Id(cabecalho.roteiroId))
        }
    }

    /**
     * Resposta rápida direto na lista.
     *
     * Marcar "conforme" é o gesto mais repetido de uma vistoria — quarenta e
     * poucas vezes por visita. Exigir que a pessoa entre no item para dizer que
     * está tudo certo dobraria o tempo da visita sem acrescentar informação.
     */
    fun responderRapido(item: ItemDeRoteiro, resposta: RespostaDeItem) {
        viewModelScope.launch {
            val atual = visita.value ?: return@launch
            val sessao = aplicacao.estadoDaSessao()
            if (!atual.podeEditar(sessao.profissionalId ?: return@launch)) return@launch

            aplicacao.repositorioDeVisitas.responder(
                visitaId = visitaId,
                unidadeId = atual.unidadeId,
                itemId = item.id,
                resposta = resposta,
                comentario = null,
                anexos = emptyList(),
                autoria = sessao.autoria()
            )
        }
    }
}

@Composable
fun TelaChecklist(
    visitaId: Id,
    aoAbrirItem: (Id) -> Unit,
    aoEncerrar: () -> Unit,
    aoVoltar: () -> Unit
) {
    val modelo: ModeloDeChecklist = lembrarModelo { ModeloDeChecklist(it, visitaId) }
    val visita by modelo.visita.collectAsStateWithLifecycle()
    val roteiro by modelo.roteiro.collectAsStateWithLifecycle()
    val score by modelo.score.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    MolduraDoFormulario(larguraMaxima = 900.dp) { amplo ->
        CabecalhoDeTela(
            titulo = "Visita técnica",
            subtitulo = visita?.nomeDaUnidade,
            aoVoltar = aoVoltar,
            acessorio = {
                score?.let { Selo("${it.respondidos}/${it.total}", TomDeSelo.INFO) }
            }
        )

        val roteiroAtual = roteiro ?: return@MolduraDoFormulario
        val visitaAtual = visita ?: return@MolduraDoFormulario
        val scoreAtual = score
        val progresso by animateFloatAsState(
            targetValue = (scoreAtual?.respondidos ?: 0).toFloat() / roteiroAtual.itens.size.coerceAtLeast(1),
            label = "itens respondidos"
        )

        LazyVerticalGrid(columns = GridCells.Fixed(if (amplo) 2 else 1), modifier = Modifier.fillMaxSize()) {
            item(span = { GridItemSpan(maxLineSpan) }) {
                Column {
                Column(Modifier.padding(Medidas.margem)) {
                    // O mockup traz o estabelecimento como campo, e não só como
                    // subtítulo: quem preenche o roteiro atende três unidades no
                    // mesmo dia, e responder pela unidade errada é retrabalho que
                    // só aparece na revisão.
                    Text(roteiroAtual.nome, style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    Text(
                        "${scoreAtual?.respondidos ?: 0} de ${roteiroAtual.itens.size} itens respondidos",
                        style = MaterialTheme.typography.bodyMedium,
                        color = cores.tinta2
                    )
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    BarraDeProgresso(
                        progresso = progresso
                    )
                }
                Regua(forte = true)
                }
            }

            roteiroAtual.blocos.forEach { bloco ->
                item(key = "bloco-$bloco", span = { GridItemSpan(maxLineSpan) }) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(Medidas.margem, Medidas.espaco),
                    ) {
                        Text(bloco, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                        val doBloco = roteiroAtual.itensDoBloco(bloco)
                        val respondidos = doBloco.count { visitaAtual.respostas[it.id] != null }
                        Text(
                            "$respondidos/${doBloco.size}",
                            style = MaterialTheme.typography.labelSmall,
                            color = cores.tinta3
                        )
                    }
                }

                items(roteiroAtual.itensDoBloco(bloco), key = { it.id.valor }) { item ->
                    val resposta = visitaAtual.respostas[item.id]?.resposta
                    Column {
                    LinhaDeLista(
                        titulo = item.titulo,
                        detalhe = item.normaReferencia,
                        marcador = when (resposta) {
                            RespostaDeItem.CONFORME -> cores.ok
                            RespostaDeItem.NAO_CONFORME -> cores.critico
                            RespostaDeItem.NAO_SE_APLICA -> cores.tinta4
                            null -> cores.linha
                        },
                        selo = {
                            Row(horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(4.dp)) {
                                Selo(
                                    texto = when (resposta) {
                                        RespostaDeItem.CONFORME -> "Conforme"
                                        RespostaDeItem.NAO_CONFORME -> "Não conforme"
                                        RespostaDeItem.NAO_SE_APLICA -> "Não se aplica"
                                        null -> "Avaliar"
                                    },
                                    tom = when (resposta) {
                                        RespostaDeItem.CONFORME -> TomDeSelo.OK
                                        RespostaDeItem.NAO_CONFORME -> TomDeSelo.CRITICO
                                        RespostaDeItem.NAO_SE_APLICA -> TomDeSelo.NEUTRO
                                        null -> TomDeSelo.INFO
                                    }
                                )
                            }
                        },
                        aoTocar = { aoAbrirItem(item.id) }
                    )
                    Regua()
                    }
                }
            }

            item(span = { GridItemSpan(maxLineSpan) }) {
                Column {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(Modifier.padding(horizontal = Medidas.margem)) {
                    BotaoPrimario(
                        texto = if (visitaAtual.encerradaEm != null) "Abrir relatório" else "Encerrar visita",
                        habilitado = visitaAtual.encerradaEm != null || scoreAtual?.completo == true,
                        aoTocar = aoEncerrar
                    )
                    if (scoreAtual?.completo != true) {
                        Spacer(Modifier.height(Medidas.espacoCurto))
                        Text(
                            "Faltam ${scoreAtual?.naoRespondidos ?: 0} itens. " +
                                "O relatório só é gerado com o roteiro completo.",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta3
                        )
                    }
                }
                Spacer(Modifier.height(96.dp))
                }
            }
        }
    }
}
