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
import br.com.saniflow.core.appcc.PlanoAppcc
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
 * Plano APPCC da unidade ativa (docs/plano-ondas-1-4.md, item 16), só leitura.
 *
 * Montado no aparelho pelo mesmo gerador do núcleo que o portal espelha, a
 * partir das fichas, dos insumos, dos produtos e dos equipamentos guardados
 * localmente — funciona sem rede. A validação e a assinatura da RT ficam no
 * portal, que guarda o PDF assinado em Documentos; aqui o PDF sai "Pendente de
 * validação", para levar à visita e conferir no local.
 */
class ModeloDoPlanoAppcc(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val carregando: Boolean = true,
        val plano: PlanoAppcc? = null,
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
                cadastro.produtos(unidadeId),
                aplicacao.repositorioDeGestao.equipamentos(unidadeId)
            ) { fichas, arquivadas, insumos, produtos, equipamentos ->
                val unidade = cadastro.unidade(unidadeId) ?: Unidade(unidadeId, sessao.nomeDaUnidadeAtual, Segmento.RESTAURANTE)
                // Só a versão vigente de cada ficha: a anterior fica no histórico, fora do plano.
                val substituidas = fichas.mapNotNull { it.substituiVersao }.toSet()
                val plano = PlanoAppcc.gerar(
                    unidade = unidade,
                    fichas = fichas.filter { it.id !in substituidas },
                    equipamentos = equipamentos,
                    produtos = produtos,
                    insumos = insumos,
                    data = LocalDate.now(),
                    fichasArquivadas = arquivadas.map { it.valor }.toSet()
                )
                Estado(carregando = false, plano = plano)
            }
        }
        .catch { erro ->
            if (erro is CancellationException) throw erro
            emit(Estado(carregando = false, erro = "Não foi possível montar o plano com os dados deste aparelho."))
        }
        .flowOn(Dispatchers.Default)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    private val pdfInterno = MutableStateFlow(Pdf())
    val pdf: StateFlow<Pdf> = pdfInterno.asStateFlow()

    fun gerarPdf() {
        val plano = estado.value.plano ?: return
        if (pdfInterno.value.gerando) return
        pdfInterno.value = Pdf(gerando = true)
        viewModelScope.launch {
            pdfInterno.value = try {
                val nome = aplicacao.sessao.estado.first().nome
                Pdf(arquivo = RelatorioEmPdf(aplicacao).gerar(plano, nome))
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (_: Exception) {
                Pdf(erro = "Não foi possível gerar o PDF do plano. Tente de novo.")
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
fun TelaPlanoAppcc(aoVoltar: () -> Unit) {
    val modelo: ModeloDoPlanoAppcc = lembrarModelo { ModeloDoPlanoAppcc(it) }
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
                clipData = ClipData.newUri(contexto.contentResolver, "Plano APPCC", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            contexto.startActivity(Intent.createChooser(compartilhar, "Compartilhar plano APPCC"))
            modelo.pdfCompartilhado()
        } catch (_: Exception) {
            modelo.erroAoCompartilhar("PDF criado, mas não foi possível abrir o compartilhamento.")
        }
    }

    val plano = estado.plano
    AreaResponsiva(larguraMaxima = 960.dp) {
        CabecalhoDeTela(
            titulo = "Plano APPCC",
            subtitulo = plano?.unidade?.nome ?: "Unidade ativa",
            aoVoltar = aoVoltar,
            acessorio = { if (plano != null) Selo("Pendente de validação", TomDeSelo.ATENCAO) }
        )
        when {
            estado.carregando -> Row(Modifier.padding(Medidas.margem), horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = cores.acento)
                Text("Montando o plano", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
            }
            estado.semUnidade -> EstadoDaArea("Escolha uma unidade", "O plano APPCC é montado para a unidade ativa. Escolha a unidade no Início.")
            estado.erro != null || plano == null -> EstadoDaArea("Plano indisponível", estado.erro ?: "Não foi possível montar o plano.")
            else -> ConteudoDoPlano(plano, pdf, modelo::gerarPdf)
        }
    }
}

@Composable
private fun ConteudoDoPlano(plano: PlanoAppcc, pdf: ModeloDoPlanoAppcc.Pdf, aoGerarPdf: () -> Unit) {
    val cores = LocalCores.current
    val nomeDaEtapa = plano.etapas.associate { it.id to (it.nome + (it.numero?.let { n -> " ($n)" } ?: "")) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            BlocoDaArea {
                Text(
                    "${plano.etapas.size} etapas, ${plano.pccs.size} ${if (plano.pccs.size == 1) "ponto crítico de controle" else "pontos críticos de controle"} " +
                        "e ${plano.produtos.size} ${if (plano.produtos.size == 1) "preparação ou produto" else "preparações e produtos"}.",
                    style = MaterialTheme.typography.headlineSmall, color = cores.tinta
                )
                Text(
                    "Proposta montada das fichas técnicas, dos equipamentos e dos produtos desta unidade. " +
                        "A responsável técnica confere no local, valida e assina pelo portal; o PDF assinado fica em Documentos.",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3
                )
                plano.normaSp?.let { Text("Norma de SP aplicada: $it.", style = MaterialTheme.typography.bodySmall, color = cores.tinta2) }
                BotaoPrimario(texto = "Compartilhar PDF", habilitado = !pdf.gerando, emAndamento = pdf.gerando, aoTocar = aoGerarPdf)
                pdf.erro?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
            }
        }

        if (plano.pendencias.isNotEmpty()) {
            item { SecaoDaArea("O que falta para o plano ficar completo", detalhe = "Corrija no cadastro (fichas, produtos, equipamentos ou unidade) e o plano se atualiza.") }
            items(plano.pendencias, key = { "${it.codigo}:${it.alvoId}:${it.texto.hashCode()}" }) { p ->
                BlocoDaArea {
                    Text(if (p.tipo == "dado") "Falta no cadastro" else "Para a responsável técnica conferir",
                        style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold), color = if (p.tipo == "dado") cores.critico else cores.tinta3)
                    Text(p.texto, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                }
            }
        }

        if (plano.familias.isNotEmpty()) {
            item { SecaoDaArea("Fluxos por família de preparação") }
            items(plano.familias, key = { it.chave }) { f ->
                BlocoDaArea {
                    Text(f.nome, style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                    Text(f.produtos.joinToString(", "), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    Text(f.fluxo.joinToString(" → ") { nomeDaEtapa[it] ?: it }, style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                }
            }
        }

        item { SecaoDaArea("Etapas, perigos e controles", detalhe = "Toque na etapa para ver limite, monitoramento, ação corretiva e registro.") }
        items(plano.etapas, key = { it.id }) { e -> EtapaDoPlano(e) }

        item {
            BlocoDaArea {
                Text(plano.registrosGerais, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                Text(plano.revisao, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                plano.avisos.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
            }
        }
    }
}

@Composable
private fun EtapaDoPlano(e: PlanoAppcc.Etapa) {
    val cores = LocalCores.current
    var aberta by rememberSaveable(e.id) { mutableStateOf(false) }
    BlocoDaArea(Modifier.animateContentSize()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .clickable(role = Role.Button) { aberta = !aberta }
                .semantics { stateDescription = if (aberta) "Aberta" else "Fechada" },
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(e.nome, style = MaterialTheme.typography.titleMedium, color = cores.tinta, fontWeight = FontWeight.SemiBold)
                Text(if (e.comumACozinha) "Comum à cozinha" else e.produtos.joinToString(", "), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
            Selo(if (e.pcc) e.numero ?: "PCC" else "PC", if (e.pcc) TomDeSelo.INFO else TomDeSelo.NEUTRO)
            Icon(if (aberta) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown, contentDescription = null, tint = cores.tinta4)
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            DetalheDaArea("Perigos", e.perigos.joinToString("\n") { "${it.rotuloDoTipo}: ${it.descricao}" })
            DetalheDaArea("Limite crítico", e.limites.joinToString("\n") { "${it.valor} · ${it.descricao} (${it.fonte}${it.aPartirDe?.let { d -> ", a partir de $d" } ?: ""})" }
                .ifEmpty { "Sem limite numérico na norma: a RT define." })
            if (aberta) {
                DetalheDaArea("Medida de controle", e.medidaDeControle)
                DetalheDaArea("Classificação", "${e.decisao.respostas} ${e.decisao.porque}")
                DetalheDaArea("Monitoramento", "${e.monitoramento.oque}\nComo: ${e.monitoramento.como}\nFrequência: ${e.monitoramento.frequencia}\n" +
                    "Quem: ${e.monitoramento.responsavel}\nNo Bopra: ${e.monitoramento.noBopra}")
                DetalheDaArea("Ação corretiva", e.acaoCorretiva)
                DetalheDaArea("Verificação", e.verificacao)
                DetalheDaArea("Registro", e.registro)
                if (e.aConfirmar.isNotEmpty()) DetalheDaArea("A conferir", e.aConfirmar.joinToString("\n"))
            }
        }
    }
}
