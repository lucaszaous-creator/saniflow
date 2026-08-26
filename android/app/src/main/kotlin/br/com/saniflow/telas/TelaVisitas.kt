package br.com.saniflow.telas

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.item
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.SituacaoDaVisita
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.ZoneId

/**
 * Visitas da unidade.
 *
 * Uma visita em andamento sempre aparece no topo e continua exatamente onde
 * parou. Nada é perdido por fechar o aplicativo: cada resposta foi gravada no
 * momento em que foi dada.
 */
class ModeloDeVisitas(private val aplicacao: SaniflowApp) : ViewModel() {

    @OptIn(ExperimentalCoroutinesApi::class)
    val visitas: StateFlow<List<Visita>> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            sessao.unidadeAtual
                ?.let { aplicacao.repositorioDeVisitas.daUnidade(it) }
                ?: flowOf(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    private val abertura = MutableStateFlow<Id?>(null)
    val visitaAberta: StateFlow<Id?> = abertura.asStateFlow()

    fun abrirNovaVisita() {
        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch
            val roteiro = aplicacao.repositorioDeVisitas.roteiro(RoteiroRdc216.roteiro().id)
                ?: RoteiroRdc216.roteiro()

            val visita = aplicacao.repositorioDeVisitas.abrir(
                unidadeId = unidade,
                nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                roteiro = roteiro,
                autoria = sessao.autoria(),
                scoreAnterior = aplicacao.repositorioDeVisitas.scoreDaUltimaVisita(unidade)
            )
            abertura.value = visita.id
        }
    }

    fun limparAbertura() {
        abertura.value = null
    }
}

@Composable
fun TelaVisitas(aoAbrirVisita: (Id) -> Unit) {
    val modelo: ModeloDeVisitas = lembrarModelo { ModeloDeVisitas(it) }
    val visitas by modelo.visitas.collectAsStateWithLifecycle()
    val aberta by modelo.visitaAberta.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    androidx.compose.runtime.LaunchedEffect(aberta) {
        aberta?.let {
            modelo.limparAbertura()
            aoAbrirVisita(it)
        }
    }

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Visitas",
            subtitulo = "Roteiro preenchido offline, item a item"
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                Column(Modifier.padding(Medidas.margem)) {
                    BotaoPrimario("Iniciar visita técnica") { modelo.abrirNovaVisita() }
                }
                Regua(forte = true)
                RotuloMono("Histórico", Modifier.padding(Medidas.margem, Medidas.espaco))
            }

            if (visitas.isEmpty()) {
                item {
                    EstadoVazio(
                        titulo = "Nenhuma visita nesta unidade",
                        detalhe = "A primeira visita cria a linha de base de conformidade para comparar as próximas."
                    )
                }
            } else {
                items(visitas, key = { it.id.valor }) { visita ->
                    val quando = visita.iniciadaEm.atZone(ZoneId.systemDefault()).toLocalDate()
                    LinhaDeLista(
                        titulo = visita.nomeDoRoteiro,
                        detalhe = "%02d/%02d/%04d · %d itens respondidos".format(
                            quando.dayOfMonth, quando.monthValue, quando.year, visita.respostas.size
                        ),
                        marcador = when (visita.situacao) {
                            SituacaoDaVisita.EM_ANDAMENTO, SituacaoDaVisita.RASCUNHO -> cores.atencao
                            else -> cores.ok
                        },
                        selo = {
                            Selo(
                                texto = visita.situacao.rotulo.lowercase(),
                                tom = when (visita.situacao) {
                                    SituacaoDaVisita.EM_ANDAMENTO, SituacaoDaVisita.RASCUNHO -> TomDeSelo.ATENCAO
                                    else -> TomDeSelo.OK
                                }
                            )
                        },
                        aoTocar = { aoAbrirVisita(visita.id) }
                    )
                    Regua()
                }
                item { Spacer(Modifier.height(96.dp)) }
            }
        }
    }
}
