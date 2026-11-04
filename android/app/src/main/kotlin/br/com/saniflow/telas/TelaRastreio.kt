package br.com.saniflow.telas

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.foundation.border
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.BolinhaDeEstado
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.captura.Qr
import br.com.saniflow.core.etiqueta.DadosDaEtiqueta
import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.etiqueta.EtiquetaEmPdf
import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import br.com.saniflow.core.etiqueta.MotivoDeReimpressao
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.pdf.EtiquetaEmPdfNoAparelho
import android.content.ClipData
import android.content.Intent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.core.content.FileProvider
import kotlinx.coroutines.flow.first
import java.io.File
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MovimentoDeLote
import br.com.saniflow.core.modelo.formatoBr
import br.com.saniflow.core.modelo.formatoCompletoBr
import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.core.validade.SituacaoDeValidade
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * Rastreio do lote — o que a leitura do QR abre.
 *
 * Mostra o histórico completo: quem etiquetou, onde guardou, quem conferiu a
 * temperatura e o que aconteceu depois. É esta tela que transforma uma etiqueta
 * colada num pote em rastreabilidade defensável.
 */
class ModeloDeRastreio(
    private val aplicacao: SaniflowApp,
    private val loteId: Id
) : ViewModel() {

    private val falha = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)
    val erro: StateFlow<String?> = falha

    private val lendo = kotlinx.coroutines.flow.MutableStateFlow(true)
    val carregando: StateFlow<Boolean> = lendo
    private val gravandoBaixa = kotlinx.coroutines.flow.MutableStateFlow(false)
    val salvandoBaixa: StateFlow<Boolean> = gravandoBaixa
    val lote: StateFlow<Lote?> = aplicacao.repositorioDeLotes.observar(loteId)
        .onEach { lendo.value = false }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val movimentos: StateFlow<List<MovimentoDeLote>> =
        aplicacao.repositorioDeLotes.movimentos(loteId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun darBaixa(motivo: MotivoDeBaixa, observacao: String?) {
        if (gravandoBaixa.value) return
        gravandoBaixa.value = true
        viewModelScope.launch {
            falha.value = null
            try {
            val atual = lote.value ?: return@launch
            val sessao = aplicacao.estadoDaSessao()
            aplicacao.repositorioDeLotes.darBaixa(
                loteId = loteId,
                motivo = motivo,
                quantidade = atual.quantidade,
                observacao = observacao,
                custoEstimado = custoEstimado(atual),
                autoria = sessao.autoria()
            )
            br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(aplicacao)
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (erro: Exception) {
                falha.value = erro.message ?: "Não foi possível salvar a baixa. Tente novamente."
            } finally {
                gravandoBaixa.value = false
            }
        }
    }

    /**
     * Custo da perda.
     *
     * Sai da ficha técnica quando o produto tem uma. Sem ficha, o custo fica em
     * branco em vez de ser estimado: número inventado num relatório de perdas
     * contamina a única métrica que faz a cozinha mudar de comportamento.
     */
    private suspend fun custoEstimado(lote: Lote): Long? {
        val sessao = aplicacao.estadoDaSessao()
        if (!sessao.perfil.veCusto) return null
        val unidade = sessao.unidadeAtual ?: return null
        val produto = aplicacao.banco.cadastroDao().produto(lote.produtoId.valor) ?: return null
        val fichaId = produto.fichaTecnicaId?.let(::Id) ?: return null
        val ficha = aplicacao.repositorioDeCadastro.fichaCalculadaAgora(fichaId, unidade) ?: return null
        return br.com.saniflow.core.ficha.CustoDoLote.estimar(ficha, lote.quantidade, lote.unidadeDeMedida)
    }

    /** Excluir lote lançado errado: só gestor, com confirmação, e vira exclusão lógica no servidor. */
    val podeExcluir: StateFlow<Boolean> = aplicacao.sessao.estado
        .map { it.autenticado && it.perfil in setOf(br.com.saniflow.core.modelo.Perfil.RESPONSAVEL_TECNICA, br.com.saniflow.core.modelo.Perfil.NUTRICIONISTA) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    fun excluir(aoExcluir: () -> Unit) {
        if (gravandoBaixa.value) return
        gravandoBaixa.value = true
        viewModelScope.launch {
            falha.value = null
            try {
                aplicacao.repositorioDeGestao.excluirLote(loteId, aplicacao.estadoDaSessao().autoria())
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(aplicacao)
                aoExcluir()
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (erro: Exception) {
                falha.value = erro.message ?: "Não foi possível excluir o lote."
            } finally {
                gravandoBaixa.value = false
            }
        }
    }

    // ── Etiqueta em PDF (item 14): diálogo de impressão do Android ou compartilhar ──

    data class PedidoDeEtiqueta(val arquivo: File, val formato: FormatoDeEtiqueta, val compartilhar: Boolean, val titulo: String)

    private val pedidoInterno = kotlinx.coroutines.flow.MutableStateFlow<PedidoDeEtiqueta?>(null)
    val pedidoDeEtiqueta: StateFlow<PedidoDeEtiqueta?> = pedidoInterno
    private val gerandoInterno = kotlinx.coroutines.flow.MutableStateFlow(false)
    val gerandoEtiqueta: StateFlow<Boolean> = gerandoInterno

    /** O recolhimento é decisão da consultoria: responsável técnica e nutricionista, como a exclusão. */
    val podeRecolher: StateFlow<Boolean> get() = podeExcluir

    fun pedidoAtendido() { pedidoInterno.value = null }

    /**
     * Gera o PDF e só então registra a emissão (movimento, contagem e fila).
     * Se o PDF falhar, nada é registrado.
     */
    fun emitirEtiqueta(formato: FormatoDeEtiqueta, copias: Int, posicao: Int, motivo: MotivoDeReimpressao?, compartilhar: Boolean) {
        if (gerandoInterno.value) return
        gerandoInterno.value = true
        viewModelScope.launch {
            falha.value = null
            try {
                val atual = lote.value ?: return@launch
                val conteudo = EtiquetaEmPdf.conteudo(dadosDaEtiqueta(atual), formato)
                val nome = "etiqueta-${atual.codigo.replace(Regex("[^\\w-]+"), "")}-${formato.name.lowercase()}.pdf"
                val arquivo = EtiquetaEmPdfNoAparelho(aplicacao).gerar(conteudo, formato, copias, posicao, nome)
                aplicacao.repositorioDeLotes.registrarEtiquetaEmPdf(loteId, copias, formato.rotulo, motivo, aplicacao.estadoDaSessao().autoria())
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(aplicacao)
                pedidoInterno.value = PedidoDeEtiqueta(arquivo, formato, compartilhar, "Etiqueta ${atual.codigo}")
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (erro: Exception) {
                falha.value = erro.message ?: "Não foi possível gerar a etiqueta. Tente novamente."
            } finally {
                gerandoInterno.value = false
            }
        }
    }

    // ── Impressão direta na térmica (etapa 2) ──

    private val avisoInterno = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)
    /** Frase de andamento da impressão direta: enviando, impresso ou o que fazer. */
    val avisoDeImpressao: StateFlow<String?> = avisoInterno
    private var trabalhoAtual: String? = null

    init {
        viewModelScope.launch {
            br.com.saniflow.impressao.ServicoDeImpressao.ultimoResultado.collect { resultado ->
                if (resultado == null || resultado.trabalhoId != trabalhoAtual) return@collect
                avisoInterno.value = resultado.erro ?: "Etiquetas impressas e registradas no lote."
            }
        }
    }

    /**
     * Põe as etiquetas na fila da impressora padrão e inicia o serviço que
     * imprime. Cada etiqueta que sai fica registrada no lote, com quem imprimiu.
     * Sem impressora escolhida, `faltaImpressora` liga e a tela abre as impressoras.
     */
    private val faltaImpressoraInterno = kotlinx.coroutines.flow.MutableStateFlow(false)
    val faltaImpressora: StateFlow<Boolean> = faltaImpressoraInterno
    fun impressorasAbertas() { faltaImpressoraInterno.value = false }

    fun imprimirNaImpressora(formato: FormatoDeEtiqueta, copias: Int, motivo: MotivoDeReimpressao?) {
        viewModelScope.launch {
            falha.value = null
            if (aplicacao.repositorioDeImpressao.impressoraPadrao() == null) {
                avisoInterno.value = "Escolha a impressora da cozinha para imprimir."
                faltaImpressoraInterno.value = true
                return@launch
            }
            val sessao = aplicacao.estadoDaSessao()
            aplicacao.repositorioDeImpressao.enfileirar(loteId, copias, formato, motivo, sessao.nomeDaUnidadeAtual)
                .onSuccess { trabalho ->
                    trabalhoAtual = trabalho.valor
                    avisoInterno.value = "Enviando para a impressora…"
                    br.com.saniflow.impressao.ServicoDeImpressao.iniciar(aplicacao, trabalho)
                }
                .onFailure { falha.value = it.message ?: "Não foi possível enviar para a impressora." }
        }
    }

    /** O que a etiqueta imprime; alérgicos só quando a ficha do produto os traz. */
    private suspend fun dadosDaEtiqueta(lote: Lote): DadosDaEtiqueta {
        val cadastro = aplicacao.banco.cadastroDao()
        val produto = cadastro.produto(lote.produtoId.valor)
        val fichas = cadastro.fichasDaUnidade(lote.unidadeId.valor).first().filter { !it.arquivado }.map { it.paraDominio() }
            .filter { it.produtoId == lote.produtoId || it.id.valor == produto?.fichaTecnicaId }
            .map { EtiquetaEmPdf.FichaDaEtiqueta(it.id.valor, it.substituiVersao?.valor, it.ingredientes.map { i -> i.insumoId.valor }) }
        val insumos = cadastro.insumosAgora(lote.unidadeId.valor).map { it.paraDominio() }
            .associate { it.id.valor to EtiquetaEmPdf.InsumoDaEtiqueta(it.alergenicos.map { a -> a.name }, it.podeConter.map { a -> a.name }) }
        val (contem, podeConter) = EtiquetaEmPdf.alergicosDoProduto(fichas, insumos)
        return DadosDaEtiqueta(
            nomeDaUnidade = cadastro.unidade(lote.unidadeId.valor)?.nome ?: aplicacao.estadoDaSessao().nomeDaUnidadeAtual,
            nomeDoProduto = lote.nomeDoProduto,
            codigoDoLote = lote.codigo,
            manipuladoEmIso = lote.validade.manipuladoEm.toString(),
            venceEmIso = lote.validade.venceEm.toString(),
            conservacao = lote.validade.conservacao.name,
            responsavelNome = lote.autoria.nome,
            responsavelRegistro = lote.autoria.registroProfissional,
            alergenicos = contem,
            podeConter = podeConter,
            normas = aplicacao.repositorioDeLotes.normasDaUnidade(lote.unidadeId),
            // Congelado: o prazo da regra de descongelamento do produto sai como "após descongelar".
            aposDescongelar = produto?.paraDominio()?.regraPara(br.com.saniflow.core.modelo.Conservacao.DESCONGELAMENTO)
                ?.let { br.com.saniflow.core.etiqueta.PrazoDaEtiqueta(it.quantidade, it.unidade.name) }
        )
    }

    fun uriDe(arquivo: File) = FileProvider.getUriForFile(aplicacao, "${aplicacao.packageName}.arquivos", arquivo)

    suspend fun etiqueta(): EtiquetaDeManipulado? {
        val atual = lote.value ?: return null
        val sessao = aplicacao.estadoDaSessao()
        // Reimpressão sai igual à primeira: a norma estadual vem da unidade.
        return EtiquetaDeManipulado.de(
            atual,
            sessao.nomeDaUnidadeAtual,
            normas = aplicacao.repositorioDeLotes.normasDaUnidade(atual.unidadeId)
        )
    }
}

@Composable
fun TelaRastreio(loteId: Id, aoVoltar: () -> Unit, aoAbrirRecolhimento: ((Id) -> Unit)? = null, aoAbrirImpressoras: (() -> Unit)? = null) {
    val modelo: ModeloDeRastreio = lembrarModelo { ModeloDeRastreio(it, loteId) }
    val erro by modelo.erro.collectAsStateWithLifecycle()
    val carregando by modelo.carregando.collectAsStateWithLifecycle()
    val lote by modelo.lote.collectAsStateWithLifecycle()
    val movimentos by modelo.movimentos.collectAsStateWithLifecycle()
    val salvandoBaixa by modelo.salvandoBaixa.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    var escolhendoMotivo by remember { mutableStateOf(false) }
    var motivoSelecionado by remember(loteId) { mutableStateOf<MotivoDeBaixa?>(null) }
    var observacao by remember(loteId) { mutableStateOf("") }
    val podeExcluir by modelo.podeExcluir.collectAsStateWithLifecycle()
    var confirmandoExclusao by remember(loteId) { mutableStateOf(false) }
    val gerandoEtiqueta by modelo.gerandoEtiqueta.collectAsStateWithLifecycle()
    val pedidoDeEtiqueta by modelo.pedidoDeEtiqueta.collectAsStateWithLifecycle()
    val podeRecolher by modelo.podeRecolher.collectAsStateWithLifecycle()
    // null: fechado; true: compartilhar o PDF; false: abrir a impressão do sistema.
    var etiquetaPara by remember(loteId) { mutableStateOf<Boolean?>(null) }
    var naImpressora by remember(loteId) { mutableStateOf(false) }
    val avisoDeImpressao by modelo.avisoDeImpressao.collectAsStateWithLifecycle()
    val faltaImpressora by modelo.faltaImpressora.collectAsStateWithLifecycle()
    LaunchedEffect(faltaImpressora) {
        if (faltaImpressora) { modelo.impressorasAbertas(); aoAbrirImpressoras?.invoke() }
    }
    val contexto = LocalContext.current
    LaunchedEffect(pedidoDeEtiqueta) {
        val pedido = pedidoDeEtiqueta ?: return@LaunchedEffect
        try {
            if (pedido.compartilhar) {
                val uri = modelo.uriDe(pedido.arquivo)
                val envio = Intent(Intent.ACTION_SEND).apply {
                    type = "application/pdf"; putExtra(Intent.EXTRA_STREAM, uri)
                    clipData = ClipData.newUri(contexto.contentResolver, pedido.titulo, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                contexto.startActivity(Intent.createChooser(envio, "Compartilhar etiqueta"))
            } else {
                EtiquetaEmPdfNoAparelho(contexto).imprimir(contexto, pedido.arquivo, pedido.formato, pedido.titulo)
            }
        } catch (_: Exception) {
        } finally {
            modelo.pedidoAtendido()
        }
    }
    if (naImpressora) {
        lote?.let { atual ->
            DialogoDeEtiqueta(
                reimpressao = atual.etiquetasImpressas > 0,
                jaImpressas = atual.etiquetasImpressas,
                compartilhar = false,
                gerando = false,
                naImpressora = true,
                aoConfirmar = { formato, copias, _, motivo ->
                    naImpressora = false
                    modelo.imprimirNaImpressora(formato, copias, motivo)
                },
                aoCancelar = { naImpressora = false }
            )
        }
    }
    etiquetaPara?.let { compartilhar ->
        lote?.let { atual ->
            DialogoDeEtiqueta(
                reimpressao = atual.etiquetasImpressas > 0,
                jaImpressas = atual.etiquetasImpressas,
                compartilhar = compartilhar,
                gerando = gerandoEtiqueta,
                aoConfirmar = { formato, copias, posicao, motivo ->
                    etiquetaPara = null
                    modelo.emitirEtiqueta(formato, copias, posicao, motivo, compartilhar)
                },
                aoCancelar = { etiquetaPara = null }
            )
        }
    }
    if (confirmandoExclusao) {
        ConfirmacaoDeExclusao(
            titulo = "Excluir lote?",
            texto = "Use só para lote lançado por engano. Para perda ou consumo, registre a baixa: ela entra no relatório de perdas.",
            aoConfirmar = { confirmandoExclusao = false; modelo.excluir(aoVoltar) },
            aoCancelar = { confirmandoExclusao = false }
        )
    }
    LaunchedEffect(lote?.ativo) {
        if (lote?.ativo == false) { motivoSelecionado = null; escolhendoMotivo = false }
    }

    motivoSelecionado?.let { motivo ->
        AlertDialog(onDismissRequest = { if (!salvandoBaixa) motivoSelecionado = null },
            title = { Text("Confirmar baixa") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text("${lote?.nomeDoProduto.orEmpty()} · ${lote?.codigo.orEmpty()}", style = MaterialTheme.typography.bodyMedium)
                    DetalheDaArea("Motivo", motivo.rotulo)
                    Text("A baixa usa toda a quantidade deste lote e permanece no histórico.", style = MaterialTheme.typography.bodySmall)
                    CampoDeFormulario("Observação (opcional)", observacao, { observacao = it },
                        dica = "Contexto para a equipe", linhas = 2, habilitado = !salvandoBaixa)
                    erro?.let { Text(it, color = cores.critico, style = MaterialTheme.typography.bodySmall) }
                }
            },
            confirmButton = { TextButton(enabled = !salvandoBaixa, onClick = {
                modelo.darBaixa(motivo, observacao.trim().takeIf { it.isNotEmpty() })
            }) { Text(if (salvandoBaixa) "Salvando…" else "Confirmar baixa") } },
            dismissButton = { TextButton(enabled = !salvandoBaixa, onClick = { motivoSelecionado = null }) { Text("Cancelar") } })
    }

    AreaResponsiva(larguraMaxima = 920.dp) {
        CabecalhoDeTela(
            titulo = "Rastreio do lote",
            subtitulo = lote?.codigo,
            aoVoltar = aoVoltar,
            acessorio = {
                lote?.let {
                    val situacao = it.situacao(LocalDateTime.now())
                    Selo(
                        texto = if (it.ativo) it.rotuloDePrazo(LocalDateTime.now()) else "baixado",
                        tom = when {
                            !it.ativo -> TomDeSelo.NEUTRO
                            situacao == SituacaoDeValidade.VENCIDO -> TomDeSelo.CRITICO
                            situacao == SituacaoDeValidade.VENCE_EM_48H -> TomDeSelo.ATENCAO
                            else -> TomDeSelo.OK
                        }
                    )
                }
            }
        )

        val atual = lote
        if (atual == null) {
            EstadoDaArea(if (carregando) "Carregando lote" else "Lote não encontrado",
                if (carregando) "Consultando os registros locais." else "Volte às validades para consultar outro registro.",
                icone = IconeDaArea.HISTORICO)
            return@AreaResponsiva
        }

        LazyColumn(Modifier.fillMaxSize()) {
            erro?.let { mensagem -> item { Text(mensagem, Modifier.padding(Medidas.margem), color = cores.critico) } }
            item {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(Medidas.margem),
                    verticalAlignment = Alignment.Top
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            atual.nomeDoProduto,
                            style = MaterialTheme.typography.headlineSmall,
                            color = cores.tinta
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            atual.codigo,
                            style = MaterialTheme.typography.bodyMedium.copy(fontFamily = Monoespacada, fontWeight = FontWeight.SemiBold),
                            color = cores.acento
                        )
                    }
                    Spacer(Modifier.width(Medidas.espaco))
                    Box(
                        Modifier
                            .size(88.dp)
                            .clip(RoundedCornerShape(Medidas.raio2))
                            // O QR fica sempre sobre branco, nos dois temas: é o que o leitor precisa.
                            .background(Color.White)
                            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
                            .padding(4.dp)
                    ) {
                        val imagem = remember(atual.id) {
                            Qr.imagem(EtiquetaDeManipulado.BASE_DO_QR + atual.id.valor, 240)
                        }
                        Image(
                            bitmap = imagem,
                            contentDescription = "QR de rastreio do lote ${atual.codigo}",
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }
                Regua(forte = true)
            }

            item {
                BlocoDaArea {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        DetalheEmMono("Validade", atual.validade.venceEm.toLocalDate().formatoBr(), Modifier.weight(1f),
                            corDoValor = if (atual.situacao(LocalDateTime.now()) == SituacaoDeValidade.VENCIDO) cores.critico else cores.tinta)
                        DetalheEmMono("Manipulação", atual.validade.manipuladoEm.formatoCompletoBr(), Modifier.weight(1f))
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        DetalheEmMono("Quantidade", formatarQuantidade(atual.quantidade, atual.unidadeDeMedida), Modifier.weight(1f))
                        DetalheDaArea("Conservação", atual.validade.conservacao.descricaoEtiqueta.lowercase().replaceFirstChar { it.uppercase() }, Modifier.weight(1f))
                    }
                    DetalheDaArea("Responsável", atual.autoria.rotuloEtiqueta())
                    DetalheDaArea("Etiquetas emitidas", if (atual.etiquetasImpressas == 0) "Nenhuma" else atual.etiquetasImpressas.toString())
                    atual.nomeDoLocal?.let { DetalheDaArea("Armazenamento", it) }
                    atual.baixa?.let { baixa ->
                        DetalheDaArea("Destinação", listOfNotNull(baixa.motivo.rotulo, baixa.observacao).joinToString(" · "), corDoValor = cores.critico)
                    }
                }
            }

            item {
                SecaoDaArea(
                    "Histórico",
                    Modifier.padding(Medidas.margem, Medidas.espaco)
                )
            }

            items(movimentos, key = { it.id.valor }) { movimento ->
                LinhaDoHistorico(movimento)
                Regua()
            }
            if (movimentos.isEmpty()) item {
                Text("Sem movimentos registrados neste aparelho.", Modifier.padding(horizontal = Medidas.margem, vertical = 12.dp),
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }

            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(
                    Modifier.widthIn(max = 460.dp).fillMaxWidth().padding(horizontal = Medidas.margem).animateContentSize(),
                    verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    if (atual.ativo) {
                        BotaoPrimario("Imprimir na impressora", habilitado = !gerandoEtiqueta) { naImpressora = true }
                        avisoDeImpressao?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta2) }
                        BotaoSecundario(if (gerandoEtiqueta) "Gerando etiqueta…" else "Imprimir pelo sistema (PDF)", habilitado = !gerandoEtiqueta) { etiquetaPara = false }
                        BotaoSecundario("Compartilhar PDF da etiqueta", habilitado = !gerandoEtiqueta) { etiquetaPara = true }
                        Text("Na impressora térmica a etiqueta sai direto, com o QR do lote. O PDF sai por qualquer impressora que o celular já usa. Cada emissão fica no histórico do lote.",
                            style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    }
                    if (podeRecolher && aoAbrirRecolhimento != null) {
                        BotaoSecundario("Rastrear ingredientes e recolher") { aoAbrirRecolhimento(loteId) }
                    }
                    if (atual.ativo) {
                        BotaoPrimario(if (escolhendoMotivo) "Fechar motivos" else "Registrar baixa") {
                            escolhendoMotivo = !escolhendoMotivo
                        }
                        AnimatedVisibility(escolhendoMotivo) {
                            SecaoDeFormulario("Motivo da baixa", detalhe = "Escolha o destino e confirme antes de registrar.") {
                            // Recolhimento só nasce na tela de recolhimento, que registra insumo, fornecedor e decisão.
                            MotivoDeBaixa.entries.filter { it != MotivoDeBaixa.RECOLHIMENTO }.forEach { motivo ->
                                BotaoSecundario(motivo.rotulo) {
                                    observacao = ""
                                    motivoSelecionado = motivo
                                }
                            }
                            Text(
                                "A baixa exige motivo e fica registrada com autor, data e hora.",
                                style = MaterialTheme.typography.bodySmall,
                                color = cores.tinta3
                            )
                            }
                        }
                    } else {
                        Text(
                            "Este lote já recebeu baixa. O registro permanece consultável e não " +
                                "pode ser apagado.",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta3
                        )
                    }
                    if (podeExcluir) {
                        TextButton(enabled = !salvandoBaixa, onClick = { confirmandoExclusao = true }) {
                            Text("Excluir lote lançado por engano", color = cores.critico)
                        }
                    }
                    BotaoSecundario("Voltar", aoTocar = aoVoltar)
                }
                Spacer(Modifier.height(96.dp))
            }
        }
    }
}

/** Formato, cópias e, na reimpressão, o motivo. Sem impressora integrada: o PDF vai para o sistema. */
@Composable
private fun DialogoDeEtiqueta(
    reimpressao: Boolean,
    jaImpressas: Int,
    compartilhar: Boolean,
    gerando: Boolean,
    naImpressora: Boolean = false,
    aoConfirmar: (FormatoDeEtiqueta, Int, Int, MotivoDeReimpressao?) -> Unit,
    aoCancelar: () -> Unit
) {
    val cores = LocalCores.current
    var formato by remember { mutableStateOf(FormatoDeEtiqueta.ETIQUETA_60X40) }
    var copias by remember { mutableStateOf("1") }
    var posicao by remember { mutableStateOf("1") }
    var motivo by remember { mutableStateOf<MotivoDeReimpressao?>(null) }
    val nCopias = copias.toIntOrNull()
    val nPosicao = if (formato.emFolhaA4) posicao.toIntOrNull() else 1
    val copiasOk = nCopias != null && nCopias in 1..200
    val posicaoOk = nPosicao != null && nPosicao in 1..formato.porFolha
    val rotuloCurto = { f: FormatoDeEtiqueta ->
        when (f) {
            FormatoDeEtiqueta.ETIQUETA_60X40 -> "60 × 40 mm"
            FormatoDeEtiqueta.ETIQUETA_100X50 -> "100 × 50 mm"
            FormatoDeEtiqueta.A4_21 -> "A4 · 21 por folha"
            FormatoDeEtiqueta.A4_14 -> "A4 · 14 por folha"
        }
    }
    AlertDialog(onDismissRequest = { if (!gerando) aoCancelar() },
        title = { Text(if (reimpressao) "Reimprimir etiqueta" else "Etiqueta do lote") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                if (reimpressao) Text(if (jaImpressas == 1) "Este lote já tem 1 etiqueta emitida." else "Este lote já tem $jaImpressas etiquetas emitidas.",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                Text("Formato", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
                // A térmica imprime etiqueta avulsa; folha A4 é só do PDF.
                val formatos = if (naImpressora) FormatoDeEtiqueta.entries.filterNot { it.emFolhaA4 } else FormatoDeEtiqueta.entries
                br.com.saniflow.design.SeletorDeOpcoes(formatos, formato, rotuloCurto) { escolhido ->
                    formato = escolhido
                    copias = if (escolhido.emFolhaA4) escolhido.porFolha.toString() else "1"
                }
                CampoDeFormulario("Cópias", copias, { copias = it.filter(Char::isDigit).take(3) }, teclado = KeyboardType.Number,
                    erro = if (!copiasOk) "De 1 a 200 cópias." else null)
                if (formato.emFolhaA4) CampoDeFormulario("Primeira posição livre na folha", posicao, { posicao = it.filter(Char::isDigit).take(2) },
                    teclado = KeyboardType.Number, erro = if (!posicaoOk) "De 1 a ${formato.porFolha}." else null)
                if (reimpressao) {
                    Text("Motivo da reimpressão", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
                    MotivoDeReimpressao.entries.forEach { opcao ->
                        Row(Modifier.fillMaxWidth().clickable { motivo = opcao }.padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            androidx.compose.material3.RadioButton(selected = motivo == opcao, onClick = { motivo = opcao })
                            Text(opcao.rotulo, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(enabled = !gerando && copiasOk && posicaoOk && (!reimpressao || motivo != null), onClick = {
                aoConfirmar(formato, nCopias ?: 1, nPosicao ?: 1, motivo)
            }) { Text(when { naImpressora -> "Enviar para a impressora"; compartilhar -> "Gerar e compartilhar"; else -> "Abrir impressão" }) }
        },
        dismissButton = { TextButton(enabled = !gerando, onClick = aoCancelar) { Text("Cancelar") } })
}

@Composable
private fun LinhaDoHistorico(movimento: MovimentoDeLote) {
    val cores = LocalCores.current
    val quando = movimento.autoria.em.atZone(ZoneId.systemDefault()).toLocalDateTime()

    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = false) {}
            .padding(horizontal = Medidas.margem, vertical = 12.dp)
    ) {
        BolinhaDeEstado(cores.acento, Modifier.padding(top = 6.dp))
        Spacer(Modifier.width(Medidas.espaco))
        Column(Modifier.weight(1f)) {
            Text(
                movimento.tipo.rotulo,
                style = MaterialTheme.typography.titleMedium,
                color = cores.tinta
            )
            movimento.detalhe?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
            }
            Text(
                buildAnnotatedString {
                    // Horário e temperatura são dados: saem em mono.
                    withStyle(SpanStyle(fontFamily = Monoespacada)) { append(quando.formatoCompletoBr()) }
                    append(" · ")
                    append(movimento.autoria.nome)
                    movimento.temperatura?.let {
                        append(" · ")
                        withStyle(SpanStyle(fontFamily = Monoespacada)) { append(formatarTemperatura(it)) }
                    }
                    movimento.autoria.onde?.let {
                        append(" · ")
                        append(it.rotulo())
                    }
                },
                style = MaterialTheme.typography.bodySmall,
                color = cores.tinta3
            )
        }
    }
}

/** `DetalheDaArea` com o valor em mono: data, horário e quantidade do lote. */
@Composable
private fun DetalheEmMono(rotulo: String, valor: String, modifier: Modifier = Modifier, corDoValor: Color? = null) {
    val cores = LocalCores.current
    Column(modifier.padding(vertical = 3.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(rotulo, style = MaterialTheme.typography.labelMedium, color = cores.tinta3)
        Text(valor.ifBlank { "Não informado" }, style = MaterialTheme.typography.bodyMedium.copy(fontFamily = Monoespacada),
            color = corDoValor ?: cores.tinta, fontWeight = FontWeight.Medium)
    }
}
