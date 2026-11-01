package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Build
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import br.com.saniflow.design.Monoespacada
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.manutencao.CodigoDoPrazo
import br.com.saniflow.core.manutencao.PendenciaDeManutencao
import br.com.saniflow.core.manutencao.PeriodicidadeDeManutencao
import br.com.saniflow.core.manutencao.RegraDeManutencao
import br.com.saniflow.core.manutencao.SituacaoDoChamado
import br.com.saniflow.core.manutencao.UrgenciaDoChamado
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.dados.ManutencaoLocal
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.rede.baixarManutencao
import br.com.saniflow.dados.rede.salvarManutencao
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.UUID

/**
 * Manutenção, chamados e calibração de um equipamento (G9, sem hardware).
 *
 * A equipe que registra temperatura abre chamado; a gestão (responsável técnica
 * e nutricionista) atende, resolve, mantém o plano preventivo e registra as
 * calibrações do termômetro. A última lista fica no aparelho para consulta sem
 * sinal; gravar precisa de internet, e a tela diz isso.
 */
private enum class AbaDeManutencao(val rotulo: String) { CHAMADOS("Chamados"), PLANO("Plano preventivo"), CALIBRACOES("Calibrações") }

private sealed interface FormDeManutencao {
    data class AbrirChamado(val id: String = UUID.randomUUID().toString()) : FormDeManutencao
    data class Resolver(val chamadoId: String) : FormDeManutencao
    data class Plano(val planoId: String?, val id: String = planoId ?: UUID.randomUUID().toString()) : FormDeManutencao
    data class Realizacao(val planoId: String) : FormDeManutencao
    data class Calibracao(val id: String = UUID.randomUUID().toString()) : FormDeManutencao
}

private val FORMATO_DE_DATA = DateTimeFormatter.ofPattern("dd/MM/yyyy")
private val BR_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm")
private fun dataBr(iso: String?) = iso?.takeIf { it.length >= 10 }?.let { runCatching { LocalDate.parse(it.take(10)).format(FORMATO_DE_DATA) }.getOrNull() } ?: "—"
private fun quando(ms: Long?) = ms?.takeIf { it > 0 }?.let { Instant.ofEpochMilli(it).atZone(ZoneId.systemDefault()).format(BR_HORA) } ?: ""
private fun lerDataDaManutencao(texto: String): LocalDate? = runCatching { LocalDate.parse(texto.trim(), FORMATO_DE_DATA) }.getOrNull()
private fun numero(texto: String): Double? = texto.trim().replace(',', '.').takeIf { it.isNotEmpty() }?.toDoubleOrNull()
private fun tomDoPrazo(codigo: CodigoDoPrazo) = when (codigo) { CodigoDoPrazo.ATRASADO -> TomDeSelo.CRITICO; CodigoDoPrazo.VENCE_EM_BREVE -> TomDeSelo.ATENCAO; CodigoDoPrazo.EM_DIA -> TomDeSelo.OK }

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TelaManutencao(equipamentoId: Id, aoEditarEquipamento: (Id) -> Unit, aoVoltar: () -> Unit) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val gestao = sessao?.perfil?.conduzVisita == true
    val podeAbrir = sessao?.perfil?.somenteLeitura == false
    val local = remember { ManutencaoLocal(app) { app.sessao.escopoDoBanco } }
    var copia by remember { mutableStateOf<ManutencaoLocal.Copia?>(null) }
    var aviso by remember { mutableStateOf<String?>(null) }
    var nome by remember { mutableStateOf("Equipamento") }
    var leiturasFora by remember { mutableStateOf<List<MedicaoDeTemperatura>>(emptyList()) }
    var aba by remember { mutableStateOf(AbaDeManutencao.CHAMADOS) }
    var form by remember { mutableStateOf<FormDeManutencao?>(null) }
    var salvando by remember { mutableStateOf(false) }
    var erro by remember { mutableStateOf<String?>(null) }
    var versao by remember { mutableStateOf(0) }

    LaunchedEffect(versao) {
        if (versao == 0) {
            copia = local.ler()
            app.repositorioDeGestao.equipamento(equipamentoId)?.let { eq ->
                nome = eq.nome
                val agora = Instant.now()
                leiturasFora = app.banco.temperaturaDao().doPeriodoAgora(eq.unidadeId.valor, agora.minusSeconds(14L * 86_400), agora)
                    .map { it.paraDominio() }.filter { it.equipamentoId == equipamentoId && it.desvio }.sortedByDescending { it.autoria.em }.take(10)
            }
        }
        val credencial = app.repositorioDeAcesso.credencial()
        if (credencial == null) { aviso = "Entre com sua conta para ver e registrar a manutenção."; return@LaunchedEffect }
        app.api.baixarManutencao(credencial)
            .onSuccess { copia = local.guardar(it); aviso = null }
            .onFailure { aviso = if (copia == null) "Sem conexão. A manutenção aparece depois da primeira vez com internet." else "Sem conexão: mostrando a última lista guardada. Para registrar, é preciso internet." }
    }

    fun salvar(area: String, id: String, versaoBase: Long, dados: JsonObject, sucesso: () -> Unit = {}) {
        if (salvando) return
        salvando = true; erro = null
        escopo.launch {
            val credencial = app.repositorioDeAcesso.credencial()
            if (credencial == null) { erro = "Entre com sua conta para registrar."; salvando = false; return@launch }
            app.api.salvarManutencao(credencial, area, id, versaoBase, dados)
                .onSuccess { form = null; sucesso(); versao++ }
                .onFailure { falha ->
                    erro = (falha as? ApiSaniflow.FalhaComMensagem)?.mensagem
                        ?: "Sem conexão. Registrar precisa de internet; tente de novo quando o sinal voltar."
                }
            salvando = false
        }
    }

    val dados = copia?.dados
    val chamados = dados?.chamados.orEmpty().filter { it.equipamentoId == equipamentoId.valor }
    val planos = dados?.planos.orEmpty().filter { it.equipamentoId == equipamentoId.valor }
    val calibracoes = dados?.calibracoes.orEmpty().filter { it.equipamentoId == equipamentoId.valor }
    val hoje = LocalDate.now()

    MolduraDoFormulario(larguraMaxima = 900.dp) {
        CabecalhoDeTela(nome, subtitulo = "Manutenção e calibração", aoVoltar = aoVoltar)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto),
            verticalArrangement = Arrangement.spacedBy(Medidas.espaco)) {
            aviso?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
            copia?.let { Text("Atualizada em ${it.atualizadaEm}", style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AbaDeManutencao.entries.forEach { a ->
                    FilterChip(selected = aba == a, onClick = { aba = a; form = null; erro = null }, label = { Text(a.rotulo) })
                }
            }
            if (gestao) BotaoSecundario("Editar equipamento") { aoEditarEquipamento(equipamentoId) }
            if (dados == null) {
                if (aviso == null) EstadoVazio("Carregando", "Buscando a manutenção deste equipamento.")
                return@Column
            }
            when (aba) {
                AbaDeManutencao.CHAMADOS -> {
                    Text("Defeitos e consertos, do registro à solução.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    val f = form
                    if (f is FormDeManutencao.AbrirChamado) FormularioDeChamado(leiturasFora, salvando, erro, aoCancelar = { form = null; erro = null }) { descricao, urgencia, medicaoId ->
                        RegraDeManutencao.erroNaAbertura(descricao, urgencia)?.let { erro = RegraDeManutencao.mensagem(it); return@FormularioDeChamado }
                        salvar("chamados", f.id, 0, buildJsonObject {
                            put("equipamentoId", equipamentoId.valor); put("descricao", descricao.trim()); put("urgencia", urgencia)
                            put("medicaoId", medicaoId?.let(::JsonPrimitive) ?: JsonNull)
                        })
                    } else if (podeAbrir) BotaoPrimario("Abrir chamado") { form = FormDeManutencao.AbrirChamado(); erro = null }
                    if (chamados.isEmpty() && f !is FormDeManutencao.AbrirChamado)
                        EstadoVazio("Nenhum chamado", "Quando algo der defeito (porta que não veda, ruído, gelo acumulado), abra um chamado. A gestão acompanha até resolver.")
                    chamados.forEach { c ->
                        CartaoDoInicio(descricao = "Chamado ${SituacaoDoChamado.de(c.situacao)?.rotulo ?: c.situacao}, urgência ${UrgenciaDoChamado.de(c.urgencia)?.rotulo ?: c.urgencia}: ${c.descricao}") {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Selo(SituacaoDoChamado.de(c.situacao)?.rotulo ?: c.situacao, when (c.situacao) { "RESOLVIDO" -> TomDeSelo.OK; "EM_ATENDIMENTO" -> TomDeSelo.INFO; else -> TomDeSelo.ATENCAO })
                                Selo("Urgência ${(UrgenciaDoChamado.de(c.urgencia)?.rotulo ?: c.urgencia).lowercase()}", when (c.urgencia) { "ALTA" -> TomDeSelo.CRITICO; "MEDIA" -> TomDeSelo.ATENCAO; else -> TomDeSelo.NEUTRO })
                            }
                            Text(c.descricao, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                            c.medicaoLeitura?.let { Text("Leitura fora da faixa: ${RegraDeManutencao.graus(it)} ${quando(c.medicaoEmMillis)}", style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
                            Text("Aberto por ${c.abertoPorNome} em ${quando(c.abertoEmMillis)}" + (c.atendimentoPorNome?.let { " · atendimento: $it" } ?: ""),
                                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                            if (c.situacao == "RESOLVIDO") Text("Resolução: ${c.resolucao.orEmpty()} (${c.resolvidoPorNome.orEmpty()}, ${quando(c.resolvidoEmMillis)})",
                                style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                            val fr = form
                            if (fr is FormDeManutencao.Resolver && fr.chamadoId == c.id) {
                                var resolucao by remember(c.id) { mutableStateOf("") }
                                CampoDeFormulario("O que foi feito?", resolucao, { resolucao = it }, linhas = 3, dica = "Técnico trocou a borracha da porta")
                                erro?.let { AvisoDeFormulario(it) }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    BotaoSecundario("Cancelar", Modifier.weight(1f)) { form = null; erro = null }
                                    BotaoPrimario(if (salvando) "Salvando…" else "Marcar como resolvido", Modifier.weight(1f), habilitado = !salvando, emAndamento = salvando) {
                                        RegraDeManutencao.erroNaTransicao(SituacaoDoChamado.de(c.situacao) ?: SituacaoDoChamado.ABERTO, SituacaoDoChamado.RESOLVIDO, true, resolucao)
                                            ?.let { erro = RegraDeManutencao.mensagem(it); return@BotaoPrimario }
                                        salvar("chamados", c.id, c.versao, buildJsonObject { put("situacao", "RESOLVIDO"); put("resolucao", resolucao.trim()) })
                                    }
                                }
                            } else if (gestao && c.situacao != "RESOLVIDO") {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    if (c.situacao == "ABERTO") BotaoDaLinha("Iniciar atendimento") {
                                        salvar("chamados", c.id, c.versao, buildJsonObject { put("situacao", "EM_ATENDIMENTO") })
                                    }
                                    BotaoDaLinha("Resolver", primario = true) { form = FormDeManutencao.Resolver(c.id); erro = null }
                                }
                            }
                        }
                    }
                    if (form == null) erro?.let { AvisoDeFormulario(it) }
                }
                AbaDeManutencao.PLANO -> {
                    Text("A próxima data conta a partir da última realização.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    val f = form
                    if (f is FormDeManutencao.Plano && f.planoId == null) FormularioDePlano(null, salvando, erro, { form = null; erro = null }) { corpo -> salvar("planos", f.id, 0, corpo) }
                    else if (gestao) BotaoPrimario("Novo plano") { form = FormDeManutencao.Plano(null); erro = null }
                    if (planos.isEmpty() && f !is FormDeManutencao.Plano)
                        EstadoVazio("Sem plano preventivo", if (gestao) "Cadastre o que precisa ser feito e de quanto em quanto tempo. O app avisa quando atrasar." else "A gestão cadastra o plano preventivo deste equipamento.")
                    planos.forEach { p ->
                        val regra = ManutencaoLocal.plano(p)
                        if (f is FormDeManutencao.Plano && f.planoId == p.id) {
                            FormularioDePlano(p, salvando, erro, { form = null; erro = null }) { corpo -> salvar("planos", p.id, p.versao, corpo) }
                            return@forEach
                        }
                        CartaoDoInicio(descricao = "Plano: ${p.titulo}") {
                            Text(p.titulo, style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                            if (!p.ativo) Selo("Desativado")
                            else regra?.let { r ->
                                val proxima = RegraDeManutencao.proximaPreventiva(r)
                                val prazo = RegraDeManutencao.prazo(proxima, hoje, RegraDeManutencao.AVISO_PREVENTIVA_DIAS)
                                Selo(prazo.texto, tomDoPrazo(prazo.codigo))
                                Text("${r.periodicidade.rotulo} · próxima em ${proxima.format(FORMATO_DE_DATA)} · " + (p.ultimaRealizacao?.let { "última em ${dataBr(it)}" } ?: "ainda sem realização"),
                                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                            }
                            if (p.observacoes.isNotBlank()) Text(p.observacoes, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                            p.realizacoes.take(3).forEach { Text("• ${dataBr(it.feitaEm)} · ${it.porNome}${it.observacao?.let { o -> " · $o" } ?: ""}", style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
                            if (f is FormDeManutencao.Realizacao && f.planoId == p.id) {
                                var feita by remember(p.id) { mutableStateOf(hoje.format(FORMATO_DE_DATA)) }
                                var obs by remember(p.id) { mutableStateOf("") }
                                CampoDeFormulario("Feita em", feita, { feita = it }, dica = "dd/mm/aaaa", teclado = KeyboardType.Number)
                                CampoDeFormulario("Observação (opcional)", obs, { obs = it }, dica = "Técnico da Frio Sul")
                                erro?.let { AvisoDeFormulario(it) }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    BotaoSecundario("Cancelar", Modifier.weight(1f)) { form = null; erro = null }
                                    BotaoPrimario(if (salvando) "Salvando…" else "Registrar", Modifier.weight(1f), habilitado = !salvando, emAndamento = salvando) {
                                        val data = lerDataDaManutencao(feita)
                                        if (data == null || data.isAfter(hoje)) { erro = RegraDeManutencao.mensagem("PLANO_REALIZACAO_INVALIDA"); return@BotaoPrimario }
                                        salvar("planos", p.id, p.versao, buildJsonObject { put("realizadaEm", data.toString()); put("observacaoDaRealizacao", obs.trim()) })
                                    }
                                }
                            } else if (gestao) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (p.ativo) BotaoDaLinha("Registrar realização", primario = true) { form = FormDeManutencao.Realizacao(p.id); erro = null }
                                BotaoDaLinha("Editar plano") { form = FormDeManutencao.Plano(p.id); erro = null }
                            }
                        }
                    }
                }
                AbaDeManutencao.CALIBRACOES -> {
                    Text("A calibração mais recente é a que vale. Dados medidos não mudam depois de gravados; o certificado é ligado no portal.",
                        style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    val f = form
                    if (f is FormDeManutencao.Calibracao) FormularioDeCalibracao(salvando, erro, { form = null; erro = null }) { corpo -> salvar("calibracoes", f.id, 0,
                        JsonObject(corpo + ("equipamentoId" to JsonPrimitive(equipamentoId.valor)))) }
                    else if (gestao) BotaoPrimario("Registrar calibração") { form = FormDeManutencao.Calibracao(); erro = null }
                    if (calibracoes.isEmpty() && f !is FormDeManutencao.Calibracao)
                        EstadoVazio("Nenhuma calibração", if (gestao) "Registre a calibração do termômetro contra um padrão rastreável. O app diz se ficou dentro da tolerância." else "A gestão registra as calibrações do termômetro deste equipamento.")
                    val vigente = RegraDeManutencao.calibracaoVigente(calibracoes.mapNotNull(ManutencaoLocal::calibracao))
                    calibracoes.forEach { c ->
                        val ehVigente = c.id == vigente?.id
                        val dentro = RegraDeManutencao.dentroDaTolerancia(c.desvioC, c.toleranciaC)
                        CartaoDoInicio(descricao = "Calibração de ${dataBr(c.calibradoEm)}, ${if (dentro) "dentro" else "fora"} da tolerância") {
                            Text(buildAnnotatedString {
                                    // A data é dado: sai em mono.
                                    withStyle(SpanStyle(fontFamily = Monoespacada)) { append(dataBr(c.calibradoEm)) }
                                    append(c.instrumento.takeIf { it.isNotBlank() }?.let { " · $it" } ?: "")
                                },
                                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Selo(if (dentro) "Dentro da tolerância" else "Fora da tolerância", if (dentro) TomDeSelo.OK else TomDeSelo.CRITICO)
                                if (ehVigente) {
                                    val proxima = RegraDeManutencao.proximaCalibracao(LocalDate.parse(c.calibradoEm.take(10)), c.validadeMeses)
                                    val prazo = RegraDeManutencao.prazo(proxima, hoje, RegraDeManutencao.AVISO_CALIBRACAO_DIAS)
                                    Selo(prazo.texto, tomDoPrazo(prazo.codigo))
                                } else Selo("Substituída")
                            }
                            Text("Desvio de ${RegraDeManutencao.graus(c.desvioC)} para tolerância de ±${RegraDeManutencao.graus(c.toleranciaC)} · padrão: ${c.padraoDeReferencia}",
                                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                            Text("Próxima em ${dataBr(c.proximaEm)} · certificado: ${c.certificadoTitulo ?: "não ligado"} · por ${c.registradaPorNome}",
                                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                            if (!dentro && ehVigente) Text("Termômetro fora da tolerância: ajuste ou troque o instrumento e registre uma nova calibração.",
                                style = MaterialTheme.typography.bodySmall, color = cores.critico)
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FormularioDeChamado(leituras: List<MedicaoDeTemperatura>, salvando: Boolean, erro: String?, aoCancelar: () -> Unit,
    aoEnviar: (String, String, String?) -> Unit) {
    val cores = LocalCores.current
    var descricao by remember { mutableStateOf("") }
    var urgencia by remember { mutableStateOf("MEDIA") }
    var medicao by remember { mutableStateOf<String?>(null) }
    CartaoDoInicio {
        Text("Abrir chamado", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
        CampoDeFormulario("O que está acontecendo?", descricao, { descricao = it }, linhas = 3, dica = "A porta não veda e a temperatura sobe à tarde")
        Text("Urgência", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            UrgenciaDoChamado.entries.forEach { u -> FilterChip(selected = urgencia == u.name, onClick = { urgencia = u.name }, label = { Text(u.rotulo) }) }
        }
        if (leituras.isNotEmpty()) {
            Text("Leitura fora da faixa (opcional)", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                leituras.forEach { l ->
                    val rotulo = "${RegraDeManutencao.graus(l.leitura)} · ${l.autoria.em.atZone(ZoneId.systemDefault()).format(BR_HORA)}"
                    FilterChip(selected = medicao == l.id.valor, onClick = { medicao = if (medicao == l.id.valor) null else l.id.valor },
                        label = { Text(rotulo, fontFamily = Monoespacada) })
                }
            }
        }
        Text("Quem abre e quando ficam registrados pela sua conta. Alta é para o que põe alimento em risco agora. É preciso internet para enviar.",
            style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        erro?.let { AvisoDeFormulario(it) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            BotaoSecundario("Cancelar", Modifier.weight(1f), aoTocar = aoCancelar)
            BotaoPrimario(if (salvando) "Enviando…" else "Abrir chamado", Modifier.weight(1f), habilitado = !salvando, emAndamento = salvando) { aoEnviar(descricao, urgencia, medicao) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FormularioDePlano(p: ManutencaoLocal.Plano?, salvando: Boolean, erro: String?, aoCancelar: () -> Unit, aoEnviar: (JsonObject) -> Unit) {
    val cores = LocalCores.current
    var titulo by remember { mutableStateOf(p?.titulo.orEmpty()) }
    var periodicidade by remember { mutableStateOf(p?.periodicidade ?: "MENSAL") }
    var inicio by remember { mutableStateOf(dataBr(p?.inicio).takeIf { it != "—" } ?: LocalDate.now().format(FORMATO_DE_DATA)) }
    var observacoes by remember { mutableStateOf(p?.observacoes.orEmpty()) }
    var ativo by remember { mutableStateOf(p?.ativo ?: true) }
    var local by remember { mutableStateOf<String?>(null) }
    CartaoDoInicio {
        Text(if (p == null) "Novo plano preventivo" else "Editar plano", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
        CampoDeFormulario("O que fazer", titulo, { titulo = it }, dica = "Limpeza do condensador")
        Text("De quanto em quanto tempo", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PeriodicidadeDeManutencao.entries.forEach { op -> FilterChip(selected = periodicidade == op.name, onClick = { periodicidade = op.name }, label = { Text(op.rotulo) }) }
        }
        CampoDeFormulario("Primeira realização", inicio, { inicio = it }, dica = "dd/mm/aaaa", teclado = KeyboardType.Number)
        CampoDeFormulario("Observações (opcional)", observacoes, { observacoes = it }, linhas = 2, dica = "Empresa contratada, telefone")
        if (p != null) LinhaDeChave("Plano ativo", ativo) { ativo = it }
        (local ?: erro)?.let { AvisoDeFormulario(it) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            BotaoSecundario("Cancelar", Modifier.weight(1f), aoTocar = aoCancelar)
            BotaoPrimario(if (salvando) "Salvando…" else "Salvar plano", Modifier.weight(1f), habilitado = !salvando, emAndamento = salvando) {
                val data = lerDataDaManutencao(inicio)
                local = when {
                    titulo.trim().length < 2 -> RegraDeManutencao.mensagem("PLANO_TITULO_OBRIGATORIO")
                    data == null -> RegraDeManutencao.mensagem("PLANO_INICIO_OBRIGATORIO")
                    else -> null
                }
                if (local != null || data == null) return@BotaoPrimario
                aoEnviar(buildJsonObject {
                    put("titulo", titulo.trim()); put("periodicidade", periodicidade); put("inicio", data.toString()); put("observacoes", observacoes.trim())
                    if (p != null) put("ativo", ativo)
                })
            }
        }
    }
}

@Composable
private fun FormularioDeCalibracao(salvando: Boolean, erro: String?, aoCancelar: () -> Unit, aoEnviar: (Map<String, kotlinx.serialization.json.JsonElement>) -> Unit) {
    val cores = LocalCores.current
    val hoje = LocalDate.now()
    var data by remember { mutableStateOf(hoje.format(FORMATO_DE_DATA)) }
    var instrumento by remember { mutableStateOf("") }
    var padrao by remember { mutableStateOf("") }
    var desvio by remember { mutableStateOf("") }
    var tolerancia by remember { mutableStateOf("1,0") }
    var validade by remember { mutableStateOf("12") }
    var local by remember { mutableStateOf<String?>(null) }
    CartaoDoInicio {
        Text("Registrar calibração", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
        CampoDeFormulario("Data da calibração", data, { data = it }, dica = "dd/mm/aaaa", teclado = KeyboardType.Number)
        CampoDeFormulario("Instrumento (opcional)", instrumento, { instrumento = it }, dica = "Termômetro espeto TP-101")
        CampoDeFormulario("Padrão de referência", padrao, { padrao = it }, dica = "Termômetro padrão RBC, certificado 4471")
        Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
            CampoDeFormulario("Desvio (°C)", desvio, { desvio = it }, Modifier.weight(1f), dica = "0,3")
            CampoDeFormulario("Tolerância (± °C)", tolerancia, { tolerancia = it }, Modifier.weight(1f))
            CampoDeFormulario("Validade (meses)", validade, { validade = it }, Modifier.weight(1f), teclado = KeyboardType.Number)
        }
        Text("Desvio é a diferença entre o instrumento e o padrão; use sinal de menos quando o instrumento marca abaixo. É preciso internet para enviar.",
            style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        (local ?: erro)?.let { AvisoDeFormulario(it) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            BotaoSecundario("Cancelar", Modifier.weight(1f), aoTocar = aoCancelar)
            BotaoPrimario(if (salvando) "Salvando…" else "Registrar", Modifier.weight(1f), habilitado = !salvando, emAndamento = salvando) {
                val em = lerDataDaManutencao(data); val d = numero(desvio); val t = numero(tolerancia); val m = validade.trim().toIntOrNull()
                local = RegraDeManutencao.erroNaCalibracao(padrao, d, t, m, em, hoje)?.let(RegraDeManutencao::mensagem)
                if (local != null || em == null || d == null || t == null || m == null) return@BotaoPrimario
                aoEnviar(mapOf("calibradoEm" to JsonPrimitive(em.toString()), "instrumento" to JsonPrimitive(instrumento.trim()),
                    "padraoDeReferencia" to JsonPrimitive(padrao.trim()), "desvioC" to JsonPrimitive(d), "toleranciaC" to JsonPrimitive(t), "validadeMeses" to JsonPrimitive(m)))
            }
        }
    }
}

// ── Início ────────────────────────────────────────────────────────────────

/** Pendências de manutenção da unidade atual: lê a cópia do aparelho e atualiza em segundo plano. */
@Composable
internal fun lembrarPendenciasDeManutencao(): List<PendenciaDeManutencao> {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val unidade = sessao?.unidadeAtual?.valor
    var lista by remember(unidade) { mutableStateOf<List<PendenciaDeManutencao>>(emptyList()) }
    LaunchedEffect(unidade) {
        if (unidade == null) return@LaunchedEffect
        val local = ManutencaoLocal(app) { app.sessao.escopoDoBanco }
        local.ler()?.let { lista = ManutencaoLocal.pendencias(it.dados, unidade, LocalDate.now()) }
        val credencial = app.repositorioDeAcesso.credencial() ?: return@LaunchedEffect
        app.api.baixarManutencao(credencial).onSuccess { lista = ManutencaoLocal.pendencias(local.guardar(it).dados, unidade, LocalDate.now()) }
    }
    return lista
}

/** Cartão compacto do Início: só aparece quando há chamado urgente, calibração ou preventiva vencida. */
@Composable
internal fun CartaoDeManutencaoPendente(pendencias: List<PendenciaDeManutencao>, aoAbrir: (Id?) -> Unit) {
    val cores = LocalCores.current
    val critica = pendencias.any { it.critica }
    val titulo = if (pendencias.size == 1) "Manutenção pendente" else "${pendencias.size} pendências de manutenção"
    val primeira = pendencias.first()
    val equipamentos = pendencias.map { it.equipamentoId }.distinct()
    val abrir = { aoAbrir(equipamentos.singleOrNull()?.let(::Id)) }
    CartaoDoInicio(aoTocar = abrir, descricao = "$titulo. ${primeira.titulo}. ${primeira.detalhe}.") {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            IconeDaLinha(Icons.Outlined.Build, if (critica) cores.critico else cores.atencao, if (critica) cores.criticoFundo else cores.atencaoFundo)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(titulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                Text("${primeira.titulo} · ${primeira.detalhe}", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
            BotaoDaLinha("Abrir", primario = true, aoTocar = abrir)
        }
    }
}
