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
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.modelo.SituacaoDaAcaoCorretiva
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
                apontamentos = itens
            )
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    suspend fun atribuir(item: NaoConformidade, acao: String, responsavel: String, prazo: LocalDate) {
        val sessao = aplicacao.sessao.estado.first()
        aplicacao.repositorioDeVisitas.atribuirAcaoCorretiva(
            item.id, sessao.unidadeAtual ?: error("Escolha uma unidade antes de continuar."),
            acao, responsavel, prazo, sessao.autoria()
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
                                Text(item.descricao, style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    "${item.gravidade.rotulo} · prazo $prazo · ${if (item.aberta) "aberta" else "encerrada"}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = cores.tinta3
                                )
                            }
                            Selo(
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
            erro = erro,
            salvando = salvando,
            aoCancelar = { if (!salvando) edicao = null },
            aoSalvar = { descricao, responsavel, prazo, eficaz, completar ->
                if (salvando) return@DialogoDaAcao
                salvando = true
                escopo.launch {
                    try {
                        when (atual.etapa) {
                            EtapaDoDialogo.ATRIBUIR -> modelo.atribuir(atual.item, descricao, responsavel, requireNotNull(prazo))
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
    erro: String?,
    salvando: Boolean,
    aoCancelar: () -> Unit,
    aoSalvar: (String, String, LocalDate?, Boolean, (Boolean, String?) -> Unit) -> Unit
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
                }
                erro?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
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
                    if (edicao.etapa != EtapaDoDialogo.ATRIBUIR || prazo != null) {
                        aoSalvar(descricao, responsavel, prazo, eficaz) { sucesso, mensagem ->
                            if (!sucesso && mensagem != null) erroDePrazo = mensagem
                        }
                    }
                }
            ) { Text(if (salvando) "Salvando…" else "Salvar") }
        },
        dismissButton = { TextButton(onClick = aoCancelar, enabled = !salvando) { Text("Cancelar") } }
    )
}

private val DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("dd/MM/uuuu", Locale.forLanguageTag("pt-BR")).withResolverStyle(ResolverStyle.STRICT)
