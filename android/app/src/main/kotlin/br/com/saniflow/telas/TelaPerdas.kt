package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.relatorio.RelatorioDePerdas
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeLeitura
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.map
import java.time.LocalDate

/**
 * Relatório de perdas.
 *
 * O site diz "a perda por vencimento praticamente parou". Promessa desse tamanho
 * precisa de número, e o número precisa vir do registro, não da memória de quem
 * conta a história.
 *
 * O custo aparece só onde existe ficha técnica. O que não tem ficha é contado em
 * lotes e declarado como tal — inventar um custo médio aqui daria à consultoria
 * um número bonito para mostrar e nenhuma defesa quando alguém perguntasse de
 * onde ele veio.
 */
class ModeloDePerdas(private val aplicacao: SaniflowApp) : ViewModel() {
    val mostraCusto: StateFlow<Boolean> = aplicacao.sessao.estado.map { it.perfil.veCusto }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    private val hoje: LocalDate = LocalDate.now()
    val de: LocalDate = hoje.minusDays(DIAS_DO_PERIODO)

    @OptIn(ExperimentalCoroutinesApi::class)
    val relatorio: StateFlow<RelatorioDePerdas?> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            sessao.unidadeAtual
                ?.let { aplicacao.repositorioDeLotes.relatorioDePerdas(it, de, hoje) }
                ?: flowOf(null)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    private companion object {
        /** Trinta dias: o período que a reunião mensal da consultoria discute. */
        const val DIAS_DO_PERIODO = 30L
    }
}

@Composable
fun TelaPerdas(aoVoltar: () -> Unit) {
    val modelo: ModeloDePerdas = lembrarModelo { ModeloDePerdas(it) }
    val relatorio by modelo.relatorio.collectAsStateWithLifecycle()
    val mostraCusto by modelo.mostraCusto.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    AreaResponsiva(larguraMaxima = 960.dp) {
        CabecalhoDeTela(
            titulo = "Relatório de perdas",
            subtitulo = relatorio?.let { "Período de ${it.periodo}" } ?: "Últimos 30 dias",
            aoVoltar = aoVoltar,
            acessorio = {
                relatorio?.let { Selo(it.indiceFormatado(), tomDoIndice(it)) }
            }
        )

        val dados = relatorio
        if (dados == null) {
            Row(Modifier.padding(Medidas.margem), horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = cores.acento)
                Text("Carregando perdas", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
            }
            return@AreaResponsiva
        }

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
        ) {
            IndicadoresDaArea(listOf(dados.lotesBaixados.toString() to "Lotes baixados", dados.lotesPerdidos.toString() to "Perdas", dados.indiceFormatado() to "Descarte"))
            if (dados.lotesBaixados == 0) EstadoDaArea("Sem baixas neste período", "Quando um lote receber destinação, o resultado aparece aqui.", icone = IconeDaArea.PRODUTO)

            if (mostraCusto) DuasColunasDaArea(principal = {
            BlocoDaArea {
                Text("Impacto das perdas", style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                Spacer(Modifier.height(Medidas.espaco))
                Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoLongo)) {
                    CampoDeLeitura(
                        rotulo = "Perda no período",
                        valor = dados.custoPerdido.formatado(),
                        mono = true,
                        corDoValor = if (dados.custoPerdido.centavos > 0) cores.critico else null
                    )
                    CampoDeLeitura(
                        rotulo = "Sem ficha técnica",
                        valor = "${dados.custoSemFicha} lotes",
                        mono = true
                    )
                }

                Spacer(Modifier.height(Medidas.espaco))
                Text(
                    if (dados.custoSemFicha > 0) {
                        "${dados.custoSemFicha} lotes perdidos não têm ficha técnica e ficam fora do custo. " +
                            "O valor acima é piso, não total."
                    } else {
                        if (dados.lotesPerdidos == 0) "Nenhuma perda registrada no período." else "Todos os lotes perdidos têm ficha técnica vinculada."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis
                )
            }
            }, apoio = {
                MetodologiaDasPerdas(mostraCusto = true)
            }) else MetodologiaDasPerdas(mostraCusto = false)
        }
    }
}

@Composable
private fun MetodologiaDasPerdas(mostraCusto: Boolean) {
    val cores = LocalCores.current
    BlocoDaArea {
        Text("Como calculamos", style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
        Text("Vencimento, avaria e sobra contam como perda. Devoluções e transferências ficam fora. " +
            "O período segue a data de produção do lote." +
            if (mostraCusto) " O custo usa as fichas técnicas vinculadas." else "",
            style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
    }
}

/**
 * Cinco por cento é o limiar que a literatura de UAN trata como aceitável para
 * sobra suja; acima de dez, a operação tem um problema de dimensionamento e não
 * de esquecimento.
 */
private fun tomDoIndice(relatorio: RelatorioDePerdas): TomDeSelo = when {
    relatorio.lotesBaixados == 0 -> TomDeSelo.NEUTRO
    relatorio.indiceDeDescarte >= 0.10 -> TomDeSelo.CRITICO
    relatorio.indiceDeDescarte >= 0.05 -> TomDeSelo.ATENCAO
    else -> TomDeSelo.OK
}
