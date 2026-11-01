package br.com.saniflow.telas

import androidx.compose.foundation.Canvas
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.ColumnScope
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.CartaoNoite
import br.com.saniflow.design.BarraNoite
import br.com.saniflow.design.TextoSobreNoite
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
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeLeitura
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.SecaoDeFormulario
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Thermostat
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.catch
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

    data class Operacao(
        val carregado: Boolean = false,
        val salvando: Boolean = false,
        val erro: String? = null,
        val confirmacao: String? = null,
        val gravacoes: Int = 0
    )
    private val interno = MutableStateFlow(Operacao())
    val operacao: StateFlow<Operacao> = interno.asStateFlow()

    val resfriamento: StateFlow<Resfriamento?> =
        aplicacao.repositorioDeTemperaturas.resfriamento(resfriamentoId)
            .onEach { interno.value = interno.value.copy(carregado = true) }
            .catch { erro ->
                if (erro is kotlinx.coroutines.CancellationException) throw erro
                interno.value = interno.value.copy(carregado = true, erro = "Não foi possível carregar o resfriamento. Volte e tente novamente.")
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    fun medir(temperatura: Double) = registrar(temperatura, concluir = false)
    fun concluir(temperatura: Double) = registrar(temperatura, concluir = true)

    private fun registrar(temperatura: Double, concluir: Boolean) {
        if (interno.value.salvando || resfriamento.value?.concluidoEm != null) return
        interno.value = interno.value.copy(salvando = true, erro = null, confirmacao = null)
        viewModelScope.launch {
            try {
                val sessao = aplicacao.estadoDaSessao()
                val resultado = if (concluir) {
                    aplicacao.repositorioDeTemperaturas.concluirResfriamento(resfriamentoId, temperatura, sessao.autoria())
                } else {
                    aplicacao.repositorioDeTemperaturas.medirResfriamento(resfriamentoId, temperatura, sessao.autoria())
                }
                checkNotNull(resultado) { "Este resfriamento não está mais disponível." }
                interno.value = interno.value.copy(
                    confirmacao = if (concluir) "Resfriamento concluído e salvo neste aparelho." else "Medição salva neste aparelho.",
                    gravacoes = interno.value.gravacoes + 1
                )
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível registrar. Confira a leitura e tente novamente.")
            } finally {
                interno.value = interno.value.copy(salvando = false)
            }
        }
    }
}

@Composable
fun TelaResfriamento(resfriamentoId: Id, aoVoltar: () -> Unit) {
    val modelo: ModeloDeResfriamento = lembrarModelo { ModeloDeResfriamento(it, resfriamentoId) }
    val resfriamento by modelo.resfriamento.collectAsStateWithLifecycle()
    val operacao by modelo.operacao.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    var leitura by remember { mutableStateOf("") }
    var agora by remember { mutableStateOf(Instant.now()) }
    LaunchedEffect(operacao.gravacoes) {
        if (operacao.gravacoes > 0) leitura = ""
    }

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

    MolduraDoFormulario(larguraMaxima = 720.dp) { amplo ->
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

        if (atual == null || estado == null) {
            EstadoVazio(
                titulo = if (operacao.carregado) "Resfriamento indisponível" else "Carregando resfriamento",
                detalhe = operacao.erro ?: if (operacao.carregado) "O processo não foi encontrado neste aparelho. Volte à lista de temperaturas." else "Buscando o processo e as medições registradas."
            )
            return@MolduraDoFormulario
        }

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
        ) {
            // Em andamento, o painel é o cartão `noite` da tela, com o progresso em
            // `menta`; concluído ou estourado, volta ao cartão claro (crítico no estouro).
            val emAndamento = estado.situacao == AnaliseDeResfriamento.Situacao.EM_ANDAMENTO
            val estourado = estado.situacao == AnaliseDeResfriamento.Situacao.ESTOURADO
            val painel: @Composable ColumnScope.() -> Unit = {
                val corPrincipal = if (emAndamento) TextoSobreNoite else cores.tinta
                val corDeApoio = if (emAndamento) cores.noiteTexto else cores.tinta3
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(
                        formatarTemperatura(estado.temperaturaAtual),
                        style = MaterialTheme.typography.headlineSmall.copy(fontFamily = Monoespacada),
                        color = if (estado.alcancouAlvo) (if (emAndamento) cores.menta else cores.ok) else corPrincipal
                    )
                    Spacer(Modifier.width(Medidas.espacoCurto))
                    Text(
                        buildAnnotatedString {
                            append("alvo ")
                            withStyle(SpanStyle(fontFamily = Monoespacada)) { append(formatarTemperatura(estado.temperaturaAlvo)) }
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = corDeApoio
                    )
                }
                Spacer(Modifier.height(Medidas.espacoCurto))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        estado.rotuloDoRestante(),
                        style = MaterialTheme.typography.titleMedium.copy(fontFamily = Monoespacada, fontWeight = FontWeight.SemiBold),
                        color = when {
                            estourado -> cores.critico
                            emAndamento -> cores.menta
                            else -> cores.acento
                        }
                    )
                    Text(
                        "  restantes · limite ${atual.limiteEmHoras}h",
                        style = MaterialTheme.typography.bodySmall,
                        color = corDeApoio
                    )
                }
                Spacer(Modifier.height(Medidas.espaco))
                if (emAndamento) {
                    BarraNoite(estado.progresso)
                } else {
                    BarraDeProgresso(
                        progresso = estado.progresso,
                        cor = if (estado.alcancouAlvo) cores.ok else cores.acento
                    )
                }

                if (AnaliseDeResfriamento.vaiEstourar(atual, agora)) {
                    Spacer(Modifier.height(Medidas.espaco))
                    Text(
                        "No ritmo atual o processo não chega ao alvo dentro do limite. " +
                            "Considere fracionar em porções menores ou usar o resfriador rápido.",
                        style = MaterialTheme.typography.bodySmall,
                        color = if (emAndamento) cores.ambar else cores.atencao
                    )
                }
            }
            if (emAndamento) {
                CartaoNoite(Modifier.padding(Medidas.margem)) { Column(content = painel) }
            } else {
                Column(Modifier.padding(Medidas.margem).clip(RoundedCornerShape(Medidas.raio3))
                    .background(if (estourado) cores.criticoFundo else cores.papel)
                    .border(1.dp, if (estourado) cores.criticoBorda else cores.linha, RoundedCornerShape(Medidas.raio3))
                    .padding(Medidas.margem), content = painel)
            }
            Regua(forte = true)

            Column(Modifier.padding(Medidas.margem).clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel)
                .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3)).padding(Medidas.margem)) {
                Text("Evolução da temperatura", style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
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
                CampoDeLeitura("Medições registradas", atual.leituras.size.toString(), mono = true)
                atual.codigoDoLote?.let {
                    Regua()
                    CampoDeLeitura("Lote", it, mono = true)
                }
            }

            Column(Modifier.padding(horizontal = Medidas.margem).animateContentSize()) {
                AnimatedVisibility(operacao.erro != null || operacao.confirmacao != null) {
                    AvisoDeFormulario(operacao.erro ?: operacao.confirmacao.orEmpty(),
                        erro = operacao.erro != null, modifier = Modifier.padding(vertical = 12.dp))
                }
            }

            if (atual.concluidoEm == null) {
                Spacer(Modifier.height(Medidas.espacoLongo))
                SecaoDeFormulario("Nova medição", modifier = Modifier.padding(horizontal = Medidas.margem),
                    detalhe = "Registre a leitura atual antes de concluir", icone = Icons.Outlined.Thermostat) {
                    CampoDeFormulario(
                        rotulo = "Temperatura medida em °C", valor = leitura, aoMudar = { leitura = it },
                        teclado = androidx.compose.ui.text.input.KeyboardType.Decimal,
                        habilitado = !operacao.salvando, icone = Icons.Outlined.Thermostat
                    )
                    BotaoPrimario(
                        texto = if (operacao.salvando) "Registrando…" else "Registrar medição",
                        habilitado = !operacao.salvando && leitura.paraTemperatura() != null,
                        emAndamento = operacao.salvando
                    ) {
                        leitura.paraTemperatura()?.let(modelo::medir)
                    }
                    BotaoSecundario(
                        texto = "Concluir resfriamento",
                        habilitado = !operacao.salvando && leitura.paraTemperatura() != null
                    ) {
                        leitura.paraTemperatura()?.let(modelo::concluir)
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
