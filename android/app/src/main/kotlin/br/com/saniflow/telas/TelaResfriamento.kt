package br.com.saniflow.telas

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.temperatura.AnaliseDeResfriamento
import br.com.saniflow.design.BarraDeProgresso
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeLeitura
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId

/**
 * Curva de resfriamento.
 *
 * A mesma informação que aparece na Live Activity do iOS e na notificação
 * persistente do Android: temperatura atual, tempo restante e a curva medida até
 * agora. A projeção avisa quando o ritmo não vai dar conta do limite — antes de
 * estourar, e não depois.
 */
class ModeloDeResfriamento(
    private val aplicacao: SaniflowApp,
    private val resfriamentoId: Id
) : ViewModel() {

    val resfriamento: StateFlow<Resfriamento?> =
        aplicacao.repositorioDeTemperaturas.resfriamento(resfriamentoId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    fun medir(temperatura: Double) {
        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            aplicacao.repositorioDeTemperaturas.medirResfriamento(
                resfriamentoId, temperatura, sessao.autoria()
            )
        }
    }

    fun concluir(temperatura: Double) {
        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            aplicacao.repositorioDeTemperaturas.concluirResfriamento(
                resfriamentoId, temperatura, sessao.autoria()
            )
        }
    }
}

@Composable
fun TelaResfriamento(resfriamentoId: Id, aoVoltar: () -> Unit) {
    val modelo: ModeloDeResfriamento = lembrarModelo { ModeloDeResfriamento(it, resfriamentoId) }
    val resfriamento by modelo.resfriamento.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    var leitura by remember { mutableStateOf("") }
    var agora by remember { mutableStateOf(Instant.now()) }

    // O relógio da tela avança sozinho: um cronômetro que só atualiza ao tocar
    // não é cronômetro.
    LaunchedEffect(resfriamentoId) {
        while (true) {
            agora = Instant.now()
            delay(1_000)
        }
    }

    val atual = resfriamento
    val estado = atual?.let { AnaliseDeResfriamento.estado(it, agora) }

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Resfriamento",
            subtitulo = atual?.nomeDoProduto,
            aoVoltar = aoVoltar,
            acessorio = {
                estado?.let {
                    Selo(
                        texto = it.situacao.rotulo.lowercase(),
                        tom = when (it.situacao) {
                            AnaliseDeResfriamento.Situacao.EM_ANDAMENTO -> TomDeSelo.INFO
                            AnaliseDeResfriamento.Situacao.CONCLUIDO_NO_PRAZO -> TomDeSelo.OK
                            else -> TomDeSelo.CRITICO
                        }
                    )
                }
            }
        )

        if (atual == null || estado == null) return@Column

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
        ) {
            Column(Modifier.padding(Medidas.margem).clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel).padding(Medidas.margem)) {
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(
                        formatarTemperatura(estado.temperaturaAtual),
                        style = MaterialTheme.typography.displaySmall.copy(fontFamily = Monoespacada),
                        color = if (estado.alcancouAlvo) cores.ok else cores.tinta
                    )
                    Spacer(Modifier.width(Medidas.espacoCurto))
                    Text(
                        "alvo ${formatarTemperatura(estado.temperaturaAlvo)}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = cores.tinta3
                    )
                }
                Spacer(Modifier.height(Medidas.espacoCurto))
                Row {
                    Text(
                        estado.rotuloDoRestante(),
                        style = MaterialTheme.typography.headlineSmall.copy(fontFamily = Monoespacada),
                        color = when (estado.situacao) {
                            AnaliseDeResfriamento.Situacao.ESTOURADO -> cores.critico
                            else -> cores.acento
                        }
                    )
                    Text(
                        "  restantes · limite ${atual.limiteEmHoras}h",
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta3
                    )
                }
                Spacer(Modifier.height(Medidas.espaco))
                BarraDeProgresso(
                    progresso = estado.progresso,
                    cor = if (estado.alcancouAlvo) cores.ok else cores.acento
                )

                if (AnaliseDeResfriamento.vaiEstourar(atual, agora)) {
                    Spacer(Modifier.height(Medidas.espaco))
                    Text(
                        "No ritmo atual o processo não chega ao alvo dentro do limite. " +
                            "Considere fracionar em porções menores ou usar o resfriador rápido.",
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.atencao
                    )
                }
            }
            Regua(forte = true)

            Column(Modifier.padding(Medidas.margem).clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel).padding(Medidas.margem)) {
                RotuloMono("Curva medida")
                Spacer(Modifier.height(Medidas.espaco))
                CurvaDeResfriamento(atual)
            }
            Regua()

            Column(Modifier.padding(horizontal = Medidas.margem)) {
                CampoDeLeitura(
                    "Início",
                    atual.iniciadoEm.atZone(ZoneId.systemDefault()).toLocalDateTime()
                        .let { "%02d:%02d".format(it.hour, it.minute) },
                    mono = true
                )
                Regua()
                CampoDeLeitura("Leituras", atual.leituras.size.toString(), mono = true)
                atual.codigoDoLote?.let {
                    Regua()
                    CampoDeLeitura("Lote", it, mono = true)
                }
            }

            if (atual.concluidoEm == null) {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(
                    Modifier.padding(horizontal = Medidas.margem),
                    verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    CampoNumerico(leitura, { leitura = it }, "Temperatura medida em °C")
                    BotaoPrimario(
                        texto = "Registrar medição",
                        habilitado = leitura.paraTemperatura() != null
                    ) {
                        leitura.paraTemperatura()?.let(modelo::medir)
                        leitura = ""
                    }
                    BotaoSecundario(
                        texto = "Concluir resfriamento",
                        habilitado = leitura.paraTemperatura() != null
                    ) {
                        leitura.paraTemperatura()?.let(modelo::concluir)
                        leitura = ""
                    }
                    Text(
                        "Concluir grava a última leitura e encerra o processo. A curva inteira " +
                            "fica no histórico do lote.",
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta3
                    )
                }
            }
            Spacer(Modifier.height(96.dp))
        }
    }
}

/**
 * Desenho da curva.
 *
 * Sem biblioteca de gráfico: são poucos pontos, os eixos são fixos e o desenho
 * direto no Canvas evita trazer uma dependência inteira para uma linha e uma
 * régua.
 */
@Composable
private fun CurvaDeResfriamento(resfriamento: Resfriamento) {
    val cores = LocalCores.current
    val pontos = listOf(
        br.com.saniflow.core.modelo.LeituraDeResfriamento(
            resfriamento.iniciadoEm, resfriamento.temperaturaInicial
        )
    ) + resfriamento.leituras

    Canvas(
        Modifier
            .fillMaxWidth()
            .height(120.dp)
    ) {
        val minima = resfriamento.temperaturaAlvo - 2
        val maxima = resfriamento.temperaturaInicial + 2
        val faixa = (maxima - minima).coerceAtLeast(1.0)

        val inicio = resfriamento.iniciadoEm.epochSecond
        val fim = inicio + resfriamento.limiteEmHoras * 3600L
        val duracao = (fim - inicio).coerceAtLeast(1L)

        fun x(instante: Instant) =
            ((instante.epochSecond - inicio).toFloat() / duracao) * size.width
        fun y(temperatura: Double) =
            (1f - ((temperatura - minima) / faixa).toFloat()) * size.height

        // Linha do alvo.
        drawLine(
            color = cores.linha,
            start = Offset(0f, y(resfriamento.temperaturaAlvo)),
            end = Offset(size.width, y(resfriamento.temperaturaAlvo)),
            strokeWidth = 1f
        )

        if (pontos.size >= 2) {
            val caminho = Path()
            pontos.forEachIndexed { indice, ponto ->
                val px = x(ponto.em).coerceIn(0f, size.width)
                val py = y(ponto.temperatura).coerceIn(0f, size.height)
                if (indice == 0) caminho.moveTo(px, py) else caminho.lineTo(px, py)
            }
            drawPath(
                path = caminho,
                color = cores.acento,
                style = Stroke(width = 2.5f, cap = StrokeCap.Round)
            )
        }

        pontos.forEach { ponto ->
            drawCircle(
                color = cores.acento,
                radius = 3.5f,
                center = Offset(
                    x(ponto.em).coerceIn(0f, size.width),
                    y(ponto.temperatura).coerceIn(0f, size.height)
                )
            )
        }
    }
}
