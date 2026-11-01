package br.com.saniflow.telas

import android.content.Intent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.checklist.EncerramentoDaVisita
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Assinatura
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.SecaoDeFormulario
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Edit
import br.com.saniflow.design.LinhaDeValor
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import java.io.File
import java.time.Instant

/**
 * Encerramento — assinatura na tela e PDF enviado ao cliente.
 *
 * O botão de encerrar só liga quando não há pendência. É a última barreira antes
 * de o documento sair assinado: item sem resposta, não conformidade sem foto ou
 * assinatura faltando bloqueiam aqui, e não depois, na inspeção.
 */
class ModeloDeEncerramento(
    private val aplicacao: SaniflowApp,
    private val visitaId: Id
) : ViewModel() {

    // O ViewModel pertence à entrada desta visita na navegação, sem persistência global.
    val tracos = mutableStateListOf<List<Offset>>()

    // Check-out com localização (G7): o ponto é buscado quando a tela abre, enquanto
    // a assinatura é colhida; sem permissão ou sem sinal fica nulo e nada trava.
    private val pontoDeSaida = viewModelScope.async { runCatching { aplicacao.captura.coordenadaAtual() }.getOrNull() }

    data class Estado(
        val nomeDaUnidade: String = "",
        val score: ScoreDeConformidade? = null,
        val scoreAnterior: Int? = null,
        val naoConformidadesAbertas: Int = 0,
        val pendencias: List<EncerramentoDaVisita.Pendencia> = emptyList(),
        val nomeDeQuemRecebeu: String = "",
        val cargo: String = "",
        val gerando: Boolean = false,
        val encerrada: Boolean = false,
        val pdf: File? = null,
        val erro: String? = null
    ) {
        /**
         * A pendência da assinatura é a única que a própria tela resolve — ela
         * some no instante em que o encerramento acontece. As demais precisam
         * ser resolvidas no roteiro antes de o botão ligar.
         */
        val pendenciasDoRoteiro: List<EncerramentoDaVisita.Pendencia>
            get() = pendencias.filterNot { it.descricao.startsWith("Assinatura") }

        val podeEncerrar: Boolean
            get() = !gerando && !encerrada && pendenciasDoRoteiro.isEmpty() && nomeDeQuemRecebeu.isNotBlank()
    }

    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()

    init {
        viewModelScope.launch {
            try { recarregar() }
            catch (cancelado: kotlinx.coroutines.CancellationException) { throw cancelado }
            catch (erro: Exception) { interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível abrir o relatório.") }
        }
    }

    private suspend fun recarregar() {
        val cabecalho = aplicacao.banco.visitaDao().buscar(visitaId.valor) ?: return
        interno.value = interno.value.copy(nomeDaUnidade = cabecalho.nomeDaUnidade, encerrada = cabecalho.encerradaEm != null)
        if (cabecalho.encerradaEm != null) {
            val sessao = aplicacao.estadoDaSessao()
            val arquivo = aplicacao.repositorioDeVisitas.pdfArquivado(visitaId, requireNotNull(sessao.profissionalId) { "Entre com sua conta para abrir o relatório." })
            interno.value = interno.value.copy(pdf = arquivo)
        }
        val roteiro = aplicacao.repositorioDeVisitas.roteiro(Id(cabecalho.roteiroId)) ?: return
        val respostas = aplicacao.banco.visitaDao().respostasAgora(visitaId.valor)
            .associate { Id(it.itemId) to it.paraDominio() }
        val apontamentos = aplicacao.banco.visitaDao().naoConformidadesAgora(visitaId.valor)

        val visita = cabecalho.paraDominio(
            respostas = respostas,
            naoConformidades = apontamentos.map { it.paraDominio() }
        )

        interno.value = interno.value.copy(
            nomeDaUnidade = cabecalho.nomeDaUnidade,
            encerrada = cabecalho.encerradaEm != null,
            score = ScoreDeConformidade.de(visita, roteiro),
            scoreAnterior = cabecalho.scoreAnterior,
            naoConformidadesAbertas = apontamentos.count { it.fechadaEm == null },
            // Com os anexos resolvidos: item de foto e não conformidade com foto não
            // podem aparecer como pendentes só porque a tela não carregou a evidência.
            pendencias = aplicacao.repositorioDeVisitas.pendenciasDeEncerramento(visitaId)
        )
    }

    fun mudarNome(texto: String) { if (interno.value.encerrada || interno.value.gerando) return; interno.value = interno.value.copy(nomeDeQuemRecebeu = texto) }
    fun mudarCargo(texto: String) { if (interno.value.encerrada || interno.value.gerando) return; interno.value = interno.value.copy(cargo = texto) }

    /**
     * Arquiva o PDF, confirma o encerramento e devolve o arquivo para envio.
     *
     * O PDF é gerado no aparelho: é o que permite entregar o relatório ao cliente
     * ainda no estabelecimento, sem depender de sinal.
     */
    fun encerrar(tracado: ByteArray?) {
        if (!interno.value.podeEncerrar || interno.value.pdf != null) return
        interno.value = interno.value.copy(gerando = true, erro = null)
        viewModelScope.launch {
            try {
                val sessao = aplicacao.estadoDaSessao()

                val assinatura = Assinatura(
                    nomeDeQuemRecebeu = interno.value.nomeDeQuemRecebeu,
                    cargo = interno.value.cargo.takeIf { it.isNotBlank() },
                    tracadoPng = tracado,
                    coletadaEm = Instant.now()
                )

                val arquivo = aplicacao.repositorioDeVisitas.encerrar(
                    visitaId = visitaId,
                    assinatura = assinatura,
                    arquivoDaAssinatura = null,
                    autoria = sessao.autoria(),
                    profissional = sessao.nome,
                    registroProfissional = sessao.registroProfissional,
                    gerarPdf = { aplicacao.relatorioEmPdf.gerar(it) },
                    checkOut = kotlinx.coroutines.withTimeoutOrNull(1_500) { pontoDeSaida.await() }
                )

                if (arquivo == null) {
                    recarregar()
                    interno.value = interno.value.copy(
                        gerando = false,
                        erro = "Ainda há pendência no roteiro. Confira a lista acima."
                    )
                    return@launch
                }

                interno.value = interno.value.copy(encerrada = true, gerando = false, pdf = arquivo)
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(gerando = false, erro = erro.message ?: "Não foi possível gerar e arquivar o PDF. A visita não foi encerrada; tente novamente.")
            }
        }
    }

    fun uriDoPdf(arquivo: File) = aplicacao.relatorioEmPdf.uriDe(arquivo)
}

@Composable
fun TelaEncerramento(visitaId: Id, aoConcluir: () -> Unit, aoVoltar: () -> Unit) {
    val modelo: ModeloDeEncerramento = lembrarModelo { ModeloDeEncerramento(it, visitaId) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val contexto = LocalContext.current
    val tracos = modelo.tracos
    var confirmarLimpeza by remember { mutableStateOf(false) }

    if (confirmarLimpeza) AlertDialog(
        onDismissRequest = { confirmarLimpeza = false },
        title = { Text("Limpar assinatura?") },
        text = { Text("O traço será apagado para que você possa assinar novamente.") },
        confirmButton = { TextButton(onClick = { tracos.clear(); confirmarLimpeza = false }) { Text("Limpar assinatura") } },
        dismissButton = { TextButton(onClick = { confirmarLimpeza = false }) { Text("Manter") } }
    )

    MolduraDoFormulario(larguraMaxima = 720.dp) { amplo ->
        CabecalhoDeTela(
            titulo = "Encerrar visita",
            subtitulo = estado.nomeDaUnidade,
            aoVoltar = aoVoltar,
            acessorio = {
                estado.score?.let { Selo("${it.percentual}%", TomDeSelo.INFO) }
            }
        )

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
        ) {
            // ── Score ─────────────────────────────────────────────────────
            Column(Modifier.padding(Medidas.margem).clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel)
                .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3)).padding(Medidas.margem)) {
                Text("Resumo da visita", style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    // A nota é número grande em Bricolage Grotesque, como nos indicadores.
                    Text("${estado.score?.percentual ?: 0}%", style = MaterialTheme.typography.displayMedium,
                        color = if ((estado.score?.percentual ?: 0) >= 85 && estado.score?.reprovadaPorItemCritico != true) cores.ok else cores.critico)
                    Text(if (estado.score?.ponderado == true) "da pontuação em conformidade, com o peso de cada item" else "dos itens em conformidade",
                        style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                }
                // Item crítico não conforme: a faixa é Crítica, qualquer que seja o percentual.
                estado.score?.motivoDaReprovacao()?.let { motivo ->
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio2)).background(cores.criticoFundo)
                        .border(1.dp, cores.criticoBorda, RoundedCornerShape(Medidas.raio2)).padding(horizontal = 16.dp, vertical = 14.dp)) {
                        Text("$motivo. A visita fica na faixa Crítica, qualquer que seja o percentual, e o relatório diz isso ao cliente.",
                            style = MaterialTheme.typography.bodySmall, color = cores.critico)
                    }
                }
                Spacer(Modifier.height(Medidas.espacoCurto))
                estado.scoreAnterior?.let { anterior ->
                    val delta = (estado.score?.percentual ?: 0) - anterior
                    Text(
                        when {
                            delta > 0 -> "+$delta pontos contra a visita anterior"
                            delta < 0 -> "−${-delta} pontos contra a visita anterior"
                            else -> "estável contra a visita anterior"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = if (delta >= 0) cores.acento else cores.critico
                    )
                }
                Text(
                    "${estado.naoConformidadesAbertas} não conformidades abertas",
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3
                )
            }
            Regua(forte = true)

            // ── Pendências ────────────────────────────────────────────────
            if (estado.pendenciasDoRoteiro.isNotEmpty()) {
                Column(Modifier.padding(Medidas.margem).clip(RoundedCornerShape(Medidas.raio3)).background(cores.criticoFundo)
                    .border(1.dp, cores.criticoBorda, RoundedCornerShape(Medidas.raio3)).padding(Medidas.margem)) {
                    Text("Pendências para concluir", style = MaterialTheme.typography.headlineSmall, color = cores.critico)
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    estado.pendenciasDoRoteiro.take(6).forEach {
                        Text(
                            "· ${it.descricao}",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta2
                        )
                    }
                    if (estado.pendenciasDoRoteiro.size > 6) {
                        Text(
                            "e mais ${estado.pendenciasDoRoteiro.size - 6}",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta3
                        )
                    }
                }
                Regua()
            }

            // ── Assinatura ────────────────────────────────────────────────
            if (!estado.encerrada) SecaoDeFormulario("Recebimento da visita", modifier = Modifier.padding(Medidas.margem),
                detalhe = "Confira os dados de quem recebe e assine abaixo", icone = Icons.Outlined.Edit) {
                CampoDeFormulario(
                    rotulo = "Nome de quem recebe",
                    valor = estado.nomeDeQuemRecebeu,
                    aoMudar = modelo::mudarNome,
                    dica = "Nome completo", habilitado = !estado.gerando
                )
                CampoDeFormulario(
                    rotulo = "Cargo",
                    valor = estado.cargo,
                    aoMudar = modelo::mudarCargo,
                    dica = "Opcional", habilitado = !estado.gerando
                )
                Text("Assinatura do responsável", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
                Text("Assine com o dedo no espaço abaixo.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                AreaDeAssinatura(tracos, habilitado = !estado.gerando)
                Spacer(Modifier.height(Medidas.espacoCurto))
                Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                    BotaoSecundario("Limpar", Modifier.weight(1f), habilitado = tracos.isNotEmpty() && !estado.gerando) { confirmarLimpeza = true }
                }


                // Confirmação do que vai para o documento. O relatório sai
                // assinado com este nome e não volta atrás — ler uma vez antes
                // custa menos que reemitir depois.
                if (estado.nomeDeQuemRecebeu.isNotBlank()) {
                    Spacer(Modifier.height(Medidas.espaco))
                    LinhaDeValor("Recebido por", estado.nomeDeQuemRecebeu)
                    if (estado.cargo.isNotBlank()) {
                        LinhaDeValor("Cargo", estado.cargo)
                    }
                }
            }

            Column(
                Modifier.padding(horizontal = Medidas.margem).animateContentSize(),
                verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
            ) {
                AnimatedVisibility(estado.erro != null) {
                    AvisoDeFormulario(estado.erro.orEmpty())
                }

                if (estado.encerrada && estado.pdf == null) {
                    Text("Esta visita já está encerrada e não tem um PDF disponível neste aparelho. Consulte o arquivo compartilhado anteriormente ou o dossiê da unidade.", color = cores.tinta2)
                }
                val pdf = estado.pdf
                if (pdf == null) {
                    BotaoPrimario(
                        texto = if (estado.gerando) "Gerando relatório…" else "Gerar relatório PDF",
                        habilitado = estado.podeEncerrar,
                        emAndamento = estado.gerando
                    ) {
                        modelo.encerrar(tracos.paraPng())
                    }
                } else {
                    Text(
                        "Relatório arquivado neste aparelho. Você pode reabrir esta visita para compartilhar o mesmo PDF depois. O envio automático do arquivo ao servidor ainda não está disponível.",
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta2
                    )
                    BotaoPrimario("Enviar ao cliente") {
                        val envio = Intent(Intent.ACTION_SEND).apply {
                            type = "application/pdf"
                            putExtra(Intent.EXTRA_STREAM, modelo.uriDoPdf(pdf))
                            putExtra(
                                Intent.EXTRA_SUBJECT,
                                "Relatório de visita técnica · ${estado.nomeDaUnidade}"
                            )
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        contexto.startActivity(Intent.createChooser(envio, "Enviar relatório"))
                    }
                    BotaoSecundario("Concluir", aoTocar = aoConcluir)
                }
            }
            Spacer(Modifier.height(96.dp))
        }
    }
}

/**
 * Área de assinatura.
 *
 * Traço simples com o dedo, sem suavização sofisticada: a assinatura serve para
 * comprovar recebimento, e o que sustenta o documento é o nome digitado somado à
 * data, à hora e à autoria na trilha — não a caligrafia.
 */
@Composable
private fun AreaDeAssinatura(tracos: MutableList<List<Offset>>, habilitado: Boolean = true) {
    val cores = LocalCores.current
    var tracoAtual by remember { mutableStateOf<List<Offset>>(emptyList()) }

    Box(
        Modifier
            .fillMaxWidth()
            .height(160.dp)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.papel)
            .border(1.dp, cores.linhaForte, RoundedCornerShape(Medidas.raio2))
            .pointerInput(habilitado) {
                if (!habilitado) return@pointerInput
                detectDragGestures(
                    onDragStart = { posicao -> tracoAtual = listOf(posicao) },
                    onDrag = { mudanca, _ ->
                        tracoAtual = tracoAtual + mudanca.position
                        mudanca.consume()
                    },
                    onDragEnd = {
                        if (tracoAtual.size > 1) tracos.add(tracoAtual)
                        tracoAtual = emptyList()
                    }
                )
            }
    ) {
        Canvas(Modifier.fillMaxSize()) {
            (tracos + listOf(tracoAtual)).forEach { traco ->
                if (traco.size < 2) return@forEach
                val caminho = Path().apply {
                    moveTo(traco.first().x, traco.first().y)
                    traco.drop(1).forEach { lineTo(it.x, it.y) }
                }
                drawPath(
                    path = caminho,
                    color = cores.tinta,
                    style = Stroke(width = 3.5f, cap = StrokeCap.Round)
                )
            }
        }
        if (tracos.isEmpty() && tracoAtual.isEmpty()) {
            Text(
                "Assine com o dedo",
                Modifier.align(Alignment.Center),
                style = MaterialTheme.typography.bodyMedium,
                color = cores.tinta4
            )
        }
    }
}

/**
 * Converte os traços em PNG para o relatório.
 *
 * Sem traço, devolve `null` — e o encerramento continua possível, porque o nome
 * de quem recebeu e a trilha já identificam o recebimento. Exigir desenho de
 * quem está com a mão ocupada travaria a entrega do documento.
 */
private fun List<List<Offset>>.paraPng(): ByteArray? {
    if (isEmpty()) return null

    val pontos = flatten()
    val minX = pontos.minOf { it.x }
    val minY = pontos.minOf { it.y }
    val largura = (pontos.maxOf { it.x } - minX).coerceAtLeast(1f).toInt() + 20
    val altura = (pontos.maxOf { it.y } - minY).coerceAtLeast(1f).toInt() + 20

    val bitmap = android.graphics.Bitmap.createBitmap(
        largura, altura, android.graphics.Bitmap.Config.ARGB_8888
    )
    val tela = android.graphics.Canvas(bitmap)
    val tinta = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        color = android.graphics.Color.BLACK
        strokeWidth = 3.5f
        style = android.graphics.Paint.Style.STROKE
        strokeCap = android.graphics.Paint.Cap.ROUND
        strokeJoin = android.graphics.Paint.Join.ROUND
    }

    forEach { traco ->
        if (traco.size < 2) return@forEach
        val caminho = android.graphics.Path()
        caminho.moveTo(traco.first().x - minX + 10, traco.first().y - minY + 10)
        traco.drop(1).forEach { caminho.lineTo(it.x - minX + 10, it.y - minY + 10) }
        tela.drawPath(caminho, tinta)
    }

    val saida = java.io.ByteArrayOutputStream()
    bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, saida)
    bitmap.recycle()
    return saida.toByteArray()
}
