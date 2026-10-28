package br.com.saniflow.telas

import android.content.ClipData
import android.content.Intent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.collectAsState
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.documento.DocumentoNaLista
import br.com.saniflow.core.documento.SituacaoDoDocumento
import br.com.saniflow.core.relatorio.DossieDeInspecao
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.formatoBr
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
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
import java.io.File
import java.time.Instant
import java.time.LocalDate

/**
 * Documentos da unidade.
 *
 * POP, manual de boas práticas, laudo de água, controle de pragas, alvará. É o
 * achado mais barato que um fiscal encontra: não exige medir nada, não exige
 * testemunha, e derruba a unidade sozinho.
 *
 * A tela abre pelo que está vencendo, não pelo alfabeto. Quem entra aqui quer
 * saber o que precisa renovar — para encontrar um documento específico existe a
 * busca do painel.
 */
class ModeloDeDocumentos(private val aplicacao: SaniflowApp) : ViewModel() {

    private val pdfLocal = MutableStateFlow<File?>(null)
    val pdfDoDocumento = pdfLocal.asStateFlow()
    private val baixando = MutableStateFlow(false)
    val baixandoDocumento = baixando.asStateFlow()

    fun abrirDocumento(id: br.com.saniflow.core.modelo.Id) {
        if (baixando.value) return
        baixando.value = true
        interno.value = interno.value.copy(erro = null)
        viewModelScope.launch {
            try {
                pdfLocal.value = br.com.saniflow.dados.repositorio.ArquivosDeDocumentos(aplicacao).obter(id)
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (erro: Exception) {
                registrarErro(erro.message ?: "Não foi possível abrir o PDF.")
            } finally {
                baixando.value = false
            }
        }
    }

    fun documentoAberto() { pdfLocal.value = null }

    data class Estado(
        val documentos: List<DocumentoNaLista> = emptyList(),
        val dossie: DossieDeInspecao? = null,
        val arquivo: File? = null,
        val erro: String? = null,
        val gerando: Boolean = false
    )

    @OptIn(ExperimentalCoroutinesApi::class)
    val documentos: StateFlow<List<DocumentoNaLista>> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            sessao.unidadeAtual
                ?.let { aplicacao.repositorioDeCadastro.pastaDeDocumentos(it) }
                ?: flowOf(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()

    /**
     * Monta o dossiê dos últimos seis meses.
     *
     * Seis meses porque é o período que a fiscalização costuma pedir, e porque é
     * o que o site mostra no depoimento. Fica explícito na tela para ninguém
     * achar que exportou o histórico inteiro.
     */
    fun gerarDossie() {
        if (interno.value.gerando) return
        interno.value = interno.value.copy(gerando = true, arquivo = null, erro = null)
        viewModelScope.launch {
            try {
                val sessao = aplicacao.estadoDaSessao()
                val unidade = sessao.unidadeAtual
                if (unidade == null) {
                    interno.value = interno.value.copy(
                        gerando = false,
                        erro = "Selecione uma unidade para gerar o dossiê."
                    )
                    return@launch
                }
                val hoje = LocalDate.now()
                val exportavel = aplicacao.repositorioDeCadastro.dossieExportavel(
                    unidadeId = unidade,
                    nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                    de = hoje.minusMonths(MESES_DO_DOSSIE),
                    ate = hoje,
                    geradoPor = sessao.nome.ifBlank { "Equipe" }
                )
                val arquivo = aplicacao.relatorioEmPdf.gerar(exportavel)
                sessao.profissionalId?.let { profissionalId ->
                    runCatching {
                        aplicacao.repositorioDeCadastro.registrarExportacaoDoDossie(
                            unidadeId = unidade,
                            autoria = Autoria(
                                profissionalId = profissionalId,
                                nome = sessao.nome.ifBlank { "Equipe" },
                                registroProfissional = sessao.registroProfissional,
                                em = Instant.now()
                            ),
                            periodo = "${exportavel.resumo.de}–${exportavel.resumo.ate}"
                        )
                    }
                }
                interno.value = Estado(dossie = exportavel.resumo, arquivo = arquivo)
            } catch (falha: Exception) {
                interno.value = interno.value.copy(
                    gerando = false,
                    erro = falha.message?.takeIf(String::isNotBlank)
                        ?.let { "Não foi possível gerar o PDF: $it" }
                        ?: "Não foi possível gerar o PDF. Tente novamente."
                )
            }
        }
    }

    fun uriDe(arquivo: File) = aplicacao.relatorioEmPdf.uriDe(arquivo)

    fun registrarErro(mensagem: String) {
        interno.value = interno.value.copy(erro = mensagem)
    }

    private companion object {
        const val MESES_DO_DOSSIE = 6L
    }
}

@Composable
fun TelaDocumentos(aoVoltar: () -> Unit, aoNovoDocumento: () -> Unit = {}) {
    val app = androidx.compose.ui.platform.LocalContext.current.applicationContext as br.com.saniflow.SaniflowApp
    val sessaoAtual by app.sessao.estado.collectAsState(initial = null)
    val podeCadastrar = sessaoAtual?.let { it.autenticado && !it.perfil.somenteLeitura } == true
    val modelo: ModeloDeDocumentos = lembrarModelo { ModeloDeDocumentos(it) }
    val documentos by modelo.documentos.collectAsStateWithLifecycle()
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val pdfDoDocumento by modelo.pdfDoDocumento.collectAsStateWithLifecycle()
    val baixandoDocumento by modelo.baixandoDocumento.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val contexto = LocalContext.current

    LaunchedEffect(pdfDoDocumento) {
        val arquivo = pdfDoDocumento ?: return@LaunchedEffect
        try {
            val uri = modelo.uriDe(arquivo)
            val abrir = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/pdf")
                clipData = ClipData.newUri(contexto.contentResolver, "Documento Bopra", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            contexto.startActivity(Intent.createChooser(abrir, "Abrir documento PDF"))
        } catch (erro: Exception) {
            modelo.registrarErro("Não foi possível abrir o PDF. Instale um leitor de PDF e tente novamente.")
        } finally {
            modelo.documentoAberto()
        }
    }

    LaunchedEffect(estado.arquivo?.absolutePath) {
        val arquivo = estado.arquivo ?: return@LaunchedEffect
        runCatching {
            val uri = modelo.uriDe(arquivo)
            val compartilhar = Intent(Intent.ACTION_SEND).apply {
                type = "application/pdf"
                putExtra(Intent.EXTRA_STREAM, uri)
                clipData = ClipData.newUri(contexto.contentResolver, "Dossiê Bopra", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            contexto.startActivity(Intent.createChooser(compartilhar, "Compartilhar dossiê PDF"))
        }.onFailure {
            modelo.registrarErro("PDF criado, mas não foi possível abrir o compartilhamento: ${it.message.orEmpty()}")
        }
    }

    val pendentes = documentos.count { it.situacao.exigeAcao }
    val vencidos = documentos.count { it.situacao == SituacaoDoDocumento.VENCIDO }
    var filtro by remember { mutableStateOf("Todos") }
    var documentoSelecionado by remember { mutableStateOf<DocumentoNaLista?>(null) }
    val visiveis = documentos.filter { when (filtro) {
        "A renovar" -> it.situacao.exigeAcao
        "Vencidos" -> it.situacao == SituacaoDoDocumento.VENCIDO
        else -> true
    } }

    documentoSelecionado?.let { linha ->
        AlertDialog(onDismissRequest = { documentoSelecionado = null },
            title = { Text(linha.documento.titulo) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    DetalheDaArea("Tipo", linha.documento.tipo.rotulo)
                    DetalheDaArea("Versão", linha.documento.versao.toString())
                    DetalheDaArea("Emissão", linha.documento.emitidoEm.formatoBr())
                    DetalheDaArea("Validade", linha.documento.venceEm?.formatoBr() ?: "Sem vencimento definido")
                    DetalheDaArea("Situação", linha.rotuloDePrazo())
                    Text(if (linha.documento.arquivo == null) "Esta versão não tem um arquivo PDF vinculado."
                        else "O PDF é baixado e fica disponível neste aparelho para consulta offline.",
                        Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                }
            },
            confirmButton = { TextButton(enabled = !baixandoDocumento && linha.documento.arquivo != null,
                onClick = { documentoSelecionado = null; modelo.abrirDocumento(linha.documento.id) }) { Text("Abrir PDF") } },
            dismissButton = { TextButton(onClick = { documentoSelecionado = null }) { Text("Fechar") } })
    }

    AreaResponsiva {
        val colunas = colunasDaArea()
        CabecalhoDeTela(
            titulo = "Documentos",
            subtitulo = "POP, laudos e alvará, com controle de vencimento",
            aoVoltar = aoVoltar,
            acessorio = {
                if (pendentes > 0) {
                    Selo(
                        texto = "$pendentes a renovar",
                        tom = if (vencidos > 0) TomDeSelo.CRITICO else TomDeSelo.ATENCAO
                    )
                }
            }
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                IndicadoresDaArea(listOf(documentos.size.toString() to "Arquivos", pendentes.toString() to "A renovar"))
                if (podeCadastrar) {
                    androidx.compose.foundation.layout.Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp)) {
                        br.com.saniflow.design.BotaoSecundario("Cadastrar documento", aoTocar = aoNovoDocumento)
                    }
                }
                ChipsDaArea(listOf("Todos", "A renovar", "Vencidos"), filtro, { it }, { filtro = it })
            }
            if (baixandoDocumento) item { SecaoDaArea("Preparando PDF…", detalhe = "O arquivo ficará disponível offline após baixar.") }
            if (visiveis.isEmpty()) {
                item {
                    EstadoDaArea(
                        titulo = if (documentos.isEmpty()) "Nenhum documento nesta unidade" else "Nenhum arquivo nesta seleção",
                        detalhe = if (documentos.isEmpty()) "Arquivos vinculados à unidade aparecem após sincronizar. O dossiê informa as lacunas." else "Consulte os outros filtros da pasta."
                    )
                }
            } else {
                item {
                    SecaoDaArea("Pasta da unidade")
                }
                registrosEmColunas(visiveis, colunas, key = { it.documento.id.valor }) { linha ->
                    LinhaDeDocumento(linha, { documentoSelecionado = linha })
                }
            }

            item { BlocoDoDossie(estado, modelo::gerarDossie) }
        }
    }
}

@Composable
private fun LinhaDeDocumento(linha: DocumentoNaLista, aoAbrir: (() -> Unit)?) {
    val cores = LocalCores.current
    val versao = if (linha.versoesAnteriores > 0) {
        " · ${linha.versoesAnteriores + 1}ª versão"
    } else {
        ""
    }
    CartaoDeRegistro(
        titulo = linha.documento.titulo,
        icone = IconeDaArea.DOCUMENTO,
        aoTocar = aoAbrir,
        detalhe = linha.documento.tipo.rotulo + versao,
        marcador = when (linha.situacao) {
            SituacaoDoDocumento.VENCIDO -> cores.critico
            SituacaoDoDocumento.VENCE_EM_30_DIAS -> cores.atencao
            SituacaoDoDocumento.VENCE_EM_90_DIAS -> cores.info
            else -> cores.ok
        },
        selo = {
            Selo(
                texto = linha.rotuloDePrazo(),
                tom = when (linha.situacao) {
                    SituacaoDoDocumento.VENCIDO -> TomDeSelo.CRITICO
                    SituacaoDoDocumento.VENCE_EM_30_DIAS -> TomDeSelo.ATENCAO
                    SituacaoDoDocumento.VENCE_EM_90_DIAS -> TomDeSelo.INFO
                    else -> TomDeSelo.NEUTRO
                }
            )
        }
    )
}

/**
 * O dossiê exportável.
 *
 * Mostra a contagem por seção e, principalmente, as lacunas. Um dossiê com
 * lacuna é pior que um dossiê curto — a lacuna aparece na inspeção de qualquer
 * jeito, e é melhor descobrir aqui.
 */
@Composable
private fun BlocoDoDossie(estado: ModeloDeDocumentos.Estado, aoGerar: () -> Unit) {
    val cores = LocalCores.current
    val dossie = estado.dossie

    BlocoDaArea(modifier = Modifier.animateContentSize()) {
        Text("Dossiê de inspeção", style = MaterialTheme.typography.titleMedium, color = cores.tinta)
        Spacer(Modifier.height(Medidas.espacoCurto))
        Text(
            "PDF com produção, baixas, temperaturas, visitas e documentos dos últimos seis meses.",
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta3
        )
        Spacer(Modifier.height(Medidas.espaco))

        BotaoPrimario(
            texto = "Gerar e compartilhar PDF",
            habilitado = !estado.gerando,
            emAndamento = estado.gerando,
            aoTocar = aoGerar
        )

        estado.erro?.let {
            Spacer(Modifier.height(Medidas.espacoCurto))
            AvisoDeFormulario(it)
        }

        AnimatedVisibility(dossie != null) {
            val gerado = dossie ?: return@AnimatedVisibility
            Column {
            Spacer(Modifier.height(Medidas.espacoLongo))
            Text(
                gerado.titulo(),
                style = MaterialTheme.typography.titleMedium,
                color = cores.tinta,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(Medidas.espacoCurto))
            Text(
                "PDF criado · ${gerado.totalDeRegistros} registros · ${gerado.trilha.size} eventos na trilha",
                style = MaterialTheme.typography.bodySmall,
                color = cores.tinta3
            )
            Spacer(Modifier.height(Medidas.espaco))

            gerado.secoes.forEach { secao ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(vertical = 6.dp),
                    verticalAlignment = androidx.compose.ui.Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            secao.nome,
                            style = MaterialTheme.typography.bodyMedium,
                            color = cores.tinta,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        secao.observacao?.let {
                            Text(
                                it,
                                style = MaterialTheme.typography.labelSmall,
                                color = cores.tinta3,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                    Spacer(Modifier.width(Medidas.espaco))
                    Selo(
                        texto = secao.quantidade.toString(),
                        tom = if (secao.quantidade == 0) TomDeSelo.ATENCAO else TomDeSelo.NEUTRO
                    )
                }
            }

            if (gerado.lacunas.isNotEmpty()) {
                Spacer(Modifier.height(Medidas.espacoCurto))
                Text(
                    "Sem registro no período: ${gerado.lacunas.joinToString().lowercase()}. " +
                        "A lacuna vai declarada na capa do documento.",
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.atencao
                )
            }
            }
        }

        Spacer(Modifier.height(96.dp))
    }
}
