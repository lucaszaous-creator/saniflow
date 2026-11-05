package br.com.saniflow.telas

import br.com.saniflow.design.Medidas
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.Dp
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.ReportProblem
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material.icons.outlined.Thermostat
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import br.com.saniflow.core.checklist.FaixaDeConformidade
import br.com.saniflow.core.checklist.Tendencia
import br.com.saniflow.core.painel.AcaoNoDia
import br.com.saniflow.core.painel.AlertaDoPainel
import br.com.saniflow.core.painel.ConformidadeDaUnidade
import br.com.saniflow.core.painel.SemaforoDaCarteira
import br.com.saniflow.core.painel.TendenciaDaNota
import br.com.saniflow.core.painel.EquipeDaSemana
import br.com.saniflow.core.painel.GravidadeDoAlerta
import br.com.saniflow.core.painel.ItemDoDia
import br.com.saniflow.core.painel.MomentoNoDia
import br.com.saniflow.core.painel.TipoDeAlerta
import br.com.saniflow.core.painel.UnidadeNaCarteira
import br.com.saniflow.core.painel.iniciais
import br.com.saniflow.core.painel.mesCurto
import br.com.saniflow.design.BarraDeProgresso
import br.com.saniflow.design.BarraNoite
import br.com.saniflow.design.CartaoNoite
import br.com.saniflow.design.QuadroDeIcone
import br.com.saniflow.design.TextoSobreNoite
import br.com.saniflow.design.brilhoDeAcao
import br.com.saniflow.design.EntradaSuave
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.dados.repositorio.RepositorioDoPainel

/**
 * Início da responsável técnica e da nutricionista.
 *
 * O dia primeiro: compromissos e visita em curso abrem a tela, com a ação ao
 * lado. Depois, o que precisa de atenção na unidade, a nota dela, a carteira em
 * ordem de risco e o que foi delegado. Segue `design/proposta-v4/inicio.html`.
 */
@Composable
internal fun InicioDeCampo(
    estado: ModeloDoPainel.Estado,
    acoes: AcoesDoInicio,
    aoAbrirNaUnidade: (UnidadeNaCarteira) -> Unit,
    aoContinuarVisita: (ItemDoDia) -> Unit,
    aoVerSincronizacao: () -> Unit,
    aoConhecerApp: () -> Unit
) {
    val cores = LocalCores.current
    val painel = estado.campo
    var mostrandoNovo by remember { mutableStateOf(false) }
    // Espaço do botão Novo no fim da lista: medido, porque com letra grande ele
    // cresce e cobria o último cartão (a temperatura da câmara).
    val densidade = LocalDensity.current
    var alturaDoNovo by remember { mutableStateOf(56.dp) }
    val espacoDoNovo = if (painel != null && !estado.somenteLeitura) alturaDoNovo + 16.dp + 24.dp else 24.dp
    val linha = estado.nomeDaUnidade.ifBlank { "Selecionar unidade" } +
        (painel?.carteira?.size?.takeIf { it > 1 }?.let { " · carteira de $it" } ?: "")

    if (mostrandoNovo) FolhaDoNovo(estado.podeAgendar, acoes) { mostrandoNovo = false }

    BoxWithConstraints(Modifier.fillMaxSize().background(cores.papel2)) {
        val amplo = maxWidth >= 840.dp
        val cabecalho: @Composable () -> Unit = {
            CabecalhoDoInicio(estado.nome, linha, estado.temPendencia, acoes.aoAbrirConta, acoes.aoTrocarUnidade,
                aoVerSincronizacao, aoConhecerApp)
        }
        if (painel == null) {
            Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars).padding(18.dp)) {
                cabecalho()
                br.com.saniflow.design.EstadoVazio(
                    if (estado.carregando) "Carregando" else "Escolha uma unidade",
                    "O seu dia aparece aqui."
                )
            }
        } else if (amplo) {
            InicioDeCampoAmplo(painel, estado, acoes, cabecalho, aoAbrirNaUnidade, aoContinuarVisita, espacoDoNovo)
        } else {
            InicioDeCampoCompacto(painel, estado, acoes, cabecalho, aoAbrirNaUnidade, aoContinuarVisita, espacoDoNovo)
        }
        if (painel != null && !estado.somenteLeitura) {
            BotaoNovo(Modifier.align(Alignment.BottomEnd).padding(end = 16.dp, bottom = 16.dp)
                .onSizeChanged { alturaDoNovo = with(densidade) { it.height.toDp() } }) { mostrandoNovo = true }
        }
    }
}

@Composable
private fun InicioDeCampoCompacto(
    painel: RepositorioDoPainel.PainelDeCampo,
    estado: ModeloDoPainel.Estado,
    acoes: AcoesDoInicio,
    cabecalho: @Composable () -> Unit,
    aoAbrirNaUnidade: (UnidadeNaCarteira) -> Unit,
    aoContinuarVisita: (ItemDoDia) -> Unit,
    espacoInferior: Dp
) {
    val manutencao = lembrarPendenciasDeManutencao()
    val rotinas = lembrarRotinasPendentes()
    LazyColumn(
        Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = espacoInferior),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { EntradaSuave(ordem = 0) { cabecalho() } }
        item { EntradaSuave(ordem = 1) { BlocoHoje(painel.dia, acoes, aoContinuarVisita) } }
        if (painel.alertas.isNotEmpty()) item {
            EntradaSuave(ordem = 2) { BlocoDeAtencao(painel.alertas, acoes) }
        }
        // Manutenção (G9): fora do «Precisa de atenção» porque vem da rede, não do banco local.
        if (manutencao.isNotEmpty()) item {
            EntradaSuave(ordem = 2) { CartaoDeManutencaoPendente(manutencao, acoes.aoAbrirManutencao) }
        }
        // Rotinas da equipe (G18): a gestão inicia a rotina atrasada daqui, com check-in.
        if (rotinas.isNotEmpty()) item {
            EntradaSuave(ordem = 2) { CartaoDeRotinasPendentes(rotinas, acoes.aoAbrirVisita) }
        }
        painel.notaDoDia?.let { nota -> item { EntradaSuave(ordem = 3) { BlocoNotaDoDia(nota, acoes) } } }
        item { EntradaSuave(ordem = 3) { BlocoDeConformidade(painel.conformidade, estado.nomeDaUnidade, acoes.aoAbrirVisitas) } }
        if (painel.carteira.size > 1) item {
            EntradaSuave(ordem = 4) { BlocoDaCarteira(painel.carteira, estado.nomeDaUnidade, aoAbrirNaUnidade) }
        }
        painel.equipe?.let { equipe -> item { EntradaSuave(ordem = 4) { BlocoDaEquipe(equipe, acoes.aoAbrirAgenda) } } }
    }
}

@Composable
private fun InicioDeCampoAmplo(
    painel: RepositorioDoPainel.PainelDeCampo,
    estado: ModeloDoPainel.Estado,
    acoes: AcoesDoInicio,
    cabecalho: @Composable () -> Unit,
    aoAbrirNaUnidade: (UnidadeNaCarteira) -> Unit,
    aoContinuarVisita: (ItemDoDia) -> Unit,
    espacoInferior: Dp
) {
    val manutencao = lembrarPendenciasDeManutencao()
    val rotinas = lembrarRotinasPendentes()
    Box(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.statusBars), contentAlignment = Alignment.TopCenter) {
        LazyColumn(
            Modifier.widthIn(max = 1360.dp).fillMaxSize(),
            contentPadding = PaddingValues(start = 32.dp, end = 32.dp, top = 24.dp, bottom = espacoInferior),
            verticalArrangement = Arrangement.spacedBy(18.dp)
        ) {
            item { cabecalho() }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(20.dp), verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1.1f), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        BlocoHoje(painel.dia, acoes, aoContinuarVisita)
                        if (painel.alertas.isNotEmpty()) BlocoDeAtencao(painel.alertas, acoes)
                        if (manutencao.isNotEmpty()) CartaoDeManutencaoPendente(manutencao, acoes.aoAbrirManutencao)
                        if (rotinas.isNotEmpty()) CartaoDeRotinasPendentes(rotinas, acoes.aoAbrirVisita)
                    }
                    Column(Modifier.weight(.9f), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        painel.notaDoDia?.let { BlocoNotaDoDia(it, acoes) }
                        BlocoDeConformidade(painel.conformidade, estado.nomeDaUnidade, acoes.aoAbrirVisitas)
                        if (painel.carteira.size > 1) BlocoDaCarteira(painel.carteira, estado.nomeDaUnidade, aoAbrirNaUnidade)
                        painel.equipe?.let { BlocoDaEquipe(it, acoes.aoAbrirAgenda) }
                    }
                }
            }
        }
    }
}

// ── Hoje ──────────────────────────────────────────────────────────────────

@Composable
private fun BlocoHoje(dia: List<ItemDoDia>, acoes: AcoesDoInicio, aoContinuarVisita: (ItemDoDia) -> Unit) {
    val cores = LocalCores.current
    val hoje = java.time.LocalDate.now()
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SecaoDoInicio("Hoje", apoio = "%s, %d de %s".format(
            DIAS_DA_SEMANA[hoje.dayOfWeek.value - 1], hoje.dayOfMonth, MESES_DO_INICIO[hoje.monthValue - 1]
        ), acao = "Agenda", aoTocarAcao = acoes.aoAbrirAgenda)
        if (dia.isEmpty()) {
            CartaoDoInicio(aoTocar = acoes.aoAbrirAgenda) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    IconeDaLinha(Icons.Outlined.Event, cores.acento, cores.acentoFundo)
                    Column(Modifier.weight(1f)) {
                        Text("Nenhum compromisso hoje", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                            color = cores.tinta)
                        Text("A agenda dos próximos dias está na aba Agenda.", style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta3)
                    }
                }
            }
        } else dia.forEach { item -> LinhaDoDia(item, acoes, aoContinuarVisita) }
    }
}

@Composable
private fun LinhaDoDia(item: ItemDoDia, acoes: AcoesDoInicio, aoContinuarVisita: (ItemDoDia) -> Unit) {
    val cores = LocalCores.current
    val aoTocar = when {
        item.visitaId != null -> ({ aoContinuarVisita(item) })
        else -> acoes.aoAbrirAgenda
    }
    // Visita em andamento é o cartão escuro da tela, como no mockup do celular.
    if (item.acao == AcaoNoDia.CONTINUAR) {
        LinhaDoDiaEmAndamento(item, aoTocar)
        return
    }
    CartaoDoInicio(Modifier.then(if (item.momento == MomentoNoDia.FEITO) Modifier.alpha(.62f) else Modifier)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.widthIn(min = 44.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text("%02d:%02d".format(item.hora.hour, item.hora.minute),
                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada, fontWeight = FontWeight.SemiBold),
                    color = cores.tinta2, maxLines = 1)
                Text(item.rotuloDoMomento, style = MaterialTheme.typography.labelSmall,
                    color = when (item.momento) {
                        MomentoNoDia.AGORA -> cores.acento
                        MomentoNoDia.ATRASADO -> cores.critico
                        else -> cores.tinta3
                    }, maxLines = 1)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(item.titulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                    color = cores.tinta)
                Text(item.detalhe, style = MaterialTheme.typography.bodySmall, color = cores.tinta3,
                    maxLines = 3, overflow = TextOverflow.Ellipsis)
                item.progresso?.let { BarraDeProgresso(it, Modifier.padding(top = 4.dp)) }
            }
            BotaoDaLinha(
                if (item.acao == AcaoNoDia.CONTINUAR) "Continuar" else "Ver",
                primario = item.acao == AcaoNoDia.CONTINUAR,
                aoTocar = aoTocar
            )
        }
    }
}

/** O compromisso que está acontecendo agora, no cartão `noite` com o progresso em `menta`. */
@Composable
private fun LinhaDoDiaEmAndamento(item: ItemDoDia, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    CartaoNoite {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(item.titulo, Modifier.weight(1f), style = MaterialTheme.typography.headlineSmall,
                color = TextoSobreNoite)
            Text(item.rotuloDoMomento,
                Modifier.clip(CircleShape).background(cores.menta.copy(alpha = .16f)).padding(horizontal = 10.dp, vertical = 4.dp),
                style = MaterialTheme.typography.bodySmall.copy(fontSize = 13.sp, fontWeight = FontWeight.SemiBold),
                color = cores.menta, maxLines = 1)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("%02d:%02d".format(item.hora.hour, item.hora.minute),
                style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada, fontWeight = FontWeight.SemiBold),
                color = cores.noiteTexto, maxLines = 1)
            Text(item.detalhe, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = cores.noiteTexto,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        item.progresso?.let { BarraNoite(it) }
        Box(
            Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(Medidas.raio2)).background(TextoSobreNoite)
                .clickable(role = Role.Button, onClick = aoTocar),
            contentAlignment = Alignment.Center
        ) {
            Text("Continuar", style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold),
                color = cores.noite, maxLines = 1)
        }
    }
}

// ── Precisa de atenção ────────────────────────────────────────────────────

@Composable
private fun BlocoDeAtencao(alertas: List<AlertaDoPainel>, acoes: AcoesDoInicio) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SecaoDoInicio("Precisa de atenção", apoio = if (alertas.size == 1) "1 ponto" else "${alertas.size} pontos")
        // Com letra grande, um alerta por linha: dois lado a lado cortavam o rótulo.
        val porLinha = if (LocalDensity.current.fontScale >= 1.3f) 1 else 2
        alertas.chunked(porLinha).forEach { par ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                par.forEach { alerta ->
                    CartaoDeAlerta(alerta, Modifier.weight(1f)) {
                        when (alerta.tipo) {
                            TipoDeAlerta.ACOES_ATRASADAS -> acoes.aoAbrirPlanoDeAcao(true)
                            TipoDeAlerta.OCORRENCIAS -> acoes.aoAbrirOcorrencias()
                            TipoDeAlerta.TEMPERATURA -> acoes.aoAbrirTemperaturas()
                            TipoDeAlerta.LOTES_DE_HOJE -> acoes.aoAbrirValidades()
                            TipoDeAlerta.DOCUMENTOS -> acoes.aoAbrirDocumentos()
                        }
                    }
                }
                if (par.size < porLinha) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
internal fun CartaoDeAlerta(alerta: AlertaDoPainel, modifier: Modifier, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    val tom = when (alerta.gravidade) {
        GravidadeDoAlerta.CRITICA -> TomDeSelo.CRITICO
        GravidadeDoAlerta.ATENCAO -> TomDeSelo.ATENCAO
        GravidadeDoAlerta.INFORMATIVA -> TomDeSelo.INFO
    }
    val critica = tom == TomDeSelo.CRITICO
    val forma = RoundedCornerShape(Medidas.raio3)
    val icone: ImageVector = when (alerta.tipo) {
        TipoDeAlerta.ACOES_ATRASADAS -> Icons.Outlined.TaskAlt
        TipoDeAlerta.OCORRENCIAS -> Icons.Outlined.ReportProblem
        TipoDeAlerta.TEMPERATURA -> Icons.Outlined.Thermostat
        TipoDeAlerta.LOTES_DE_HOJE -> Icons.Outlined.Schedule
        TipoDeAlerta.DOCUMENTOS -> Icons.Outlined.Description
    }
    // Indicador do padrão: quadro de ícone colorido, número grande em Bricolage
    // e rótulo; o crítico ganha `criticoFundo` com `criticoBorda`.
    Column(
        modifier.heightIn(min = 120.dp).clip(forma)
            .background(if (critica) cores.criticoFundo else cores.papel)
            .border(1.dp, if (critica) cores.criticoBorda else cores.linha, forma)
            .clickable(role = Role.Button, onClick = aoTocar)
            .semantics(mergeDescendants = true) { contentDescription = "${alerta.valor} ${alerta.rotulo}" }
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        QuadroDeIcone(icone, tom)
        Text(alerta.valor, style = MaterialTheme.typography.displayMedium,
            color = if (critica) cores.critico else cores.tinta, maxLines = 1)
        Text(alerta.rotulo, style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold),
            color = cores.tinta2)
    }
}

// ── Nota do dia ───────────────────────────────────────────────────────────

/**
 * A rotina de hoje em um número, com os 30 dias atrás dele.
 *
 * Tocar leva à parte que mais pesou: quem vê 62 quer saber o que fazer, não a
 * fórmula. A linha tracejada é a régua de 70, onde a nota vira crítica.
 */
@Composable
private fun BlocoNotaDoDia(tendencia: TendenciaDaNota, acoes: AcoesDoInicio) {
    val cores = LocalCores.current
    val hoje = tendencia.hoje ?: return
    val cor = when (hoje.semaforo) {
        SemaforoDaCarteira.VERMELHO -> cores.critico
        SemaforoDaCarteira.AMARELO -> cores.atencao
        SemaforoDaCarteira.VERDE -> cores.ok
    }
    val pior = hoje.piorParte
    val aoTocar: () -> Unit = when (pior?.nome) {
        "Temperaturas" -> acoes.aoAbrirTemperaturas
        "Validades" -> acoes.aoAbrirValidades
        "Ações" -> ({ acoes.aoAbrirPlanoDeAcao(true) })
        else -> acoes.aoAbrirTemperaturas
    }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SecaoDoInicio("Nota de hoje", apoio = "rotina da unidade")
        CartaoDoInicio(aoTocar = aoTocar) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f)) {
                    Text("${hoje.valor}",
                        Modifier.semantics { contentDescription = "Nota de hoje: ${hoje.valor} de 100, ${hoje.semaforo.rotulo}" },
                        style = MaterialTheme.typography.displayMedium.copy(fontSize = 38.sp, lineHeight = 40.sp),
                        color = if (hoje.semaforo == SemaforoDaCarteira.VERDE) cores.tinta else cor, maxLines = 1)
                    Text(pior?.let { "Pesa mais: ${it.nome.lowercase()}" } ?: "Rotina em dia",
                        style = MaterialTheme.typography.bodySmall, color = cores.tinta3, maxLines = 1)
                }
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    tendencia.rotuloDaVariacao()?.let { variacao ->
                        Selo(variacao, when {
                            (tendencia.variacao ?: 0) > 0 -> TomDeSelo.OK
                            (tendencia.variacao ?: 0) < 0 -> TomDeSelo.CRITICO
                            else -> TomDeSelo.NEUTRO
                        })
                    }
                    Selo(hoje.semaforo.rotulo, when (hoje.semaforo) {
                        SemaforoDaCarteira.VERMELHO -> TomDeSelo.CRITICO
                        SemaforoDaCarteira.AMARELO -> TomDeSelo.ATENCAO
                        SemaforoDaCarteira.VERDE -> TomDeSelo.OK
                    })
                }
            }
            if (tendencia.serie.size > 1) {
                LinhaDaNota(tendencia)
                Text(if (tendencia.serie.size >= 30) "Últimos 30 dias" else "Desde a primeira medição · ${tendencia.serie.size} dias",
                    style = MaterialTheme.typography.labelSmall, color = cores.tinta3)
            } else Text("A linha dos dias aparece a partir do segundo dia com medição.",
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
    }
}

@Composable
private fun LinhaDaNota(tendencia: TendenciaDaNota) {
    val cores = LocalCores.current
    val serie = tendencia.serie.map { it.valor }
    val corDaRegua = cores.tinta4.copy(alpha = .45f)
    Canvas(Modifier.fillMaxWidth().height(48.dp).semantics {
        contentDescription = "Nota nos últimos 30 dias: de ${serie.firstOrNull()} a ${serie.lastOrNull()}"
    }) {
        if (serie.size < 2) return@Canvas
        val y = { v: Int -> size.height - 2.dp.toPx() - (v.coerceIn(0, 100) / 100f) * (size.height - 4.dp.toPx()) }
        val passo = size.width / (serie.size - 1)
        drawLine(corDaRegua, Offset(0f, y(70)), Offset(size.width, y(70)), strokeWidth = 1.dp.toPx(),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 6f)))
        val caminho = androidx.compose.ui.graphics.Path()
        serie.forEachIndexed { i, v -> if (i == 0) caminho.moveTo(0f, y(v)) else caminho.lineTo(i * passo, y(v)) }
        drawPath(caminho, cores.acento, style = androidx.compose.ui.graphics.drawscope.Stroke(width = 2.dp.toPx(),
            cap = androidx.compose.ui.graphics.StrokeCap.Round, join = androidx.compose.ui.graphics.StrokeJoin.Round))
        drawCircle(cores.acento, radius = 3.dp.toPx(), center = Offset(size.width, y(serie.last())))
    }
}

// ── Conformidade ──────────────────────────────────────────────────────────

@Composable
private fun BlocoDeConformidade(conformidade: ConformidadeDaUnidade?, nomeDaUnidade: String, aoAbrirVisitas: () -> Unit) {
    val cores = LocalCores.current
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SecaoDoInicio("Conformidade", apoio = nomeDaUnidade.ifBlank { null })
        if (conformidade == null) {
            CartaoDoInicio(aoTocar = aoAbrirVisitas) {
                Text("Nenhuma visita encerrada nesta unidade", style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                Text("A nota, a tendência e o bloco mais fraco aparecem depois da primeira visita.",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
        } else CartaoDoInicio(aoTocar = aoAbrirVisitas) {
            Row(verticalAlignment = Alignment.Bottom) {
                Column(Modifier.weight(1f)) {
                    Text("${conformidade.atual.percentual}%",
                        Modifier.semantics { contentDescription = "Nota da última visita: ${conformidade.atual.percentual}%" },
                        style = MaterialTheme.typography.displayMedium.copy(fontSize = 38.sp, lineHeight = 40.sp),
                        color = when (conformidade.faixa) {
                            FaixaDeConformidade.CRITICA -> cores.critico
                            FaixaDeConformidade.ATENCAO -> cores.atencao
                            else -> cores.tinta
                        }, maxLines = 1)
                    Text(conformidade.rotuloDaData(), style = MaterialTheme.typography.bodySmall, color = cores.tinta3, maxLines = 1)
                }
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    conformidade.rotuloDaVariacao()?.let { variacao ->
                        Selo(variacao, when (conformidade.tendencia) {
                            Tendencia.MELHOROU -> TomDeSelo.OK
                            Tendencia.PIOROU -> TomDeSelo.CRITICO
                            Tendencia.ESTAVEL, Tendencia.SEM_BASE -> TomDeSelo.NEUTRO
                        })
                    }
                    Selo(conformidade.faixa.rotulo, tomDaFaixa(conformidade.faixa))
                }
            }
            if (conformidade.serie.size > 1) GraficoDaSerie(conformidade)
            Box(Modifier.fillMaxWidth().height(1.dp).background(cores.linha2))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(conformidade.rotuloDoPiorBloco() ?: "Todos os blocos conformes", Modifier.weight(1f),
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                Text(conformidade.rotuloDeReincidentes(), style = MaterialTheme.typography.bodySmall,
                    color = if (conformidade.reincidentes > 0) cores.critico else cores.tinta3, maxLines = 1)
            }
        }
    }
}

/**
 * As últimas visitas em barras, com a linha tracejada de 85%.
 *
 * A última barra vem na cor cheia: é a nota do número grande, e o olho precisa
 * achar a correspondência sem ler os meses.
 */
@Composable
private fun GraficoDaSerie(conformidade: ConformidadeDaUnidade) {
    val cores = LocalCores.current
    val corDaMeta = cores.tinta4.copy(alpha = .45f)
    val serie = conformidade.serie
    Column(Modifier.semantics(mergeDescendants = true) {
        contentDescription = "Últimas visitas: " + serie.joinToString(", ") { "${mesCurto(it.data)} ${it.percentual}%" }
    }) {
        Box(Modifier.fillMaxWidth().height(64.dp)) {
            Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.Bottom) {
                serie.forEachIndexed { indice, ponto ->
                    Box(
                        Modifier.weight(1f).fillMaxHeight(ponto.percentual.coerceIn(4, 100) / 100f)
                            .clip(RoundedCornerShape(topStart = 5.dp, topEnd = 5.dp, bottomStart = 2.dp, bottomEnd = 2.dp))
                            .background(if (indice == serie.lastIndex) cores.acento else cores.acentoFundo)
                    )
                }
            }
            Canvas(Modifier.fillMaxSize()) {
                val altura = size.height * (1f - ConformidadeDaUnidade.META / 100f)
                drawLine(
                    color = corDaMeta,
                    start = Offset(0f, altura),
                    end = Offset(size.width, altura),
                    strokeWidth = 1.dp.toPx(),
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 6f))
                )
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            serie.forEach { ponto ->
                Text(mesCurto(ponto.data), Modifier.weight(1f), style = MaterialTheme.typography.labelSmall,
                    color = cores.tinta3, textAlign = TextAlign.Center, maxLines = 1)
            }
        }
    }
}

// ── Carteira ──────────────────────────────────────────────────────────────

@Composable
private fun BlocoDaCarteira(carteira: List<UnidadeNaCarteira>, nomeDaUnidade: String, aoAbrir: (UnidadeNaCarteira) -> Unit) {
    val cores = LocalCores.current
    var todas by remember { mutableStateOf(false) }
    val visiveis = if (todas) carteira else carteira.take(LIMITE_DA_CARTEIRA)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SecaoDoInicio("Carteira", apoio = "${carteira.size} unidades · por risco",
            acao = if (carteira.size > LIMITE_DA_CARTEIRA) (if (todas) "Mostrar menos" else "Ver todas") else null,
            aoTocarAcao = { todas = !todas })
        CartaoDoInicio {
            visiveis.forEachIndexed { indice, unidade ->
                if (indice > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(cores.linha2))
                val atual = unidade.nome == nomeDaUnidade
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio1))
                        .clickable(role = Role.Button, onClick = { aoAbrir(unidade) })
                        .semantics(mergeDescendants = true) {
                            contentDescription = listOfNotNull(unidade.nome, unidade.ultimoPercentual?.let { "$it%" },
                                unidade.detalhe(), "unidade atual".takeIf { atual }).joinToString(", ")
                        }
                        .padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(unidade.nome, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                            color = if (atual) cores.acento else cores.tinta)
                        Text(unidade.detalhe(), style = MaterialTheme.typography.bodySmall, color = cores.tinta3,
                            maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(unidade.ultimoPercentual?.let { "$it%" } ?: "—",
                            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                            color = when (unidade.faixa) {
                                FaixaDeConformidade.CRITICA -> cores.critico
                                FaixaDeConformidade.ATENCAO -> cores.atencao
                                else -> cores.tinta
                            }, maxLines = 1)
                        unidade.faixa?.let { Selo(it.rotulo, tomDaFaixa(it)) }
                    }
                }
            }
        }
    }
}

// ── Equipe ────────────────────────────────────────────────────────────────

@Composable
private fun BlocoDaEquipe(equipe: EquipeDaSemana, aoAbrirAgenda: () -> Unit) {
    val cores = LocalCores.current
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SecaoDoInicio("Equipe", acao = "Agenda da equipe", aoTocarAcao = aoAbrirAgenda)
        CartaoDoInicio(aoTocar = aoAbrirAgenda, descricao = listOfNotNull(equipe.titulo(), equipe.rotuloDeConfirmacao()).joinToString(", ")) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy((-8).dp)) {
                    equipe.pessoas.take(3).forEach { pessoa ->
                        Box(
                            Modifier.size(32.dp).clip(CircleShape).background(cores.acentoFundo)
                                .border(2.dp, cores.papel, CircleShape),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(iniciais(pessoa), style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                                color = cores.acento, maxLines = 1)
                        }
                    }
                }
                Column(Modifier.weight(1f)) {
                    Text(equipe.titulo(), style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                        color = cores.tinta)
                    equipe.rotuloDeConfirmacao()?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = cores.atencao, maxLines = 1)
                    }
                }
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = cores.tinta4, modifier = Modifier.size(18.dp))
            }
        }
    }
}

// ── Novo ──────────────────────────────────────────────────────────────────

@Composable
private fun BotaoNovo(modifier: Modifier, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    val forma = RoundedCornerShape(Medidas.raio2)
    val frente = if (cores.escuro) cores.papel else Color.White
    Row(
        modifier.then(if (cores.escuro) Modifier.shadow(8.dp, forma) else Modifier.brilhoDeAcao(forma, cores.acento))
            .clip(forma).background(cores.acento)
            .clickable(role = Role.Button, onClick = aoTocar)
            .heightIn(min = 56.dp).padding(horizontal = 20.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Icon(Icons.Outlined.Add, contentDescription = null, tint = frente, modifier = Modifier.size(20.dp))
        Text("Novo", style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold), color = frente)
    }
}

/**
 * O que se começa do Início: visita, compromisso, medição, dossiê.
 *
 * Agendar segue a regra da Agenda e some na demonstração e para quem só lê.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FolhaDoNovo(podeAgendar: Boolean, acoes: AcoesDoInicio, aoFechar: () -> Unit) {
    val cores = LocalCores.current
    ModalBottomSheet(onDismissRequest = aoFechar, containerColor = cores.papel) {
        Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Novo", Modifier.padding(start = 4.dp, bottom = 8.dp),
                style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
            OpcaoDoNovo(Icons.Outlined.Checklist, "Iniciar visita", "Roteiro na unidade atual") { aoFechar(); acoes.aoAbrirVisitas() }
            if (podeAgendar) {
                OpcaoDoNovo(Icons.Outlined.CalendarMonth, "Agendar", "Compromisso para você ou para a equipe") {
                    aoFechar(); acoes.aoNovoCompromisso()
                }
            }
            OpcaoDoNovo(Icons.Outlined.Thermostat, "Medir temperatura", "Equipamentos do turno") { aoFechar(); acoes.aoAbrirTemperaturas() }
            OpcaoDoNovo(Icons.Outlined.Description, "Gerar dossiê", "Seis meses de registros para a vigilância") {
                aoFechar(); acoes.aoAbrirDocumentos()
            }
            TextButton(onClick = aoFechar, modifier = Modifier.align(Alignment.End)) { Text("Fechar") }
        }
    }
}

@Composable
private fun OpcaoDoNovo(icone: ImageVector, titulo: String, apoio: String, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio2)).clickable(role = Role.Button, onClick = aoTocar)
            .heightIn(min = 56.dp).padding(horizontal = 4.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        IconeDaLinha(icone, cores.acento, cores.acentoFundo)
        Column(Modifier.weight(1f)) {
            Text(titulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
            Text(apoio, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = cores.tinta4, modifier = Modifier.size(18.dp))
    }
}

/** Cinco unidades cabem sem empurrar o cartão da equipe para fora da tela. */
private const val LIMITE_DA_CARTEIRA = 5

private val DIAS_DA_SEMANA = listOf("seg", "ter", "qua", "qui", "sex", "sáb", "dom")
private val MESES_DO_INICIO = listOf(
    "janeiro", "fevereiro", "março", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"
)
