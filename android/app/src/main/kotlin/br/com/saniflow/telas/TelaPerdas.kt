package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.relatorio.RelatorioDePerdas
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeLeitura
import br.com.saniflow.design.CartaoDeMetrica
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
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
    val cores = LocalCores.current

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Relatório de perdas",
            subtitulo = relatorio?.let { "Período de ${it.periodo}" } ?: "Últimos 30 dias",
            aoVoltar = aoVoltar,
            acessorio = {
                relatorio?.let { Selo(it.indiceFormatado(), tomDoIndice(it)) }
            }
        )

        val dados = relatorio ?: return@Column

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
        ) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
                horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
            ) {
                CartaoDeMetrica(
                    rotulo = "Baixados",
                    valor = dados.lotesBaixados.toString(),
                    modifier = Modifier.weight(1f)
                )
                CartaoDeMetrica(
                    rotulo = "Perdidos",
                    valor = dados.lotesPerdidos.toString(),
                    modifier = Modifier.weight(1f),
                    corDoValor = if (dados.lotesPerdidos > 0) cores.atencao else null
                )
                CartaoDeMetrica(
                    rotulo = "Descarte",
                    valor = dados.indiceFormatado(),
                    modifier = Modifier.weight(1f),
                    corDoValor = when (tomDoIndice(dados)) {
                        TomDeSelo.CRITICO -> cores.critico
                        TomDeSelo.ATENCAO -> cores.atencao
                        else -> cores.ok
                    }
                )
            }
            Regua(forte = true)

            Column(Modifier.padding(Medidas.margem).clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel).padding(Medidas.margem)) {
                RotuloMono("Custo estimado")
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
                        "Todos os lotes perdidos no período têm ficha técnica: o custo acima é o total."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis
                )
            }
            Regua(forte = true)

            Column(Modifier.padding(Medidas.margem).clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel).padding(Medidas.margem)) {
                RotuloMono("Como este número é feito")
                Spacer(Modifier.height(Medidas.espacoCurto))
                Text(
                    "Conta os lotes manipulados no período que receberam baixa, e chama de perda " +
                        "os que foram baixados por vencimento, avaria ou sobra — devolução e " +
                        "transferência não entram. A perda pertence ao mês em que o alimento foi " +
                        "produzido, e não ao mês em que foi descartado.",
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta2
                )
                Spacer(Modifier.height(96.dp))
            }
        }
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
