package br.com.saniflow.telas

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.clickable
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import br.com.saniflow.design.Monoespacada
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.ocorrencia.CategoriaDeOcorrencia
import br.com.saniflow.core.ocorrencia.RegraDaOcorrencia
import br.com.saniflow.core.ocorrencia.SituacaoDaOcorrencia
import br.com.saniflow.dados.local.JsonDoAplicativo
import br.com.saniflow.dados.local.OcorrenciaEntidade
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Ocorrências e reclamações (G8): reclamação de cliente, suspeita de DTA,
 * corpo estranho, falta de energia ou de água.
 *
 * A equipe da cozinha registra mesmo sem sinal: grava no aparelho e sobe na
 * próxima sincronização. A responsável técnica e a nutricionista acompanham,
 * iniciam a investigação e encerram com a conclusão (também no portal). O
 * cliente só lê. O id nasce quando o formulário abre.
 */
class ModeloDeOcorrencias(private val app: SaniflowApp) : ViewModel() {

    data class LoteDaOcorrencia(val id: String, val codigo: String, val produto: String)
    data class Nota(val texto: String?, val situacao: SituacaoDaOcorrencia?, val autorNome: String, val emMillis: Long?, val pendente: Boolean)
    data class Linha(
        val registro: OcorrenciaEntidade,
        val categoria: CategoriaDeOcorrencia,
        val situacao: SituacaoDaOcorrencia,
        val lotes: List<LoteDaOcorrencia>,
        val notas: List<Nota>
    )
    data class Estado(
        val carregando: Boolean = true,
        val unidadeId: Id? = null,
        val nomeDaUnidade: String = "",
        val podeRegistrar: Boolean = false,
        val gestao: Boolean = false,
        val linhas: List<Linha> = emptyList(),
        val lotesDisponiveis: List<LoteDaOcorrencia> = emptyList()
    )

    @OptIn(ExperimentalCoroutinesApi::class)
    val estado: StateFlow<Estado> = app.sessao.estado.flatMapLatest { sessao ->
        val unidade = sessao.unidadeAtual ?: return@flatMapLatest flowOf(Estado(carregando = false))
        app.banco.ocorrenciaDao().daUnidade(unidade.valor).mapLatest { registros ->
            val loteDao = app.banco.loteDao()
            val ativos = runCatching { loteDao.ativosAgora(unidade.valor) }.getOrDefault(emptyList())
                .map { LoteDaOcorrencia(it.id, it.codigo, it.nomeDoProduto) }
            val porId = ativos.associateBy { it.id }.toMutableMap()
            Estado(
                carregando = false,
                unidadeId = unidade,
                nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                podeRegistrar = sessao.autenticado && !sessao.perfil.somenteLeitura,
                gestao = sessao.perfil == Perfil.RESPONSAVEL_TECNICA || sessao.perfil == Perfil.NUTRICIONISTA,
                linhas = registros.mapNotNull { r ->
                    val categoria = CategoriaDeOcorrencia.entries.firstOrNull { it.name == r.categoria } ?: return@mapNotNull null
                    val situacao = SituacaoDaOcorrencia.entries.firstOrNull { it.name == r.situacao } ?: SituacaoDaOcorrencia.ABERTA
                    val lotes = textos(r.lotesJson).map { id ->
                        porId[id] ?: (loteDao.buscar(id)?.let { LoteDaOcorrencia(it.id, it.codigo, it.nomeDoProduto) }
                            ?: LoteDaOcorrencia(id, "Lote fora do aparelho", "")).also { porId[id] = it }
                    }
                    Linha(r, categoria, situacao, lotes, notas(r.notasJson))
                },
                lotesDisponiveis = ativos
            )
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    /** Id do registro em edição: nasce quando o formulário abre e fica até o envio dar certo. */
    var rascunho: Id? = null
        private set

    fun abrirFormulario(): Id = rascunho ?: Id.novo().also { rascunho = it }
    fun descartarFormulario() { rascunho = null }

    fun registrar(categoria: CategoriaDeOcorrencia?, descricao: String, ocorridoEmMillis: Long, lotes: List<String>,
                  aoConcluir: () -> Unit, aoFalhar: (String) -> Unit) = executar(aoFalhar) {
        val sessao = app.estadoDaSessao()
        val unidade = requireNotNull(sessao.unidadeAtual) { "Escolha a unidade antes de registrar." }
        app.repositorioDeOcorrencias.registrar(abrirFormulario(), unidade, categoria, descricao, ocorridoEmMillis, lotes, sessao.autoria())
        rascunho = null
        aoConcluir()
    }

    fun acrescentarNota(id: String, texto: String, aoConcluir: () -> Unit, aoFalhar: (String) -> Unit) = executar(aoFalhar) {
        app.repositorioDeOcorrencias.acrescentarNota(Id(id), texto, app.estadoDaSessao().autoria())
        aoConcluir()
    }

    fun mudarSituacao(id: String, depois: SituacaoDaOcorrencia, conclusao: String?, aoConcluir: () -> Unit, aoFalhar: (String) -> Unit) =
        executar(aoFalhar) {
            app.repositorioDeOcorrencias.mudarSituacao(Id(id), depois, conclusao, app.estadoDaSessao().autoria())
            aoConcluir()
        }

    private fun executar(aoFalhar: (String) -> Unit, bloco: suspend () -> Unit) {
        viewModelScope.launch {
            try { bloco() }
            catch (cancelado: CancellationException) { throw cancelado }
            catch (erro: Exception) { aoFalhar(erro.message ?: "Não foi possível salvar no aparelho.") }
        }
    }

    private companion object {
        fun textos(json: String): List<String> = runCatching {
            (JsonDoAplicativo.parseToJsonElement(json) as JsonArray).mapNotNull { it.jsonPrimitive.contentOrNull }
        }.getOrDefault(emptyList())

        fun notas(json: String): List<Nota> = runCatching {
            (JsonDoAplicativo.parseToJsonElement(json) as JsonArray).mapNotNull { elemento ->
                val o = elemento as? JsonObject ?: return@mapNotNull null
                fun t(chave: String) = o[chave]?.jsonPrimitive?.contentOrNull
                Nota(
                    texto = t("texto"),
                    situacao = t("situacao")?.let { s -> SituacaoDaOcorrencia.entries.firstOrNull { it.name == s } },
                    autorNome = t("autorNome") ?: "Equipe",
                    emMillis = o["emMillis"]?.jsonPrimitive?.longOrNull,
                    pendente = o["pendente"]?.jsonPrimitive?.booleanOrNull == true
                ).takeIf { it.texto != null || it.situacao != null }
                    ?: Nota(if (o.containsKey("lotesIds")) "Lotes envolvidos atualizados" else "Ação corretiva definida: ${t("acaoCorretiva") ?: ""}",
                        null, t("autorNome") ?: "Equipe", o["emMillis"]?.jsonPrimitive?.longOrNull, false)
            }
        }.getOrDefault(emptyList())
    }
}

private val QUANDO = DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm")
private fun quando(millis: Long?): String = millis?.let { Instant.ofEpochMilli(it).atZone(ZoneId.systemDefault()).format(QUANDO) } ?: "—"

private fun tomDa(situacao: SituacaoDaOcorrencia) = when (situacao) {
    SituacaoDaOcorrencia.ABERTA -> TomDeSelo.ATENCAO
    SituacaoDaOcorrencia.EM_INVESTIGACAO -> TomDeSelo.INFO
    SituacaoDaOcorrencia.ENCERRADA -> TomDeSelo.OK
}

@Composable
fun TelaOcorrencias(aoVoltar: () -> Unit, aoAbrirLote: (Id) -> Unit) {
    val modelo: ModeloDeOcorrencias = lembrarModelo { ModeloDeOcorrencias(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    var aberta by rememberSaveable { mutableStateOf<String?>(null) }
    var formulario by rememberSaveable { mutableStateOf(false) }
    var aviso by remember { mutableStateOf<String?>(null) }

    BackHandler(enabled = aberta != null || formulario) {
        if (formulario) { formulario = false } else aberta = null
    }

    MolduraDoFormulario(larguraMaxima = 900.dp) {
        CabecalhoDeTela("Ocorrências", subtitulo = estado.nomeDaUnidade.ifBlank { "Reclamações e incidentes" },
            aoVoltar = { when { formulario -> formulario = false; aberta != null -> aberta = null; else -> aoVoltar() } })
        aviso?.let {
            Text(it, Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto),
                style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold), color = cores.ok)
        }
        val linha = aberta?.let { id -> estado.linhas.firstOrNull { it.registro.id == id } }
        when {
            formulario -> FormularioDeOcorrencia(modelo, estado,
                aoConcluir = { formulario = false; aviso = "Ocorrência registrada. Sobe para a consultoria na próxima sincronização." },
                aoCancelar = { formulario = false })
            linha != null -> DetalheDaOcorrencia(modelo, estado, linha, aoAbrirLote) { aviso = it }
            estado.carregando -> EstadoVazio("Carregando", "Buscando as ocorrências guardadas no aparelho.")
            estado.unidadeId == null -> EstadoVazio("Escolha uma unidade", "As ocorrências são registradas por unidade.")
            else -> LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(start = Medidas.margem, end = Medidas.margem, bottom = 96.dp)) {
                if (estado.podeRegistrar) item {
                    BotaoPrimario("Registrar ocorrência") { modelo.abrirFormulario(); aviso = null; formulario = true }
                    Text("Funciona sem internet: fica no aparelho e sobe na próxima sincronização.",
                        Modifier.padding(top = 6.dp), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                }
                if (estado.linhas.isEmpty()) item {
                    EstadoVazio("Nenhuma ocorrência nesta unidade",
                        if (estado.podeRegistrar) "Reclamação de cliente, suspeita de DTA, corpo estranho ou falta de energia: registre assim que acontecer."
                        else "As ocorrências registradas pela equipe aparecem aqui.",
                        modifier = Modifier.padding(top = 10.dp), comMargem = false)
                }
                items(estado.linhas, key = { it.registro.id }) { item -> CartaoDaOcorrencia(item) { aviso = null; aberta = item.registro.id } }
            }
        }
    }
}

@Composable
private fun CartaoDaOcorrencia(linha: ModeloDeOcorrencias.Linha, aoAbrir: () -> Unit) {
    val cores = LocalCores.current
    CartaoDoInicio(aoTocar = aoAbrir) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(linha.categoria.rotulo, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                Selo(linha.situacao.rotulo, tomDa(linha.situacao))
            }
            Text(linha.registro.descricao, style = MaterialTheme.typography.bodyMedium, color = cores.tinta2, maxLines = 2)
            Text(listOfNotNull(quando(linha.registro.ocorridoEmMillis), linha.registro.autorNome?.let { "por $it" },
                "aguardando envio".takeIf { linha.registro.pendente }).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall, color = if (linha.registro.pendente) cores.atencao else cores.tinta3)
            if (linha.categoria.grave && linha.situacao != SituacaoDaOcorrencia.ENCERRADA) Selo("Grave: investigar hoje", TomDeSelo.CRITICO)
        }
    }
}

/** Atalhos de horário: a cozinha registra na hora ou pouco depois, sem relógio na mão. */
private enum class HorarioDaOcorrencia(val rotulo: String, val minutosAtras: Long) {
    AGORA("Agora", 0), MEIA_HORA("Há 30 min", 30), UMA_HORA("Há 1 h", 60), DUAS_HORAS("Há 2 h", 120),
    QUATRO_HORAS("Há 4 h", 240), ONTEM("Ontem, nesta hora", 24 * 60)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FormularioDeOcorrencia(
    modelo: ModeloDeOcorrencias,
    estado: ModeloDeOcorrencias.Estado,
    aoConcluir: () -> Unit,
    aoCancelar: () -> Unit
) {
    val cores = LocalCores.current
    var categoria by rememberSaveable { mutableStateOf<CategoriaDeOcorrencia?>(null) }
    var descricao by rememberSaveable { mutableStateOf("") }
    var horario by rememberSaveable { mutableStateOf(HorarioDaOcorrencia.AGORA) }
    var lotes by rememberSaveable { mutableStateOf(listOf<String>()) }
    var erro by remember { mutableStateOf<String?>(null) }
    var salvando by remember { mutableStateOf(false) }
    // A hora de referência é a de quando o formulário abriu: a repetição do envio leva o mesmo corpo.
    val abertoEm = rememberSaveable { System.currentTimeMillis() }
    val ocorridoEm = abertoEm - horario.minutosAtras * 60_000

    LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(12.dp),
        contentPadding = PaddingValues(start = Medidas.margem, end = Medidas.margem, bottom = 96.dp)) {
        item {
            Text("Categoria", Modifier.semantics { heading() }, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 6.dp)) {
                CategoriaDeOcorrencia.entries.forEach { c ->
                    FilterChip(selected = categoria == c, onClick = { categoria = c; erro = null },
                        label = { Column(Modifier.padding(vertical = 6.dp)) {
                            Text(c.rotulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold))
                            Text(c.ajuda, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                        } }, modifier = Modifier.fillMaxWidth())
                }
            }
        }
        item {
            CampoDeFormulario("O que aconteceu", descricao, { descricao = it; erro = null }, linhas = 4,
                dica = "Ex.: cliente achou um fio de cabelo na salada do almoço; prato trocado na hora",
                apoio = "Não escreva nome, telefone ou documento de quem reclamou: descreva o fato.")
        }
        item {
            Text("Quando aconteceu", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 6.dp)) {
                HorarioDaOcorrencia.entries.forEach { h -> FilterChip(selected = horario == h, onClick = { horario = h }, label = { Text(h.rotulo) }) }
            }
            Text(quando(ocorridoEm), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
        if (estado.lotesDisponiveis.isNotEmpty()) item {
            Text("Lotes envolvidos (opcional)", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
            estado.lotesDisponiveis.take(30).forEach { lote ->
                val marcado = lote.id in lotes
                Row(Modifier.fillMaxWidth().clickable(role = Role.Checkbox) { lotes = if (marcado) lotes - lote.id else lotes + lote.id },
                    verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = marcado, onCheckedChange = null)
                    Text(buildAnnotatedString {
                        withStyle(SpanStyle(fontFamily = Monoespacada)) { append(lote.codigo) }
                        append(" · ${lote.produto}")
                    }, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                }
            }
        }
        item {
            erro?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
            BotaoPrimario("Registrar ocorrência", emAndamento = salvando) {
                val problema = RegraDaOcorrencia.erroNoRegistro(categoria?.name, descricao, ocorridoEm, System.currentTimeMillis(), lotes)
                if (problema != null) { erro = RegraDaOcorrencia.mensagem(problema); return@BotaoPrimario }
                salvando = true
                modelo.registrar(categoria, descricao, ocorridoEm, lotes,
                    aoConcluir = { salvando = false; aoConcluir() },
                    aoFalhar = { salvando = false; erro = it })
            }
            BotaoSecundario("Cancelar", Modifier.padding(top = 8.dp)) { modelo.descartarFormulario(); aoCancelar() }
            Text("A responsável técnica é avisada pelas pendências e investiga pelo portal ou pelo app.",
                Modifier.padding(top = 6.dp), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
    }
}

@Composable
private fun DetalheDaOcorrencia(
    modelo: ModeloDeOcorrencias,
    estado: ModeloDeOcorrencias.Estado,
    linha: ModeloDeOcorrencias.Linha,
    aoAbrirLote: (Id) -> Unit,
    aoAvisar: (String) -> Unit
) {
    val cores = LocalCores.current
    val r = linha.registro
    var nota by rememberSaveable(r.id) { mutableStateOf("") }
    var erro by remember(r.id) { mutableStateOf<String?>(null) }
    var encerrando by remember(r.id) { mutableStateOf(false) }
    val fechada = linha.situacao == SituacaoDaOcorrencia.ENCERRADA
    val proximas = RegraDaOcorrencia.proximas(linha.situacao, estado.gestao)

    if (encerrando) {
        var conclusao by rememberSaveable(r.id) { mutableStateOf("") }
        var erroDaConclusao by remember { mutableStateOf<String?>(null) }
        AlertDialog(onDismissRequest = { encerrando = false },
            title = { Text("Encerrar ocorrência") },
            text = { CampoDeFormulario("Conclusão da investigação", conclusao, { conclusao = it; erroDaConclusao = null }, linhas = 4,
                dica = "Causa encontrada, o que foi feito com os lotes e com a equipe", erro = erroDaConclusao,
                apoio = "Encerrada, a ocorrência não muda mais.") },
            confirmButton = { TextButton(onClick = {
                RegraDaOcorrencia.erroNaMudanca(linha.situacao, SituacaoDaOcorrencia.ENCERRADA, estado.gestao, conclusao)
                    ?.let { erroDaConclusao = RegraDaOcorrencia.mensagem(it); return@TextButton }
                modelo.mudarSituacao(r.id, SituacaoDaOcorrencia.ENCERRADA, conclusao,
                    aoConcluir = { encerrando = false; aoAvisar("Ocorrência encerrada. Sobe na próxima sincronização.") },
                    aoFalhar = { erroDaConclusao = it })
            }) { Text("Encerrar") } },
            dismissButton = { TextButton(onClick = { encerrando = false }) { Text("Cancelar") } })
    }

    LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(start = Medidas.margem, end = Medidas.margem, bottom = 96.dp)) {
        item {
            CartaoDoInicio {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(linha.categoria.rotulo, Modifier.weight(1f).semantics { heading() },
                        style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                    Selo(linha.situacao.rotulo, tomDa(linha.situacao))
                }
                Text("Aconteceu em ${quando(r.ocorridoEmMillis)} · registrada por ${r.autorNome ?: "Equipe"}",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                Text(r.descricao, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                if (fechada) {
                    Text("Conclusão: ${r.conclusao.orEmpty()}", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                    Text("Encerrada por ${r.encerradaPorNome ?: "gestão"} em ${quando(r.encerradaEmMillis)}", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                }
            }
        }
        if (linha.lotes.isNotEmpty()) item {
            CartaoDoInicio {
                Text("Lotes envolvidos", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                linha.lotes.forEach { lote ->
                    Text(buildAnnotatedString {
                        withStyle(SpanStyle(fontFamily = Monoespacada)) { append(lote.codigo) }
                        append("${if (lote.produto.isNotBlank()) " · ${lote.produto}" else ""} — rastrear")
                    },
                        Modifier.fillMaxWidth().clickable(role = Role.Button) { aoAbrirLote(Id(lote.id)) }.padding(vertical = 8.dp),
                        style = MaterialTheme.typography.bodyMedium, color = cores.acento)
                }
            }
        }
        r.acaoCorretiva?.let { acao ->
            item {
                CartaoDoInicio {
                    Text("Ação corretiva", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                    Text(acao, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                    r.acaoPrazoIso?.let { Text(buildAnnotatedString {
                        append("Prazo ")
                        withStyle(SpanStyle(fontFamily = Monoespacada)) { append(it.split('-').reversed().joinToString("/")) }
                    }, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
                }
            }
        }
        item {
            CartaoDoInicio {
                Text("Linha do tempo", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                Text("Registrada · ${r.autorNome ?: "Equipe"} · ${quando(r.registradoEmMillis)}", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                linha.notas.forEach { n ->
                    val titulo = listOfNotNull(n.situacao?.let { "Situação: ${it.rotulo}" }, n.texto).joinToString(" · ")
                    Column(Modifier.padding(top = 6.dp)) {
                        Text(titulo, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                        Text(listOfNotNull(n.autorNome, quando(n.emMillis), "aguardando envio".takeIf { n.pendente }).joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall, color = if (n.pendente) cores.atencao else cores.tinta3)
                    }
                }
            }
        }
        if (!fechada && estado.podeRegistrar) item {
            CampoDeFormulario("Acrescentar nota", nota, { nota = it; erro = null }, linhas = 2, dica = "O que foi apurado, conversado ou feito")
            erro?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
            BotaoSecundario("Salvar nota", Modifier.padding(top = 8.dp)) {
                modelo.acrescentarNota(r.id, nota, aoConcluir = { nota = ""; aoAvisar("Nota salva. Sobe na próxima sincronização.") }, aoFalhar = { erro = it })
            }
        }
        if (proximas.isNotEmpty()) item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                proximas.forEach { p ->
                    when (p) {
                        SituacaoDaOcorrencia.ENCERRADA -> BotaoPrimario("Encerrar ocorrência") { encerrando = true }
                        SituacaoDaOcorrencia.EM_INVESTIGACAO -> BotaoPrimario("Iniciar investigação") {
                            modelo.mudarSituacao(r.id, p, null, aoConcluir = { aoAvisar("Investigação iniciada.") }, aoFalhar = { erro = it })
                        }
                        SituacaoDaOcorrencia.ABERTA -> BotaoSecundario("Voltar para aberta") {
                            modelo.mudarSituacao(r.id, p, null, aoConcluir = { aoAvisar("A ocorrência voltou para aberta.") }, aoFalhar = { erro = it })
                        }
                    }
                }
            }
        } else if (!fechada && !estado.gestao) item {
            Text("A responsável técnica ou a nutricionista investiga e encerra esta ocorrência.",
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
    }
}
