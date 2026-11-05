package br.com.saniflow.telas

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import br.com.saniflow.design.Monoespacada
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.modelo.SituacaoDaAcaoCorretiva
import br.com.saniflow.core.relatorio.Acao5W2H
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.CancellationException
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.format.ResolverStyle
import java.util.Locale

/** Gestão do ciclo de vida de uma ação ligada ao apontamento da vistoria. */
class ModeloDePlanoDeAcao(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val carregando: Boolean = true,
        val nomeDaUnidade: String = "",
        val somenteLeitura: Boolean = false,
        val podeVerificar: Boolean = false,
        /** Custo é campo financeiro: só quem vê custo informa (G17). */
        val podeInformarCusto: Boolean = false,
        val apontamentos: List<NaoConformidade> = emptyList()
    )

    @OptIn(ExperimentalCoroutinesApi::class)
    val estado: StateFlow<Estado> = aplicacao.sessao.estado.flatMapLatest { sessao ->
        val registros = sessao.unidadeAtual
            ?.let(aplicacao.repositorioDeVisitas::todasAsNaoConformidades)
            ?: flowOf(emptyList())
        registros.map { itens ->
            Estado(
                carregando = false,
                nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                somenteLeitura = sessao.perfil.somenteLeitura,
                podeVerificar = sessao.perfil == Perfil.RESPONSAVEL_TECNICA || sessao.perfil == Perfil.NUTRICIONISTA,
                podeInformarCusto = sessao.perfil.veCusto && !sessao.perfil.somenteLeitura,
                apontamentos = itens
            )
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    suspend fun atribuir(item: NaoConformidade, acao: String, responsavel: String, prazo: LocalDate, detalhes: Acao5W2H.Detalhes) {
        val sessao = aplicacao.sessao.estado.first()
        aplicacao.repositorioDeVisitas.atribuirAcaoCorretiva(
            item.id, sessao.unidadeAtual ?: error("Escolha uma unidade antes de continuar."),
            acao, responsavel, prazo, sessao.autoria(), detalhes
        )
    }

    suspend fun registrarExecucao(item: NaoConformidade, descricao: String) {
        val sessao = aplicacao.sessao.estado.first()
        aplicacao.repositorioDeVisitas.registrarExecucaoDaAcao(
            item.id, sessao.unidadeAtual ?: error("Escolha uma unidade antes de continuar."),
            descricao, sessao.autoria()
        )
    }

    suspend fun excluir(item: NaoConformidade) {
        val sessao = aplicacao.sessao.estado.first()
        aplicacao.repositorioDeVisitas.excluirApontamento(item.id, sessao.autoria())
        br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(aplicacao)
    }

    suspend fun verificar(item: NaoConformidade, eficaz: Boolean, evidencia: String) {
        val sessao = aplicacao.sessao.estado.first()
        aplicacao.repositorioDeVisitas.verificarEficaciaDaAcao(
            item.id, sessao.unidadeAtual ?: error("Escolha uma unidade antes de continuar."),
            eficaz, evidencia, sessao.autoria()
        )
    }
}

private enum class EtapaDoDialogo { ATRIBUIR, EXECUTAR, VERIFICAR }

private data class EdicaoDaAcao(val item: NaoConformidade, val etapa: EtapaDoDialogo)

/**
 * Plano de ação da unidade atual.
 *
 * É a aba «Ações» da responsável técnica, sem voltar, e uma tela empilhada nos
 * demais caminhos. `soAtrasadas` abre direto no filtro que o alerta do Início
 * contou.
 */
@Composable
fun TelaPlanoDeAcao(aoVoltar: (() -> Unit)? = null, soAtrasadas: Boolean = false) {
    val modelo: ModeloDePlanoDeAcao = lembrarModelo { ModeloDePlanoDeAcao(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val escopo = rememberCoroutineScope()
    val cores = LocalCores.current
    var edicao by remember { mutableStateOf<EdicaoDaAcao?>(null) }
    var erro by remember { mutableStateOf<String?>(null) }
    var feedback by remember { mutableStateOf<String?>(null) }
    var salvando by remember { mutableStateOf(false) }
    var filtro by remember(soAtrasadas) { mutableStateOf(if (soAtrasadas) "Atrasadas" else "Abertas") }
    val hoje = LocalDate.now()
    var excluindo by remember { mutableStateOf<NaoConformidade?>(null) }
    excluindo?.let { alvo ->
        ConfirmacaoDeExclusao(
            titulo = "Excluir apontamento?",
            texto = "Use só para apontamento lançado por engano. Ele sai do plano e a exclusão fica registrada na trilha.",
            aoConfirmar = {
                excluindo = null
                escopo.launch {
                    try {
                        modelo.excluir(alvo)
                        feedback = "Apontamento excluído. A exclusão sobe na próxima sincronização."
                    } catch (cancelado: kotlinx.coroutines.CancellationException) {
                        throw cancelado
                    } catch (falha: Exception) {
                        feedback = falha.message ?: "Não foi possível excluir o apontamento."
                    }
                }
            },
            aoCancelar = { excluindo = null }
        )
    }
    val visiveis = estado.apontamentos.filter { when (filtro) {
        "Abertas" -> it.aberta
        "Atrasadas" -> it.atrasada(hoje)
        "Em verificação" -> it.aberta && it.situacaoAcao == SituacaoDaAcaoCorretiva.EM_VERIFICACAO
        "Concluídas" -> !it.aberta
        else -> true
    } }

    AreaResponsiva {
        val colunas = colunasDaArea()
        CabecalhoDeTela(
            titulo = "Ações corretivas",
            subtitulo = estado.nomeDaUnidade.ifBlank { "Não conformidades e verificação" },
            aoVoltar = aoVoltar
        )

        AnimatedVisibility(feedback != null) {
            Text(
                feedback.orEmpty(),
                Modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto),
                style = MaterialTheme.typography.bodySmall,
                color = cores.ok
            )
        }

        if (estado.apontamentos.isEmpty()) {
            EstadoDaArea(
                titulo = if (estado.carregando) "Carregando ações" else "Nenhuma ação corretiva",
                detalhe = if (estado.carregando) {
                    "Lendo os apontamentos gravados para esta unidade."
                } else {
                    "As ações registradas nas visitas aparecem aqui."
                }
            )
        } else {
            val abertas = estado.apontamentos.count { it.aberta }
            val aguardando = estado.apontamentos.count { it.situacaoAcao == SituacaoDaAcaoCorretiva.EM_VERIFICACAO }
            LazyColumn(Modifier.fillMaxSize()) {
                item {
                    IndicadoresDaArea(listOf(abertas.toString() to "Em aberto", aguardando.toString() to "A verificar"))
                    ChipsDaArea(listOf("Abertas", "Atrasadas", "Em verificação", "Concluídas", "Todas"), filtro, { it }, { filtro = it })
                    SecaoDaArea("Plano da unidade")
                }
                if (visiveis.isEmpty()) item { EstadoDaArea("Nenhuma ação nesta seleção", "Consulte outro estágio do plano.", icone = IconeDaArea.ACAO) }

                registrosEmColunas(visiveis, colunas, key = { it.id.valor }, agruparNoCompacto = false) { item ->
                    var detalhesAbertos by remember(item.id) { mutableStateOf(false) }
                    val prazo = item.prazo.format(DATE_FORMATTER)
                    val situacao = if (item.aberta) item.situacaoAcao else SituacaoDaAcaoCorretiva.CONCLUIDA
                    BlocoDaArea(modifier = Modifier.animateContentSize()) {
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(item.descricao, style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    buildAnnotatedString {
                                        append("${item.gravidade.rotulo} · prazo ")
                                        // O prazo é dado: sai em mono.
                                        withStyle(SpanStyle(fontFamily = Monoespacada)) { append(prazo) }
                                        append(" · ${if (!item.aberta) "encerrada" else if (item.atrasada(hoje)) "atrasada" else "aberta"}")
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = cores.tinta3
                                )
                            }
                            // Prazo vencido vale mais que a etapa: o filtro e a tela Mais já a
                            // contam como atrasada, e o selo diz o mesmo.
                            if (item.atrasada(hoje)) Selo("Atrasada", tom = TomDeSelo.CRITICO)
                            else Selo(
                                situacao.rotulo,
                                tom = when (situacao) {
                                    SituacaoDaAcaoCorretiva.PENDENTE -> TomDeSelo.ATENCAO
                                    SituacaoDaAcaoCorretiva.EM_ANDAMENTO -> TomDeSelo.INFO
                                    SituacaoDaAcaoCorretiva.EM_VERIFICACAO -> TomDeSelo.CRITICO
                                    SituacaoDaAcaoCorretiva.CONCLUIDA -> TomDeSelo.OK
                                }
                            )
                        }
                        Spacer(Modifier.height(Medidas.espacoCurto))
                        DetalheDaArea("Responsável", item.responsavel)
                        if (Acao5W2H.temDetalhes(item)) ResumoDo5W2H(item)
                        if (item.acaoCorretiva != null || item.execucaoDescricao != null || item.resultadoEficacia != null) {
                            TextButton(onClick = { detalhesAbertos = !detalhesAbertos }) {
                                Text(if (detalhesAbertos) "Recolher histórico" else "Ver histórico da ação")
                            }
                            AnimatedVisibility(detalhesAbertos) {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    item.acaoCorretiva?.let { DetalheDaArea("Ação definida", it) }
                                    item.execucaoDescricao?.let { DetalheDaArea("Execução registrada", it) }
                                    item.resultadoEficacia?.let { resultado ->
                                        DetalheDaArea("Verificação · ${resultado.rotulo}", item.verificacaoDescricao)
                                    }
                                }
                            }
                        }

                        if (item.aberta && !estado.somenteLeitura) {
                            Spacer(Modifier.height(Medidas.espacoCurto))
                            when (item.situacaoAcao) {
                                SituacaoDaAcaoCorretiva.PENDENTE -> BotaoPrimario(
                                    "Definir ação corretiva",
                                    aoTocar = { erro = null; edicao = EdicaoDaAcao(item, EtapaDoDialogo.ATRIBUIR) }
                                )
                                SituacaoDaAcaoCorretiva.EM_ANDAMENTO -> BotaoPrimario(
                                    "Registrar execução",
                                    aoTocar = { erro = null; edicao = EdicaoDaAcao(item, EtapaDoDialogo.EXECUTAR) }
                                )
                                SituacaoDaAcaoCorretiva.EM_VERIFICACAO -> if (estado.podeVerificar) {
                                    BotaoPrimario(
                                        "Verificar eficácia",
                                        aoTocar = { erro = null; edicao = EdicaoDaAcao(item, EtapaDoDialogo.VERIFICAR) }
                                    )
                                } else {
                                    Text(
                                        "Aguardando verificação da responsável técnica ou nutricionista.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = cores.tinta3
                                    )
                                }
                                SituacaoDaAcaoCorretiva.CONCLUIDA -> Unit
                            }
                        } else if (item.aberta && item.situacaoAcao == SituacaoDaAcaoCorretiva.EM_VERIFICACAO && !estado.podeVerificar) {
                            Text(
                                "Aguardando verificação da responsável técnica ou nutricionista.",
                                style = MaterialTheme.typography.bodySmall,
                                color = cores.tinta3
                            )
                        }
                        // Gestão (RT e nutricionista) pode tirar um apontamento lançado por engano.
                        if (estado.podeVerificar && !estado.somenteLeitura) {
                            TextButton(onClick = { excluindo = item }) { Text("Excluir apontamento", color = cores.critico) }
                        }
                    }
                }

                item { Spacer(Modifier.height(96.dp)) }
            }
        }
    }

    edicao?.let { atual ->
        DialogoDaAcao(
            edicao = atual,
            podeInformarCusto = estado.podeInformarCusto,
            erro = erro,
            salvando = salvando,
            aoCancelar = { if (!salvando) edicao = null },
            aoSalvar = { descricao, responsavel, prazo, eficaz, detalhes, completar ->
                if (salvando) return@DialogoDaAcao
                salvando = true
                escopo.launch {
                    try {
                        when (atual.etapa) {
                            EtapaDoDialogo.ATRIBUIR -> modelo.atribuir(atual.item, descricao, responsavel, requireNotNull(prazo), detalhes)
                            EtapaDoDialogo.EXECUTAR -> modelo.registrarExecucao(atual.item, descricao)
                            EtapaDoDialogo.VERIFICAR -> modelo.verificar(atual.item, eficaz, descricao)
                        }
                        feedback = when (atual.etapa) {
                            EtapaDoDialogo.ATRIBUIR -> "Ação atribuída e salva neste aparelho."
                            EtapaDoDialogo.EXECUTAR -> "Execução registrada; aguarda verificação técnica."
                            EtapaDoDialogo.VERIFICAR -> if (eficaz) "Eficácia confirmada; não conformidade concluída." else "Ação devolvida para nova execução."
                        }
                        edicao = null
                        completar(true, null)
                    } catch (cancelamento: CancellationException) {
                        throw cancelamento
                    } catch (falha: Exception) {
                        erro = falha.message ?: "Não foi possível salvar a atualização."
                        completar(false, erro)
                    } finally {
                        salvando = false
                    }
                }
            }
        )
    }
}

@Composable
private fun DialogoDaAcao(
    edicao: EdicaoDaAcao,
    podeInformarCusto: Boolean,
    erro: String?,
    salvando: Boolean,
    aoCancelar: () -> Unit,
    aoSalvar: (String, String, LocalDate?, Boolean, Acao5W2H.Detalhes, (Boolean, String?) -> Unit) -> Unit
) {
    val item = edicao.item
    var descricao by remember(item.id, edicao.etapa) {
        mutableStateOf(when (edicao.etapa) {
            EtapaDoDialogo.ATRIBUIR -> item.acaoCorretiva.orEmpty()
            EtapaDoDialogo.EXECUTAR -> ""
            EtapaDoDialogo.VERIFICAR -> ""
        })
    }
    var responsavel by remember(item.id, edicao.etapa) { mutableStateOf(item.responsavel) }
    var prazoTexto by remember(item.id, edicao.etapa) { mutableStateOf(item.prazo.format(DATE_FORMATTER)) }
    var eficaz by remember(item.id, edicao.etapa) { mutableStateOf(true) }
    var erroDePrazo by remember(item.id, edicao.etapa) { mutableStateOf<String?>(null) }
    // 5W2H (G17): opcional, recolhido até a pessoa pedir.
    var detalhar by remember(item.id, edicao.etapa) { mutableStateOf(Acao5W2H.temDetalhes(item)) }
    var porQue by remember(item.id, edicao.etapa) { mutableStateOf(item.porQue.orEmpty()) }
    var onde by remember(item.id, edicao.etapa) { mutableStateOf(item.onde.orEmpty()) }
    var como by remember(item.id, edicao.etapa) { mutableStateOf(item.como.orEmpty()) }
    var custoTexto by remember(item.id, edicao.etapa) {
        mutableStateOf(item.custoEstimadoCentavos?.let { Acao5W2H.custo(it).removePrefix("R$ ") }.orEmpty())
    }
    var erroDeCusto by remember(item.id, edicao.etapa) { mutableStateOf<String?>(null) }

    val titulo = when (edicao.etapa) {
        EtapaDoDialogo.ATRIBUIR -> "Definir ação corretiva"
        EtapaDoDialogo.EXECUTAR -> "Registrar execução"
        EtapaDoDialogo.VERIFICAR -> "Verificar eficácia"
    }
    val textoDoCampo = when (edicao.etapa) {
        EtapaDoDialogo.ATRIBUIR -> "Correção planejada"
        EtapaDoDialogo.EXECUTAR -> "O que foi feito"
        EtapaDoDialogo.VERIFICAR -> "Evidência da verificação"
    }

    AlertDialog(
        onDismissRequest = aoCancelar,
        title = { Text(titulo) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(item.descricao, style = MaterialTheme.typography.bodySmall)
                if (edicao.etapa != EtapaDoDialogo.ATRIBUIR && Acao5W2H.temDetalhes(item)) {
                    Text(
                        Acao5W2H.resumo(item).joinToString("\n") { "${it.rotulo}: ${it.valor}" },
                        style = MaterialTheme.typography.bodySmall
                    )
                }
                if (edicao.etapa == EtapaDoDialogo.VERIFICAR) {
                    Text("A execução informada: ${item.execucaoDescricao.orEmpty()}", style = MaterialTheme.typography.bodySmall)
                    SeletorDeOpcoes(opcoes = listOf(true, false), escolhida = eficaz,
                        rotulo = { if (it) "Eficaz" else "Não eficaz" }, aoEscolher = { eficaz = it })
                }
                CampoDeFormulario(
                    rotulo = textoDoCampo,
                    valor = descricao,
                    aoMudar = { descricao = it },
                    dica = textoDoCampo,
                    linhas = 3,
                    habilitado = !salvando
                )
                if (edicao.etapa == EtapaDoDialogo.ATRIBUIR) {
                    CampoDeFormulario(
                        rotulo = "Pessoa responsável",
                        valor = responsavel,
                        aoMudar = { responsavel = it },
                        dica = "Nome de quem executará a ação",
                        habilitado = !salvando
                    )
                    CampoDeFormulario(
                        rotulo = "Prazo",
                        valor = prazoTexto,
                        aoMudar = { prazoTexto = it; erroDePrazo = null },
                        dica = "dd/MM/aaaa",
                        apoio = "Dia, mês e ano para concluir a correção.",
                        erro = erroDePrazo,
                        habilitado = !salvando
                    )
                    TextButton(onClick = { detalhar = !detalhar }, enabled = !salvando) {
                        Text(if (detalhar) "Recolher 5W2H" else "Detalhar em 5W2H (opcional)")
                    }
                    if (detalhar) {
                        CampoDeFormulario(
                            rotulo = "Por quê / causa raiz",
                            valor = porQue,
                            aoMudar = { porQue = it.take(Acao5W2H.LIMITE_POR_QUE) },
                            dica = "O que causou a não conformidade",
                            linhas = 2,
                            habilitado = !salvando
                        )
                        CampoDeFormulario(
                            rotulo = "Onde",
                            valor = onde,
                            aoMudar = { onde = it.take(Acao5W2H.LIMITE_ONDE) },
                            dica = "Setor, equipamento ou local",
                            habilitado = !salvando
                        )
                        CampoDeFormulario(
                            rotulo = "Como",
                            valor = como,
                            aoMudar = { como = it.take(Acao5W2H.LIMITE_COMO) },
                            dica = "Passos para executar a correção",
                            linhas = 3,
                            habilitado = !salvando
                        )
                        if (podeInformarCusto) CampoDeFormulario(
                            rotulo = "Quanto (custo estimado)",
                            valor = custoTexto,
                            aoMudar = { custoTexto = it; erroDeCusto = null },
                            dica = "Ex.: 250,00",
                            apoio = "Em reais. Deixe em branco se não houver custo.",
                            erro = erroDeCusto,
                            teclado = KeyboardType.Decimal,
                            habilitado = !salvando
                        )
                    }
                }
                erro?.let { Text(it, color = LocalCores.current.critico, style = MaterialTheme.typography.bodySmall) }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !salvando && descricao.trim().length >= 4 &&
                    (edicao.etapa != EtapaDoDialogo.ATRIBUIR || responsavel.trim().length >= 3),
                onClick = {
                    val prazo = if (edicao.etapa == EtapaDoDialogo.ATRIBUIR) {
                        try {
                            LocalDate.parse(prazoTexto.trim(), DATE_FORMATTER)
                        } catch (_: DateTimeParseException) {
                            erroDePrazo = "Informe uma data válida no formato dd/MM/aaaa."
                            null
                        }
                    } else null
                    // Recolher o 5W2H só esconde os campos; o que foi digitado vai junto.
                    val detalhando = edicao.etapa == EtapaDoDialogo.ATRIBUIR
                    val custo = if (detalhando && podeInformarCusto) {
                        try {
                            Acao5W2H.lerCusto(custoTexto)
                        } catch (falha: IllegalArgumentException) {
                            erroDeCusto = falha.message
                            detalhar = true
                            -1L
                        }
                    } else null
                    // Sem permissão de custo, o valor que a gestão gravou continua no servidor (o campo vai nulo e é ignorado).
                    val detalhes = if (detalhando) Acao5W2H.Detalhes(porQue, onde, como, custo) else Acao5W2H.Detalhes()
                    if ((edicao.etapa != EtapaDoDialogo.ATRIBUIR || prazo != null) && custo != -1L) {
                        aoSalvar(descricao, responsavel, prazo, eficaz, detalhes) { sucesso, mensagem ->
                            if (!sucesso && mensagem != null) erroDePrazo = mensagem
                        }
                    }
                }
            ) { Text(if (salvando) "Salvando…" else "Salvar") }
        },
        dismissButton = { TextButton(onClick = aoCancelar, enabled = !salvando) { Text("Cancelar") } }
    )
}

/** Plano 5W2H da ação, só com o que foi preenchido (G17). */
@Composable
private fun ResumoDo5W2H(item: NaoConformidade) {
    Column(Modifier.padding(top = 4.dp)) {
        Text("Plano 5W2H", style = MaterialTheme.typography.labelLarge, color = LocalCores.current.tinta)
        Acao5W2H.resumo(item).forEach { DetalheDaArea(it.rotulo, it.valor) }
    }
}

private val DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("dd/MM/uuuu", Locale.forLanguageTag("pt-BR")).withResolverStyle(ResolverStyle.STRICT)
