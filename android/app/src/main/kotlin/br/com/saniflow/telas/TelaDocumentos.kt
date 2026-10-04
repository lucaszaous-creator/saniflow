package br.com.saniflow.telas

import android.content.ClipData
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.ResumoDeArea
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CartaoDeMetrica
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
fun TelaDocumentos(aoVoltar: () -> Unit) {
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
                clipData = ClipData.newUri(contexto.contentResolver, "Documento Saniflow", uri)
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
                clipData = ClipData.newUri(contexto.contentResolver, "Dossiê Saniflow", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            contexto.startActivity(Intent.createChooser(compartilhar, "Compartilhar dossiê PDF"))
        }.onFailure {
            modelo.registrarErro("PDF criado, mas não foi possível abrir o compartilhamento: ${it.message.orEmpty()}")
        }
    }

    val pendentes = documentos.count { it.situacao.exigeAcao }
    val vencidos = documentos.count { it.situacao == SituacaoDoDocumento.VENCIDO }

    Column(Modifier.fillMaxSize()) {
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
            item { ResumoDeArea("Documentação pronta para consultar", "Revise os prazos, mantenha os arquivos da unidade organizados e prepare o dossiê de inspeção.") }
            item {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
                    horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    CartaoDeMetrica(
                        rotulo = "Vigentes",
                        valor = documentos.size.toString(),
                        modifier = Modifier.weight(1f)
                    )
                    CartaoDeMetrica(
                        rotulo = "Vencidos",
                        valor = vencidos.toString(),
                        modifier = Modifier.weight(1f),
                        corDoValor = if (vencidos > 0) cores.critico else null
                    )
                    CartaoDeMetrica(
                        rotulo = "Renovar",
                        valor = (pendentes - vencidos).coerceAtLeast(0).toString(),
                        modifier = Modifier.weight(1f),
                        corDoValor = if (pendentes > vencidos) cores.atencao else null
                    )
                }
                Regua(forte = true)
            }

            if (documentos.isEmpty()) {
                item {
                    EstadoVazio(
                        titulo = "Nenhum documento nesta unidade",
                        detalhe = "Os documentos chegam pela sincronização. " +
                            "Enquanto não houver nenhum, o dossiê sai com a lacuna declarada."
                    )
                }
            } else {
                item {
                    RotuloMono("Pasta da unidade", Modifier.padding(Medidas.margem, Medidas.espaco))
                }
                items(documentos, key = { it.documento.id.valor }) { linha ->
                    LinhaDeDocumento(linha)
                    androidx.compose.material3.TextButton(enabled = !baixandoDocumento,
                        onClick = { modelo.abrirDocumento(linha.documento.id) },
                        modifier = Modifier.padding(horizontal = Medidas.margem)) {
                        Text(if (baixandoDocumento) "Preparando PDF…" else "Abrir PDF · disponível offline após baixar")
                    }
                    Regua()
                }
            }

            item { BlocoDoDossie(estado, modelo::gerarDossie) }
        }
    }
}

@Composable
private fun LinhaDeDocumento(linha: DocumentoNaLista) {
    val cores = LocalCores.current
    val versao = if (linha.versoesAnteriores > 0) {
        " · ${linha.versoesAnteriores + 1}ª versão"
    } else {
        ""
    }
    LinhaDeLista(
        titulo = linha.documento.titulo,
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

    Column(Modifier.padding(Medidas.margem)) {
        RotuloMono("Dossiê de inspeção")
        Spacer(Modifier.height(Medidas.espacoCurto))
        Text(
            "Reúne os últimos seis meses de registro da unidade: etiquetas, baixas, " +
                "temperaturas, visitas e documentos vigentes.",
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta3
        )
        Spacer(Modifier.height(Medidas.espaco))

        BotaoPrimario(
            texto = if (estado.gerando) "Reunindo registros…" else "Gerar e compartilhar PDF",
            habilitado = !estado.gerando,
            aoTocar = aoGerar
        )

        estado.erro?.let {
            Spacer(Modifier.height(Medidas.espacoCurto))
            Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico)
        }

        if (dossie != null) {
            Spacer(Modifier.height(Medidas.espacoLongo))
            Text(
                dossie.titulo(),
                style = MaterialTheme.typography.titleMedium,
                color = cores.tinta,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(Medidas.espacoCurto))
            Text(
                "PDF criado · ${dossie.totalDeRegistros} registros · ${dossie.trilha.size} eventos na trilha",
                style = MaterialTheme.typography.bodySmall,
                color = cores.tinta3
            )
            Spacer(Modifier.height(Medidas.espaco))

            dossie.secoes.forEach { secao ->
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

            if (dossie.lacunas.isNotEmpty()) {
                Spacer(Modifier.height(Medidas.espacoCurto))
                Text(
                    "Sem registro no período: ${dossie.lacunas.joinToString().lowercase()}. " +
                        "A lacuna vai declarada na capa do documento.",
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.atencao
                )
            }
        }

        Spacer(Modifier.height(96.dp))
    }
}
