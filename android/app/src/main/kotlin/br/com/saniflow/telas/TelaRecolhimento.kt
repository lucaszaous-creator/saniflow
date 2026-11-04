package br.com.saniflow.telas

import android.content.ClipData
import android.content.Intent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import br.com.saniflow.design.Monoespacada
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.recall.FichaNoRecall
import br.com.saniflow.core.recall.InsumoNoRecall
import br.com.saniflow.core.recall.LoteAtingido
import br.com.saniflow.core.recall.LoteNoRecall
import br.com.saniflow.core.recall.Recall
import br.com.saniflow.core.recall.SituacaoNoRecall
import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.pdf.RelatorioDeRecolhimento
import br.com.saniflow.pdf.RelatorioEmPdf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.io.File
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/**
 * Recolhimento (recall), item 15: do insumo ou do lote ao que foi produzido
 * com ele, em todas as unidades guardadas no aparelho.
 *
 * A regra é a do núcleo ([Recall]): lote → produto → ficha técnica → insumos,
 * com todas as versões da ficha. "Iniciar recolhimento" dá baixa com motivo
 * Recolhimento nos lotes marcados (pela mesma fila das outras baixas) e gera o
 * relatório em PDF com a faixa da consultoria. Só a responsável técnica e a
 * nutricionista iniciam; a consulta fica para quem abre a tela.
 */
class ModeloDeRecolhimento(private val aplicacao: SaniflowApp, private val loteDeOrigem: Id?) : ViewModel() {

    data class Dados(
        val lotes: List<LoteNoRecall> = emptyList(),
        val fichas: List<FichaNoRecall> = emptyList(),
        val insumos: List<InsumoNoRecall> = emptyList(),
        val quantidades: Map<String, Double> = emptyMap(),
        val fornecedores: List<String> = emptyList(),
        val podeRecolher: Boolean = false,
        val carregando: Boolean = true
    )

    data class Resultado(
        val referencia: String,
        val recolhidos: Int,
        val falhas: List<Triple<String, String, String>>,
        val pdf: File? = null,
        val erroDoPdf: String? = null
    )

    private val dadosInternos = MutableStateFlow(Dados())
    val dados: StateFlow<Dados> = dadosInternos.asStateFlow()
    private val gravandoInterno = MutableStateFlow(false)
    val gravando: StateFlow<Boolean> = gravandoInterno.asStateFlow()
    private val resultadoInterno = MutableStateFlow<Resultado?>(null)
    val resultado: StateFlow<Resultado?> = resultadoInterno.asStateFlow()
    private val erroInterno = MutableStateFlow<String?>(null)
    val erro: StateFlow<String?> = erroInterno.asStateFlow()

    init { recarregar() }

    fun recarregar() {
        viewModelScope.launch {
            try {
                val cadastro = aplicacao.banco.cadastroDao()
                val loteDao = aplicacao.banco.loteDao()
                val lotes = mutableListOf<LoteNoRecall>()
                val fichas = mutableListOf<FichaNoRecall>()
                val insumos = mutableListOf<InsumoNoRecall>()
                val quantidades = mutableMapOf<String, Double>()
                for (unidade in cadastro.unidadesAgora()) {
                    val produtos = cadastro.produtosDaUnidade(unidade.id).first().map { it.paraDominio() }
                    val produtoDaFicha = produtos.mapNotNull { p -> p.fichaTecnicaId?.let { it.valor to p.id.valor } }.toMap()
                    cadastro.fichasDaUnidade(unidade.id).first().map { it.paraDominio() }.forEach { f ->
                        fichas += FichaNoRecall(f.id.valor, unidade.id, f.produtoId?.valor ?: produtoDaFicha[f.id.valor], f.nome, f.versao,
                            f.ingredientes.map { it.insumoId.valor })
                    }
                    cadastro.insumosAgora(unidade.id).forEach { i -> insumos += InsumoNoRecall(i.id, unidade.id, i.nome) }
                    loteDao.recentesAgora(unidade.id, 5000).map { it.paraDominio() }.forEach { l ->
                        lotes += LoteNoRecall(l.id.valor, unidade.id, unidade.nome, l.produtoId.valor, l.nomeDoProduto, l.codigo,
                            l.validade.manipuladoEm.toLocalDate(), l.validade.venceEm.toLocalDate(), l.baixa?.motivo?.name)
                        quantidades[l.id.valor] = l.quantidade
                    }
                }
                val sessao = aplicacao.estadoDaSessao()
                val fornecedores = runCatching { aplicacao.fornecedoresLocal.ler()?.fornecedores?.map { it.nome }.orEmpty() }.getOrDefault(emptyList())
                dadosInternos.value = Dados(lotes, fichas, insumos, quantidades, fornecedores,
                    podeRecolher = sessao.autenticado && sessao.perfil in setOf(Perfil.RESPONSAVEL_TECNICA, Perfil.NUTRICIONISTA),
                    carregando = false)
            } catch (cancelamento: CancellationException) {
                throw cancelamento
            } catch (_: Exception) {
                dadosInternos.value = Dados(carregando = false)
                erroInterno.value = "Não foi possível ler os lotes deste aparelho."
            }
        }
    }

    fun origem(): LoteNoRecall? = loteDeOrigem?.let { id -> dados.value.lotes.firstOrNull { it.id == id.valor } }

    fun recolher(
        atingidos: List<LoteAtingido>,
        todos: List<LoteAtingido>,
        insumo: String,
        fornecedor: String?,
        loteDoFornecedor: String?,
        de: LocalDate?,
        motivo: String
    ) {
        if (gravandoInterno.value || atingidos.isEmpty()) return
        gravandoInterno.value = true
        erroInterno.value = null
        viewModelScope.launch {
            try {
                val sessao = aplicacao.estadoDaSessao()
                val agora = LocalDateTime.now()
                val referencia = Recall.referencia(agora.toLocalDate(), agora.hour, agora.minute)
                val textoDoFornecedor = listOfNotNull(fornecedor?.takeIf { it.isNotBlank() }, loteDoFornecedor?.takeIf { it.isNotBlank() }?.let { "lote ${it.trim()}" })
                    .joinToString(", ").ifBlank { null }
                val observacao = Recall.observacaoDaBaixa(referencia, insumo, textoDoFornecedor, motivo)
                val autoria = sessao.autoria()
                val recolhidos = mutableListOf<LoteAtingido>()
                val falhas = mutableListOf<Triple<String, String, String>>()
                for (a in atingidos) {
                    try {
                        aplicacao.repositorioDeLotes.darBaixa(
                            loteId = Id(a.lote.id), motivo = MotivoDeBaixa.RECOLHIMENTO,
                            quantidade = dados.value.quantidades[a.lote.id] ?: 1.0,
                            observacao = observacao, custoEstimado = null, autoria = autoria
                        )
                        recolhidos += a
                    } catch (cancelamento: CancellationException) {
                        throw cancelamento
                    } catch (erro: Exception) {
                        falhas += Triple(a.lote.codigo, a.lote.nomeDaUnidade, erro.message ?: "não foi possível gravar")
                    }
                }
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(aplicacao)
                val marcados = atingidos.map { it.lote.id }.toSet()
                val formato = DateTimeFormatter.ofPattern("dd/MM/yyyy")
                val relatorio = RelatorioDeRecolhimento(
                    referencia = referencia, insumo = insumo, fornecedor = fornecedor?.takeIf { it.isNotBlank() },
                    loteDoFornecedor = loteDoFornecedor?.trim()?.takeIf { it.isNotEmpty() },
                    periodo = de?.let { "de ${it.format(formato)} até hoje" } ?: "todo o histórico do aparelho",
                    decididoPor = sessao.nome, registroProfissional = sessao.registroProfissional,
                    decididoEm = agora.format(DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm")),
                    motivo = motivo.trim(), recolhidos = recolhidos, falhas = falhas,
                    naoMarcados = todos.filter { it.situacao.selecionavel && it.lote.id !in marcados },
                    foraDeUso = todos.filter { !it.situacao.selecionavel }
                )
                val pdf = runCatching { RelatorioEmPdf(aplicacao).gerar(relatorio) }
                resultadoInterno.value = Resultado(referencia, recolhidos.size, falhas, pdf.getOrNull(),
                    pdf.exceptionOrNull()?.let { "A baixa foi gravada, mas o PDF não saiu. Tente gerar de novo." })
                recarregar()
            } catch (cancelamento: CancellationException) {
                throw cancelamento
            } catch (erro: Exception) {
                erroInterno.value = erro.message ?: "Não foi possível iniciar o recolhimento."
            } finally {
                gravandoInterno.value = false
            }
        }
    }

    fun uriDe(arquivo: File) = FileProvider.getUriForFile(aplicacao, "${aplicacao.packageName}.arquivos", arquivo)
}

private enum class Janela(val rotulo: String, val dias: Long?) {
    SETE("7 dias", 7), TRINTA("30 dias", 30), NOVENTA("90 dias", 90), TUDO("Todo o histórico", null)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TelaRecolhimento(loteId: Id?, aoVoltar: () -> Unit, aoAbrirLote: (Id) -> Unit) {
    val modelo: ModeloDeRecolhimento = lembrarModelo { ModeloDeRecolhimento(it, loteId) }
    val dados by modelo.dados.collectAsStateWithLifecycle()
    val gravando by modelo.gravando.collectAsStateWithLifecycle()
    val resultado by modelo.resultado.collectAsStateWithLifecycle()
    val erro by modelo.erro.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val contexto = LocalContext.current
    val hoje = remember { LocalDate.now() }
    val formato = remember { DateTimeFormatter.ofPattern("dd/MM/yyyy") }

    var insumo by remember { mutableStateOf("") }
    var janela by remember { mutableStateOf(Janela.TRINTA) }
    var desdeOLote by remember { mutableStateOf<LocalDate?>(null) }
    var fornecedor by remember { mutableStateOf("") }
    var loteDoFornecedor by remember { mutableStateOf("") }
    var motivo by remember { mutableStateOf("") }
    var desmarcados by remember { mutableStateOf(emptySet<String>()) }
    var confirmando by remember { mutableStateOf(false) }

    val origem = remember(dados) { modelo.origem() }
    LaunchedEffect(origem?.id) { origem?.let { desdeOLote = it.manipuladoEm.minusDays(7) } }
    val de: LocalDate? = desdeOLote ?: janela.dias?.let { hoje.minusDays(it) }
    val rastreaveis = remember(dados) { Recall.insumosRastreaveis(dados.fichas, dados.insumos) }
    val atingidos = remember(dados, insumo, de) {
        if (insumo.isBlank()) emptyList() else Recall.porInsumo(insumo, de, null, dados.lotes, dados.fichas, dados.insumos, hoje)
    }
    val marcados = atingidos.filter { it.situacao.selecionavel && it.lote.id !in desmarcados }

    fun compartilhar(arquivo: File) {
        runCatching {
            val uri = modelo.uriDe(arquivo)
            val envio = Intent(Intent.ACTION_SEND).apply {
                type = "application/pdf"; putExtra(Intent.EXTRA_STREAM, uri)
                clipData = ClipData.newUri(contexto.contentResolver, "Relatório de recolhimento", uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            contexto.startActivity(Intent.createChooser(envio, "Compartilhar relatório de recolhimento"))
        }
    }

    if (confirmando) {
        AlertDialog(onDismissRequest = { if (!gravando) confirmando = false },
            title = { Text(if (marcados.size == 1) "Recolher 1 lote?" else "Recolher ${marcados.size} lotes?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(listOfNotNull(insumo, fornecedor.ifBlank { null }, loteDoFornecedor.ifBlank { null }?.let { "lote $it" }).joinToString(" · "),
                        style = MaterialTheme.typography.bodyMedium)
                    Text(marcados.map { it.lote.nomeDaUnidade }.distinct().joinToString(", "), style = MaterialTheme.typography.bodySmall)
                    Text("Cada lote recebe baixa com motivo Recolhimento, em seu nome e com a hora de agora. A baixa não se desfaz.",
                        style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                }
            },
            confirmButton = {
                TextButton(enabled = !gravando, onClick = {
                    confirmando = false
                    modelo.recolher(marcados, atingidos, insumo, fornecedor, loteDoFornecedor, de, motivo)
                    desmarcados = emptySet(); motivo = ""
                }) { Text(if (marcados.size == 1) "Recolher 1 lote" else "Recolher ${marcados.size} lotes") }
            },
            dismissButton = { TextButton(enabled = !gravando, onClick = { confirmando = false }) { Text("Cancelar") } })
    }

    AreaResponsiva(larguraMaxima = 920.dp) {
        CabecalhoDeTela("Recolhimento", subtitulo = "Do insumo aos lotes produzidos com ele", aoVoltar = aoVoltar)
        if (dados.carregando) {
            EstadoDaArea("Lendo os lotes", "Consultando os registros deste aparelho.", icone = IconeDaArea.HISTORICO)
            return@AreaResponsiva
        }
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 96.dp)) {
            erro?.let { m -> item { Text(m, Modifier.padding(Medidas.margem), color = cores.critico) } }
            resultado?.let { r ->
                item {
                    BlocoDaArea {
                        Text("Recolhimento ${r.referencia}", style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                        Text(buildString {
                            append(if (r.recolhidos == 1) "1 lote recolhido" else "${r.recolhidos} lotes recolhidos")
                            if (r.falhas.isNotEmpty()) append(if (r.falhas.size == 1) ", 1 não gravado" else ", ${r.falhas.size} não gravados")
                            append(". A baixa segue para o servidor na próxima sincronização.")
                        }, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                        r.falhas.forEach { (codigo, unidade, motivoDaFalha) ->
                            Text(buildAnnotatedString {
                                withStyle(SpanStyle(fontFamily = Monoespacada)) { append(codigo) }
                                append(" · $unidade: $motivoDaFalha")
                            }, style = MaterialTheme.typography.bodySmall, color = cores.critico)
                        }
                        r.erroDoPdf?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
                        r.pdf?.let { arquivo -> BotaoPrimario("Compartilhar relatório (PDF)") { compartilhar(arquivo) } }
                    }
                    Regua()
                }
            }
            origem?.let { lote ->
                item {
                    val composicao = Recall.composicao(lote, dados.fichas, dados.insumos)
                    BlocoDaArea {
                        Text(buildAnnotatedString {
                            append("Lote ")
                            withStyle(SpanStyle(fontFamily = Monoespacada)) { append(lote.codigo) }
                            append(" · ${lote.nomeDoProduto}")
                        }, style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                        Text("${lote.nomeDaUnidade} · produzido em ${lote.manipuladoEm.format(formato)}", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                        if (composicao.fichas.isEmpty()) {
                            Text("O produto deste lote não tem ficha técnica ligada, então os ingredientes não são conhecidos. Ligue uma ficha ao produto para rastrear por insumo.",
                                style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                        } else {
                            Text("Ficha: ${composicao.fichas.joinToString(", ")}. Toque num ingrediente para ver os outros lotes produzidos com ele.",
                                style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                composicao.insumos.forEach { nome ->
                                    FilterChip(selected = Recall.chave(nome) == Recall.chave(insumo),
                                        onClick = { insumo = nome; desmarcados = emptySet() }, label = { Text(nome) })
                                }
                            }
                        }
                        Text("O app ainda não registra lote usado como ingrediente de outra produção: o rastreio segue pela ficha técnica.",
                            style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    }
                    Regua()
                }
            }
            item { SecaoDaArea("Insumo", detalhe = if (rastreaveis.isEmpty()) "Nenhum insumo leva a lotes: o recolhimento precisa de fichas com ingredientes ligadas aos produtos." else null) }
            if (rastreaveis.isNotEmpty()) item {
                ChipsDaArea(rastreaveis, rastreaveis.firstOrNull { Recall.chave(it) == Recall.chave(insumo) } ?: "", { it },
                    { insumo = it; desmarcados = emptySet() })
            }
            item { SecaoDaArea("Produção considerada", detalhe = desdeOLote?.let { "Desde ${it.format(formato)}, uma semana antes do lote de origem." }) }
            item {
                ChipsDaArea(Janela.entries, if (desdeOLote != null) null else janela, { it?.rotulo ?: "" },
                    { it?.let { escolhida -> janela = escolhida; desdeOLote = null } })
            }
            item {
                Column(Modifier.padding(horizontal = Medidas.margem, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (dados.fornecedores.isNotEmpty()) {
                        Text("Fornecedor (opcional)", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            dados.fornecedores.forEach { nome ->
                                FilterChip(selected = fornecedor == nome, onClick = { fornecedor = if (fornecedor == nome) "" else nome }, label = { Text(nome) })
                            }
                        }
                    } else {
                        CampoDeFormulario("Fornecedor (opcional)", fornecedor, { fornecedor = it.take(160) })
                    }
                    CampoDeFormulario("Lote do fornecedor (opcional)", loteDoFornecedor, { loteDoFornecedor = it.take(80) }, dica = "Como está na embalagem")
                }
            }
            if (insumo.isNotBlank()) {
                item {
                    val unidades = atingidos.map { it.lote.unidadeId }.distinct().size
                    val semBaixa = atingidos.count { it.situacao.selecionavel }
                    SecaoDaArea("Lotes produzidos com $insumo",
                        detalhe = if (atingidos.isEmpty()) "Nenhum lote produzido com este insumo no período."
                        else "${atingidos.size} ${if (atingidos.size == 1) "lote" else "lotes"} em $unidades ${if (unidades == 1) "unidade" else "unidades"}; $semBaixa ainda sem baixa.")
                }
                items(atingidos, key = { it.lote.id }) { a ->
                    LinhaDoLoteAtingido(a, marcado = a.lote.id !in desmarcados, podeMarcar = dados.podeRecolher && a.situacao.selecionavel,
                        aoMarcar = { marcar -> desmarcados = if (marcar) desmarcados - a.lote.id else desmarcados + a.lote.id },
                        aoAbrir = { aoAbrirLote(Id(a.lote.id)) })
                    Regua()
                }
                if (atingidos.any { it.situacao.selecionavel }) item {
                    Column(Modifier.padding(Medidas.margem), verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                        if (dados.podeRecolher) {
                            CampoDeFormulario("Motivo do recolhimento", motivo, { motivo = it.take(600) }, linhas = 2,
                                dica = "Ex.: fabricante recolheu o lote 4471 do leite",
                                erro = if (motivo.isNotBlank() && motivo.trim().length < 10) "Descreva com pelo menos 10 caracteres." else null)
                            Text("Cada lote marcado recebe baixa com motivo Recolhimento, sai das validades e entra no relatório de perdas.",
                                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                            BotaoPrimario(
                                if (marcados.size == 1) "Iniciar recolhimento (1 lote)" else "Iniciar recolhimento (${marcados.size} lotes)",
                                habilitado = marcados.isNotEmpty() && motivo.trim().length >= 10, emAndamento = gravando
                            ) { confirmando = true }
                        } else {
                            Text("Só a responsável técnica ou a nutricionista iniciam o recolhimento.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                        }
                    }
                }
            }
            item { Spacer(Modifier.height(Medidas.espacoLongo)); BotaoSecundario("Voltar", Modifier.padding(horizontal = Medidas.margem), aoTocar = aoVoltar) }
        }
    }
}

@Composable
private fun LinhaDoLoteAtingido(a: LoteAtingido, marcado: Boolean, podeMarcar: Boolean, aoMarcar: (Boolean) -> Unit, aoAbrir: () -> Unit) {
    val cores = LocalCores.current
    val formato = remember { DateTimeFormatter.ofPattern("dd/MM") }
    Row(Modifier.fillMaxWidth().clickable(onClick = aoAbrir, role = Role.Button).padding(horizontal = Medidas.margem, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically) {
        if (podeMarcar) Checkbox(checked = marcado, onCheckedChange = aoMarcar) else Spacer(Modifier.width(48.dp))
        Column(Modifier.weight(1f)) {
            Text(buildAnnotatedString {
                withStyle(SpanStyle(fontFamily = Monoespacada)) { append(a.lote.codigo) }
                append(" · ${a.lote.nomeDoProduto}")
            }, style = MaterialTheme.typography.titleMedium, color = cores.tinta)
            Text("${a.lote.nomeDaUnidade} · produzido ${a.lote.manipuladoEm.format(formato)} · validade ${a.lote.venceEm.format(formato)}",
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            Text(a.fichas.joinToString(", "), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
        Spacer(Modifier.width(8.dp))
        Selo(a.situacao.rotulo, when (a.situacao) {
            SituacaoNoRecall.ATIVO -> TomDeSelo.OK
            SituacaoNoRecall.VENCIDO -> TomDeSelo.CRITICO
            SituacaoNoRecall.RECOLHIDO -> TomDeSelo.ATENCAO
            SituacaoNoRecall.BAIXADO -> TomDeSelo.NEUTRO
        })
    }
}
