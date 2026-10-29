package br.com.saniflow.telas

import android.content.ClipData
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.alergenos.MatrizDeAlergenos
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.pdf.MatrizDeAlergenosEmPdf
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

/**
 * Matriz de alérgenos da unidade ativa (varredura G11), só leitura e sem rede:
 * montada no aparelho pelo núcleo a partir das fichas e dos insumos guardados
 * localmente — a mesma regra do portal e da página pública por QR. O link
 * público é criado e revogado pela gestão no portal.
 */
class ModeloDeAlergenos(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val carregando: Boolean = true,
        val unidade: String = "",
        val matriz: MatrizDeAlergenos.Matriz? = null,
        val semUnidade: Boolean = false,
        val erro: String? = null
    )

    data class Pdf(val gerando: Boolean = false, val arquivo: File? = null, val erro: String? = null)

    @OptIn(ExperimentalCoroutinesApi::class)
    val estado: StateFlow<Estado> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            val unidadeId = sessao.unidadeAtual ?: return@flatMapLatest flowOf(Estado(carregando = false, semUnidade = true))
            val cadastro = aplicacao.repositorioDeCadastro
            combine(cadastro.fichas(unidadeId), cadastro.fichasArquivadas(unidadeId), cadastro.insumos(unidadeId)) { fichas, arquivadas, insumos ->
                Estado(carregando = false, unidade = sessao.nomeDaUnidadeAtual, matriz = matrizDe(fichas, arquivadas, insumos))
            }
        }
        .catch { erro ->
            if (erro is CancellationException) throw erro
            emit(Estado(carregando = false, erro = "Não foi possível montar a matriz com os dados deste aparelho."))
        }
        .flowOn(Dispatchers.Default)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    private val pdfInterno = MutableStateFlow(Pdf())
    val pdf: StateFlow<Pdf> = pdfInterno.asStateFlow()

    fun gerarPdf() {
        val atual = estado.value
        val matriz = atual.matriz ?: return
        if (pdfInterno.value.gerando) return
        pdfInterno.value = Pdf(gerando = true)
        viewModelScope.launch {
            pdfInterno.value = try {
                val nome = aplicacao.sessao.estado.first().nome
                Pdf(arquivo = MatrizDeAlergenosEmPdf(aplicacao).gerar(matriz, atual.unidade, nome))
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (_: Exception) {
                Pdf(erro = "Não foi possível gerar o PDF da matriz. Tente de novo.")
            }
        }
    }

    fun pdfCompartilhado() { pdfInterno.value = pdfInterno.value.copy(arquivo = null) }
    fun erroAoCompartilhar(mensagem: String) { pdfInterno.value = Pdf(erro = mensagem) }
    fun uriDe(arquivo: File) = RelatorioEmPdf(aplicacao).uriDe(arquivo)

    companion object {
        /** Do cadastro local para a regra do núcleo (versão substituída e ficha arquivada saem lá). */
        fun matrizDe(fichas: List<FichaTecnica>, arquivadas: Set<Id>, insumos: List<Insumo>): MatrizDeAlergenos.Matriz =
            MatrizDeAlergenos.montar(
                fichas.map { f ->
                    MatrizDeAlergenos.Ficha(f.id.valor, f.nome, f.versao, f.substituiVersao?.valor, f.id in arquivadas,
                        f.ingredientes.map { it.insumoId.valor })
                },
                insumos.map { i -> MatrizDeAlergenos.Insumo(i.id.valor, i.alergenicos.map { it.name }, i.podeConter.map { it.name }) }
            )
    }
}

@Composable
fun TelaAlergenos(aoVoltar: () -> Unit) {
    val modelo: ModeloDeAlergenos = lembrarModelo { ModeloDeAlergenos(it) }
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
                clipData = ClipData.newUri(contexto.contentResolver, "Matriz de alérgenos", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            contexto.startActivity(Intent.createChooser(compartilhar, "Compartilhar matriz de alérgenos"))
            modelo.pdfCompartilhado()
        } catch (_: Exception) {
            modelo.erroAoCompartilhar("PDF criado, mas não foi possível abrir o compartilhamento.")
        }
    }

    AreaResponsiva(larguraMaxima = 840.dp) {
        CabecalhoDeTela(titulo = "Alérgenos", subtitulo = estado.unidade.ifBlank { "Unidade ativa" }, aoVoltar = aoVoltar)
        val matriz = estado.matriz
        when {
            estado.carregando -> Row(Modifier.padding(Medidas.margem), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = cores.acento)
                Text("Montando a matriz", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
            }
            estado.semUnidade -> EstadoDaArea("Escolha uma unidade", "A matriz de alérgenos é montada para a unidade ativa. Escolha a unidade no Início.")
            estado.erro != null || matriz == null -> EstadoDaArea("Matriz indisponível", estado.erro ?: "Não foi possível montar a matriz.")
            else -> ConteudoDaMatriz(matriz, pdf, modelo::gerarPdf)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ConteudoDaMatriz(matriz: MatrizDeAlergenos.Matriz, pdf: ModeloDeAlergenos.Pdf, aoGerarPdf: () -> Unit) {
    val cores = LocalCores.current
    var filtro by rememberSaveable { mutableStateOf(listOf<String>()) }
    val opcoes = matriz.grupos.filter { it.codigo in listOf("GLUTEN", "LEITE", "OVOS", "SOJA", "AMENDOIM", "PEIXES", "CRUSTACEOS", "CASTANHAS") || it.codigo in matriz.gruposComOcorrencia }
    val visiveis = if (filtro.isEmpty()) matriz.linhas else matriz.sem(filtro)
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            BlocoDaArea {
                Text("Informação conforme fichas técnicas cadastradas; em caso de alergia grave, confirme com a equipe.",
                    style = MaterialTheme.typography.bodyMedium, color = cores.tinta, fontWeight = FontWeight.SemiBold)
                Text("Montada das fichas vigentes e dos insumos deste aparelho (RDC 727/2022). O QR para o salão é criado pela gestão no portal.",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                BotaoPrimario(texto = "Compartilhar PDF", habilitado = !pdf.gerando, emAndamento = pdf.gerando, aoTocar = aoGerarPdf)
                pdf.erro?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
            }
        }
        item {
            BlocoDaArea {
                Text("Mostrar só preparações sem", style = MaterialTheme.typography.labelLarge, color = cores.tinta2)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    opcoes.forEach { g ->
                        FilterChip(selected = g.codigo in filtro, onClick = { filtro = if (g.codigo in filtro) filtro - g.codigo else filtro + g.codigo },
                            label = { Text(g.rotulo.lowercase()) })
                    }
                }
                Text(
                    when {
                        matriz.linhas.isEmpty() -> "Nenhuma ficha técnica vigente nesta unidade."
                        filtro.isEmpty() -> "${matriz.linhas.size} ${if (matriz.linhas.size == 1) "preparação" else "preparações"}."
                        else -> "${visiveis.size} de ${matriz.linhas.size} sem ${filtro.joinToString(", ") { matriz.rotulo(it).lowercase() }}. Ficha incompleta fica fora do filtro."
                    },
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3
                )
            }
        }
        items(visiveis) { l ->
            val descricao = buildString {
                append(l.nome)
                if (l.contem.isNotEmpty()) append(". Contém ").append(l.contem.joinToString(", ") { matriz.rotulo(it) })
                if (l.podeConter.isNotEmpty()) append(". Pode conter ").append(l.podeConter.joinToString(", ") { matriz.rotulo(it) })
                if (l.incompleta) append(". Ficha incompleta")
            }
            BlocoDaArea(Modifier.semantics(mergeDescendants = true) { contentDescription = descricao }) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(l.nome, style = MaterialTheme.typography.titleMedium, color = cores.tinta, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    if (l.incompleta) Selo("Ficha incompleta", TomDeSelo.ATENCAO)
                }
                if (l.contem.isNotEmpty()) DetalheDaArea("Contém", l.contem.joinToString(", ") { matriz.rotulo(it) }, corDoValor = cores.critico)
                if (l.podeConter.isNotEmpty()) DetalheDaArea("Pode conter", l.podeConter.joinToString(", ") { matriz.rotulo(it) })
                if (l.contem.isEmpty() && l.podeConter.isEmpty()) Text(
                    if (l.incompleta) "Há ingrediente sem insumo cadastrado: confirme antes de servir." else "Nenhum alérgeno declarado nos insumos.",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
        }
    }
}
