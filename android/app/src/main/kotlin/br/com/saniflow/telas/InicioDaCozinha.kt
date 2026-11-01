package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Thermostat
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import br.com.saniflow.core.painel.LoteDeHoje
import br.com.saniflow.core.painel.TarefaDoTurno
import br.com.saniflow.core.painel.TipoDeTarefa
import br.com.saniflow.core.painel.UrgenciaDaTarefa
import br.com.saniflow.dados.repositorio.RepositorioDoPainel
import br.com.saniflow.design.BarraDeProgresso
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.BarraNoite
import br.com.saniflow.design.CartaoNoite
import br.com.saniflow.design.LinhaDeEstado
import br.com.saniflow.design.TextoSobreNoite
import br.com.saniflow.design.EntradaSuave
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo

/**
 * Início da equipe da cozinha: o app abre no turno, não em números.
 *
 * Progresso do turno e a próxima tarefa no topo; as tarefas numa lista só, em
 * ordem de urgência; os lotes que vencem hoje; e os dois botões fixos que
 * cobrem o que a cozinha mais faz — registrar lote e medir.
 */
@Composable
internal fun InicioDaCozinha(
    estado: ModeloDoPainel.Estado,
    acoes: AcoesDoInicio,
    aoVerSincronizacao: () -> Unit,
    aoConhecerApp: () -> Unit
) {
    val cores = LocalCores.current
    val painel = estado.cozinha
    // Avisos do mural a ler e presença do turno a confirmar (itens 11 e 13): só quando há algo.
    val pendencias = lembrarPendenciasDaEquipe()
    // Curso pendente ou vencido (item 12): cartão só quando há algo.
    val treinamentos = lembrarTreinamentosPendentes()
    // Chamado urgente, calibração ou preventiva vencida (G9): cartão só quando há algo.
    val manutencao = lembrarPendenciasDeManutencao()
    // Rotina programada que passou da tolerância sem começar (G18): cartão só quando há.
    val rotinas = lembrarRotinasPendentes()
    // Aparelho da cozinha (item 9): "Trocar pessoa" logo abaixo do cabeçalho.
    val compartilhado = lembrarAparelhoCompartilhado()
    Column(Modifier.fillMaxSize().background(cores.papel2).windowInsetsPadding(WindowInsets.statusBars)) {
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
            LazyColumn(
                Modifier.widthIn(max = 840.dp).fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    EntradaSuave(ordem = 0) {
                        CabecalhoDoInicio(estado.nome, estado.nomeDaUnidade.ifBlank { "Selecionar unidade" },
                            estado.temPendencia, acoes.aoAbrirConta, acoes.aoTrocarUnidade, aoVerSincronizacao, aoConhecerApp)
                    }
                }
                if (compartilhado) item { EntradaSuave(ordem = 0) { BotaoTrocarPessoa() } }
                if (pendencias.temAlgo) item {
                    EntradaSuave(ordem = 1) { CartaoDePendenciasDaEquipe(pendencias, acoes.aoAbrirMural) }
                }
                if (treinamentos > 0) item {
                    EntradaSuave(ordem = 1) { CartaoDeTreinamentoPendente(treinamentos, acoes.aoAbrirTreinamentos) }
                }
                if (manutencao.isNotEmpty()) item {
                    EntradaSuave(ordem = 1) { CartaoDeManutencaoPendente(manutencao, acoes.aoAbrirManutencao) }
                }
                if (rotinas.isNotEmpty()) item {
                    EntradaSuave(ordem = 1) { CartaoDeRotinasPendentes(rotinas, acoes.aoAbrirVisita) }
                }
                if (painel == null) {
                    item {
                        EstadoVazio(if (estado.carregando) "Carregando" else "Escolha uma unidade", "As tarefas do turno aparecem aqui.")
                    }
                } else {
                    item { EntradaSuave(ordem = 1) { CartaoDoTurno(painel) } }
                    item { EntradaSuave(ordem = 2) { BlocoDeTarefas(painel.tarefas, acoes) } }
                    if (painel.vencemHoje.isNotEmpty()) item {
                        EntradaSuave(ordem = 3) { BlocoVencemHoje(painel.vencemHoje, acoes) }
                    }
                }
            }
        }
        if (painel != null) {
            Row(
                Modifier.widthIn(max = 840.dp).fillMaxWidth().align(Alignment.CenterHorizontally)
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                BotaoPrimario("Registrar lote", Modifier.weight(1.25f), aoTocar = acoes.aoRegistrarLote)
                BotaoSecundario("Medir", Modifier.weight(1f), aoTocar = acoes.aoAbrirTemperaturas)
            }
        }
    }
}

/**
 * O cartão escuro do topo: o turno, o progresso e o que fazer agora.
 *
 * É o cartão `noite` da tela, com o progresso em `menta`. O rótulo «Turno»
 * fica em caixa normal: rótulo em caixa alta acima de título não é do padrão.
 */
@Composable
private fun CartaoDoTurno(painel: RepositorioDoPainel.PainelDaCozinha) {
    val cores = LocalCores.current
    val resumo = painel.resumo
    CartaoNoite(
        Modifier.semantics(mergeDescendants = true) {
            contentDescription = "${resumo.titulo()}. ${resumo.progresso()}. ${resumo.rotuloDaProxima()}"
        }
    ) {
        Text("Turno", style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold),
            color = cores.noiteTexto)
        Text(resumo.titulo(), style = MaterialTheme.typography.headlineSmall,
            color = TextoSobreNoite, maxLines = 2, overflow = TextOverflow.Ellipsis)
        BarraNoite(resumo.fracao)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(resumo.progresso(), style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada),
                color = cores.noiteTexto, maxLines = 1)
            Text(resumo.rotuloDaProxima(), Modifier.weight(1f), style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold),
                color = TextoSobreNoite, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun BlocoDeTarefas(tarefas: List<TarefaDoTurno>, acoes: AcoesDoInicio) {
    val cores = LocalCores.current
    val pendentes = tarefas.count { !it.feita }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SecaoDoInicio("Tarefas do turno", apoio = when (pendentes) {
            0 -> "tudo feito"
            1 -> "1 pendente"
            else -> "$pendentes pendentes"
        })
        CartaoDoInicio {
            if (tarefas.isEmpty()) {
                Text("Nenhum equipamento exige leitura neste turno.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                tarefas.forEach { tarefa -> LinhaDeTarefa(tarefa, acoes) }
            }
        }
    }
}

/** Tarefa do turno como linha de pendência: bolinha do estado e valor em mono ou a ação. */
@Composable
private fun LinhaDeTarefa(tarefa: TarefaDoTurno, acoes: AcoesDoInicio) {
    val cores = LocalCores.current
    val tom = when (tarefa.urgencia) {
        UrgenciaDaTarefa.FORA_DA_FAIXA -> TomDeSelo.CRITICO
        UrgenciaDaTarefa.EM_CURSO -> TomDeSelo.ATENCAO
        UrgenciaDaTarefa.PENDENTE -> TomDeSelo.NEUTRO
        UrgenciaDaTarefa.FEITA -> TomDeSelo.OK
    }
    val abrir: () -> Unit = when (tarefa.tipo) {
        TipoDeTarefa.MEDIR -> acoes.aoAbrirTemperaturas
        TipoDeTarefa.RESFRIAMENTO -> ({ acoes.aoAbrirResfriamento(tarefa.referencia) })
    }
    val medir = tarefa.tipo == TipoDeTarefa.MEDIR && !tarefa.feita
    LinhaDeEstado(
        titulo = tarefa.titulo,
        tom = tom,
        detalhe = tarefa.detalhe,
        valor = if (medir) null else tarefa.lateral,
        corDoTitulo = if (tarefa.feita) cores.tinta3 else null,
        corDoValor = when (tarefa.urgencia) {
            UrgenciaDaTarefa.FEITA -> cores.ok
            UrgenciaDaTarefa.FORA_DA_FAIXA -> cores.critico
            else -> cores.atencao
        },
        acessorio = if (medir) ({
            BotaoDaLinha("Medir", primario = tarefa.urgencia == UrgenciaDaTarefa.FORA_DA_FAIXA, aoTocar = abrir)
        }) else null,
        aoTocar = abrir
    )
}

@Composable
private fun BlocoVencemHoje(lotes: List<LoteDeHoje>, acoes: AcoesDoInicio) {
    val cores = LocalCores.current
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SecaoDoInicio("Vencem hoje", apoio = lotes.size.toString(), acao = "Validades", aoTocarAcao = acoes.aoAbrirValidades)
        CartaoDoInicio {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                lotes.forEach { item ->
                    val tom = if (item.vencido) TomDeSelo.CRITICO else TomDeSelo.ATENCAO
                    LinhaDeEstado(
                        titulo = "${item.lote.nomeDoProduto} · ${item.lote.codigo}",
                        tom = tom,
                        detalhe = item.detalhe,
                        acessorio = { Selo(item.lateral, tom) },
                        aoTocar = { acoes.aoAbrirLote(item.lote.id) }
                    )
                }
            }
        }
    }
}
