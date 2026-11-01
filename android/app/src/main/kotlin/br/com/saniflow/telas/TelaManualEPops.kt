package br.com.saniflow.telas

import android.content.ClipData
import android.content.Intent
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.boaspraticas.EntradaBoasPraticas
import br.com.saniflow.core.boaspraticas.ManualDeBoasPraticas
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.pdf.RelatorioEmPdf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.io.File
import java.time.LocalDate

/**
 * Manual de Boas Práticas e os 4 POPs da unidade ativa (G3 da varredura de
 * concorrentes), só leitura.
 *
 * Montado no aparelho pelo mesmo gerador do núcleo que o portal espelha, com o
 * cadastro guardado localmente (unidade, equipamentos, fichas, insumos,
 * documentos) e a última lista de fornecedores — funciona sem rede. O texto da
 * RT, a validação e a assinatura ficam no portal, que guarda cada PDF assinado
 * em Documentos; aqui o PDF sai "Pendente de validação", para levar à visita.
 */
class ModeloDoManualEPops(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val carregando: Boolean = true,
        val manual: ManualDeBoasPraticas? = null,
        val fornecedoresEm: String? = null,
        val semUnidade: Boolean = false,
        val erro: String? = null
    )

    data class Pdf(val gerando: Boolean = false, val arquivo: File? = null, val erro: String? = null)

    @OptIn(ExperimentalCoroutinesApi::class)
    val estado: StateFlow<Estado> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            val unidadeId = sessao.unidadeAtual ?: return@flatMapLatest flowOf(Estado(carregando = false, semUnidade = true))
            val cadastro = aplicacao.repositorioDeCadastro
            combine(
                cadastro.fichas(unidadeId),
                cadastro.fichasArquivadas(unidadeId),
                cadastro.insumos(unidadeId),
                cadastro.documentos(unidadeId),
                aplicacao.repositorioDeGestao.equipamentos(unidadeId)
            ) { fichas, arquivadas, insumos, documentos, equipamentos ->
                val unidade = cadastro.unidade(unidadeId) ?: Unidade(unidadeId, sessao.nomeDaUnidadeAtual, Segmento.RESTAURANTE)
                val lista = aplicacao.fornecedoresLocal.ler()
                val consultoria = aplicacao.identidadeLocal.ler()?.first?.takeIf { it.personalizada }?.nomeDeExibicao
                // Só a versão vigente de cada ficha: a anterior fica no histórico, fora do manual.
                val substituidas = fichas.mapNotNull { it.substituiVersao }.toSet()
                val manual = ManualDeBoasPraticas.gerar(
                    unidade = unidade,
                    equipamentos = equipamentos,
                    fichas = fichas.filter { it.id !in substituidas },
                    insumos = insumos,
                    documentos = documentos,
                    fornecedores = lista?.fornecedores.orEmpty().map { f ->
                        EntradaBoasPraticas.Fornecedor(f.id, f.nome, f.categorias, f.documentos.map { EntradaBoasPraticas.DocumentoDoFornecedor(it.tipo, it.validade) })
                    },
                    responsavelTecnica = EntradaBoasPraticas.Responsavel(sessao.nome, sessao.registroProfissional),
                    consultoria = consultoria,
                    data = LocalDate.now(),
                    fichasArquivadas = arquivadas.map { it.valor }.toSet()
                )
                Estado(carregando = false, manual = manual, fornecedoresEm = lista?.atualizadaEm)
            }
        }
        .catch { erro ->
            if (erro is CancellationException) throw erro
            emit(Estado(carregando = false, erro = "Não foi possível montar o manual com os dados deste aparelho."))
        }
        .flowOn(Dispatchers.Default)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    private val pdfInterno = MutableStateFlow(Pdf())
    val pdf: StateFlow<Pdf> = pdfInterno.asStateFlow()

    fun gerarPdf() {
        val manual = estado.value.manual ?: return
        if (pdfInterno.value.gerando) return
        pdfInterno.value = Pdf(gerando = true)
        viewModelScope.launch {
            pdfInterno.value = try {
                val nome = aplicacao.sessao.estado.first().nome
                Pdf(arquivo = RelatorioEmPdf(aplicacao).gerar(manual, nome))
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (_: Exception) {
                Pdf(erro = "Não foi possível gerar o PDF. Tente de novo.")
            }
        }
    }

    fun pdfCompartilhado() {
        pdfInterno.value = pdfInterno.value.copy(arquivo = null)
    }

    fun erroAoCompartilhar(mensagem: String) {
        pdfInterno.value = Pdf(erro = mensagem)
    }

    fun uriDe(arquivo: File) = RelatorioEmPdf(aplicacao).uriDe(arquivo)
}

@Composable
fun TelaManualEPops(aoVoltar: () -> Unit) {
    val modelo: ModeloDoManualEPops = lembrarModelo { ModeloDoManualEPops(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val pdf by modelo.pdf.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val contexto = LocalContext.current

    LaunchedEffect(pdf.arquivo?.absolutePath) {
        val arquivo = pdf.arquivo ?: return@LaunchedEffect
        try {
            val uri = modelo.uriDe(arquivo)
            val compartilhar = Intent(Intent.ACTION_SEND).apply {
                type = "application/pdf"
                putExtra(Intent.EXTRA_STREAM, uri)
                clipData = ClipData.newUri(contexto.contentResolver, "Manual e POPs", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            contexto.startActivity(Intent.createChooser(compartilhar, "Compartilhar manual e POPs"))
            modelo.pdfCompartilhado()
        } catch (_: Exception) {
            modelo.erroAoCompartilhar("PDF criado, mas não foi possível abrir o compartilhamento.")
        }
    }

    val manual = estado.manual
    AreaResponsiva(larguraMaxima = 960.dp) {
        CabecalhoDeTela(
            titulo = "Manual e POPs",
            subtitulo = manual?.unidade?.nome ?: "Unidade ativa",
            aoVoltar = aoVoltar,
            acessorio = { if (manual != null) Selo("Pendente de validação", TomDeSelo.ATENCAO) }
        )
        when {
            estado.carregando -> Row(Modifier.padding(Medidas.margem), horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = cores.acento)
                Text("Montando o manual", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
            }
            estado.semUnidade -> EstadoDaArea("Escolha uma unidade", "O manual e os POPs são montados para a unidade ativa. Escolha a unidade no Início.")
            estado.erro != null || manual == null -> EstadoDaArea("Manual indisponível", estado.erro ?: "Não foi possível montar o manual.")
            else -> ConteudoDoManual(manual, estado.fornecedoresEm, pdf, modelo::gerarPdf)
        }
    }
}

@Composable
private fun ConteudoDoManual(manual: ManualDeBoasPraticas, fornecedoresEm: String?, pdf: ModeloDoManualEPops.Pdf, aoGerarPdf: () -> Unit) {
    val cores = LocalCores.current
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            BlocoDaArea {
                Text("Manual de Boas Práticas e ${manual.pops.size} POPs obrigatórios", style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                Text(
                    "Proposta montada com o cadastro desta unidade. A responsável técnica completa os campos de texto, confere no local, " +
                        "valida e assina pelo portal; cada PDF assinado fica em Documentos.",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3
                )
                Text("Normas aplicadas: ${manual.normas.joinToString("; ") { it.texto }}.", style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                Text(
                    fornecedoresEm?.let { "Fornecedores da lista guardada em $it." } ?: "Sem lista de fornecedores no aparelho: abra Fornecedores com sinal para trazer a lista.",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3
                )
                BotaoPrimario(texto = "Compartilhar PDF", habilitado = !pdf.gerando, emAndamento = pdf.gerando, aoTocar = aoGerarPdf)
                pdf.erro?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
            }
        }

        if (manual.pendencias.isNotEmpty()) {
            item { SecaoDaArea("O que falta preencher", detalhe = "Corrija no cadastro e o texto se atualiza. Os campos de texto da RT ficam no portal.") }
            items(manual.pendencias, key = { "${it.codigo}:${it.alvoId}:${it.texto.hashCode()}" }) { p ->
                BlocoDaArea {
                    Text(if (p.tipo == "dado") "Falta no cadastro" else "Para a responsável técnica completar ou conferir",
                        style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold), color = if (p.tipo == "dado") cores.critico else cores.tinta3)
                    Text(p.texto, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                }
            }
        }

        item { SecaoDaArea("Documentos", detalhe = "Toque no documento para ler o texto.") }
        items(manual.documentos, key = { it.id }) { d -> DocumentoDoManual(d) }

        item {
            BlocoDaArea {
                manual.avisos.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
            }
        }
    }
}

@Composable
private fun DocumentoDoManual(d: ManualDeBoasPraticas.Documento) {
    val cores = LocalCores.current
    var aberto by rememberSaveable(d.id) { mutableStateOf(false) }
    val faltam = d.secoes.flatMap { it.complementos }.count { it.valor == null }
    BlocoDaArea(Modifier.animateContentSize()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .clickable(role = Role.Button) { aberto = !aberto }
                .semantics { stateDescription = if (aberto) "Aberto" else "Fechado" },
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(d.titulo, style = MaterialTheme.typography.titleMedium, color = cores.tinta, fontWeight = FontWeight.SemiBold)
                Text(d.base, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
            if (faltam > 0) Selo("$faltam ${if (faltam == 1) "campo da RT" else "campos da RT"}", TomDeSelo.NEUTRO)
            Icon(if (aberto) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown, contentDescription = null, tint = cores.tinta4)
        }
        if (aberto) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                d.secoes.forEach { s ->
                    if (s.paragrafos.isEmpty() && s.tabela == null && s.complementos.isEmpty()) return@forEach
                    val linhas = buildList {
                        s.paragrafos.forEachIndexed { i, p -> add(if (s.numerada) "${i + 1}. $p" else p) }
                        s.tabela?.let { t ->
                            if (t.linhas.isEmpty()) add(t.vazio)
                            t.linhas.forEach { l -> add(t.colunas.zip(l).joinToString(" · ") { (c, v) -> "$c: $v" }) }
                        }
                        s.complementos.forEach { c -> add("${c.rotulo}: ${c.valor ?: "a preencher pela responsável técnica, no portal."}") }
                    }
                    DetalheDaArea(s.titulo, linhas.joinToString("\n"))
                }
            }
        }
    }
}
