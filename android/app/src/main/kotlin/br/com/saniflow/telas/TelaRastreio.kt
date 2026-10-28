package br.com.saniflow.telas

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.captura.Qr
import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MovimentoDeLote
import br.com.saniflow.core.modelo.formatoBr
import br.com.saniflow.core.modelo.formatoCompletoBr
import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.core.validade.SituacaoDeValidade
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * Rastreio do lote — o que a leitura do QR abre.
 *
 * Mostra o histórico completo: quem etiquetou, onde guardou, quem conferiu a
 * temperatura e o que aconteceu depois. É esta tela que transforma uma etiqueta
 * colada num pote em rastreabilidade defensável.
 */
class ModeloDeRastreio(
    private val aplicacao: SaniflowApp,
    private val loteId: Id
) : ViewModel() {

    private val falha = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)
    val erro: StateFlow<String?> = falha

    private val lendo = kotlinx.coroutines.flow.MutableStateFlow(true)
    val carregando: StateFlow<Boolean> = lendo
    private val gravandoBaixa = kotlinx.coroutines.flow.MutableStateFlow(false)
    val salvandoBaixa: StateFlow<Boolean> = gravandoBaixa
    val lote: StateFlow<Lote?> = aplicacao.repositorioDeLotes.observar(loteId)
        .onEach { lendo.value = false }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val movimentos: StateFlow<List<MovimentoDeLote>> =
        aplicacao.repositorioDeLotes.movimentos(loteId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun darBaixa(motivo: MotivoDeBaixa, observacao: String?) {
        if (gravandoBaixa.value) return
        gravandoBaixa.value = true
        viewModelScope.launch {
            falha.value = null
            try {
            val atual = lote.value ?: return@launch
            val sessao = aplicacao.estadoDaSessao()
            aplicacao.repositorioDeLotes.darBaixa(
                loteId = loteId,
                motivo = motivo,
                quantidade = atual.quantidade,
                observacao = observacao,
                custoEstimado = custoEstimado(atual),
                autoria = sessao.autoria()
            )
            br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(aplicacao)
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (erro: Exception) {
                falha.value = erro.message ?: "Não foi possível salvar a baixa. Tente novamente."
            } finally {
                gravandoBaixa.value = false
            }
        }
    }

    /**
     * Custo da perda.
     *
     * Sai da ficha técnica quando o produto tem uma. Sem ficha, o custo fica em
     * branco em vez de ser estimado: número inventado num relatório de perdas
     * contamina a única métrica que faz a cozinha mudar de comportamento.
     */
    private suspend fun custoEstimado(lote: Lote): Long? {
        val sessao = aplicacao.estadoDaSessao()
        if (!sessao.perfil.veCusto) return null
        val unidade = sessao.unidadeAtual ?: return null
        val produto = aplicacao.banco.cadastroDao().produto(lote.produtoId.valor) ?: return null
        val fichaId = produto.fichaTecnicaId?.let(::Id) ?: return null
        val ficha = aplicacao.repositorioDeCadastro.fichaCalculadaAgora(fichaId, unidade) ?: return null
        return br.com.saniflow.core.ficha.CustoDoLote.estimar(ficha, lote.quantidade, lote.unidadeDeMedida)
    }

    /** Excluir lote lançado errado: só gestor, com confirmação, e vira exclusão lógica no servidor. */
    val podeExcluir: StateFlow<Boolean> = aplicacao.sessao.estado
        .map { it.autenticado && it.perfil in setOf(br.com.saniflow.core.modelo.Perfil.RESPONSAVEL_TECNICA, br.com.saniflow.core.modelo.Perfil.NUTRICIONISTA) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    fun excluir(aoExcluir: () -> Unit) {
        if (gravandoBaixa.value) return
        gravandoBaixa.value = true
        viewModelScope.launch {
            falha.value = null
            try {
                aplicacao.repositorioDeGestao.excluirLote(loteId, aplicacao.estadoDaSessao().autoria())
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(aplicacao)
                aoExcluir()
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (erro: Exception) {
                falha.value = erro.message ?: "Não foi possível excluir o lote."
            } finally {
                gravandoBaixa.value = false
            }
        }
    }

    suspend fun etiqueta(): EtiquetaDeManipulado? {
        val atual = lote.value ?: return null
        val sessao = aplicacao.estadoDaSessao()
        // Reimpressão sai igual à primeira: a norma estadual vem da unidade.
        return EtiquetaDeManipulado.de(
            atual,
            sessao.nomeDaUnidadeAtual,
            normas = aplicacao.repositorioDeLotes.normasDaUnidade(atual.unidadeId)
        )
    }
}

@Composable
fun TelaRastreio(loteId: Id, aoVoltar: () -> Unit) {
    val modelo: ModeloDeRastreio = lembrarModelo { ModeloDeRastreio(it, loteId) }
    val erro by modelo.erro.collectAsStateWithLifecycle()
    val carregando by modelo.carregando.collectAsStateWithLifecycle()
    val lote by modelo.lote.collectAsStateWithLifecycle()
    val movimentos by modelo.movimentos.collectAsStateWithLifecycle()
    val salvandoBaixa by modelo.salvandoBaixa.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    var escolhendoMotivo by remember { mutableStateOf(false) }
    var motivoSelecionado by remember(loteId) { mutableStateOf<MotivoDeBaixa?>(null) }
    var observacao by remember(loteId) { mutableStateOf("") }
    val podeExcluir by modelo.podeExcluir.collectAsStateWithLifecycle()
    var confirmandoExclusao by remember(loteId) { mutableStateOf(false) }
    if (confirmandoExclusao) {
        ConfirmacaoDeExclusao(
            titulo = "Excluir lote?",
            texto = "Use só para lote lançado por engano. Para perda ou consumo, registre a baixa: ela entra no relatório de perdas.",
            aoConfirmar = { confirmandoExclusao = false; modelo.excluir(aoVoltar) },
            aoCancelar = { confirmandoExclusao = false }
        )
    }
    LaunchedEffect(lote?.ativo) {
        if (lote?.ativo == false) { motivoSelecionado = null; escolhendoMotivo = false }
    }

    motivoSelecionado?.let { motivo ->
        AlertDialog(onDismissRequest = { if (!salvandoBaixa) motivoSelecionado = null },
            title = { Text("Confirmar baixa") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text("${lote?.nomeDoProduto.orEmpty()} · ${lote?.codigo.orEmpty()}", style = MaterialTheme.typography.bodyMedium)
                    DetalheDaArea("Motivo", motivo.rotulo)
                    Text("A baixa usa toda a quantidade deste lote e permanece no histórico.", style = MaterialTheme.typography.bodySmall)
                    CampoDeFormulario("Observação (opcional)", observacao, { observacao = it },
                        dica = "Contexto para a equipe", linhas = 2, habilitado = !salvandoBaixa)
                    erro?.let { Text(it, color = cores.critico, style = MaterialTheme.typography.bodySmall) }
                }
            },
            confirmButton = { TextButton(enabled = !salvandoBaixa, onClick = {
                modelo.darBaixa(motivo, observacao.trim().takeIf { it.isNotEmpty() })
            }) { Text(if (salvandoBaixa) "Salvando…" else "Confirmar baixa") } },
            dismissButton = { TextButton(enabled = !salvandoBaixa, onClick = { motivoSelecionado = null }) { Text("Cancelar") } })
    }

    AreaResponsiva(larguraMaxima = 920.dp) {
        CabecalhoDeTela(
            titulo = "Rastreio do lote",
            subtitulo = lote?.codigo,
            aoVoltar = aoVoltar,
            acessorio = {
                lote?.let {
                    val situacao = it.situacao(LocalDateTime.now())
                    Selo(
                        texto = if (it.ativo) it.rotuloDePrazo(LocalDateTime.now()) else "baixado",
                        tom = when {
                            !it.ativo -> TomDeSelo.NEUTRO
                            situacao == SituacaoDeValidade.VENCIDO -> TomDeSelo.CRITICO
                            situacao == SituacaoDeValidade.VENCE_EM_48H -> TomDeSelo.ATENCAO
                            else -> TomDeSelo.OK
                        }
                    )
                }
            }
        )

        val atual = lote
        if (atual == null) {
            EstadoDaArea(if (carregando) "Carregando lote" else "Lote não encontrado",
                if (carregando) "Consultando os registros locais." else "Volte às validades para consultar outro registro.",
                icone = IconeDaArea.HISTORICO)
            return@AreaResponsiva
        }

        LazyColumn(Modifier.fillMaxSize()) {
            erro?.let { mensagem -> item { Text(mensagem, Modifier.padding(Medidas.margem), color = cores.critico) } }
            item {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(Medidas.margem),
                    verticalAlignment = Alignment.Top
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            atual.nomeDoProduto,
                            style = MaterialTheme.typography.headlineSmall,
                            color = cores.tinta
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            atual.codigo,
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.acento
                        )
                    }
                    Spacer(Modifier.width(Medidas.espaco))
                    Box(
                        Modifier
                            .size(88.dp)
                            .clip(RoundedCornerShape(Medidas.raio2))
                            .background(Color.White)
                            .padding(4.dp)
                    ) {
                        val imagem = remember(atual.id) {
                            Qr.imagem(EtiquetaDeManipulado.BASE_DO_QR + atual.id.valor, 240)
                        }
                        Image(
                            bitmap = imagem,
                            contentDescription = "QR de rastreio do lote ${atual.codigo}",
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }
                Regua(forte = true)
            }

            item {
                BlocoDaArea {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        DetalheDaArea("Validade", atual.validade.venceEm.toLocalDate().formatoBr(), Modifier.weight(1f),
                            corDoValor = if (atual.situacao(LocalDateTime.now()) == SituacaoDeValidade.VENCIDO) cores.critico else cores.tinta)
                        DetalheDaArea("Manipulação", atual.validade.manipuladoEm.formatoCompletoBr(), Modifier.weight(1f))
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        DetalheDaArea("Quantidade", formatarQuantidade(atual.quantidade, atual.unidadeDeMedida), Modifier.weight(1f))
                        DetalheDaArea("Conservação", atual.validade.conservacao.descricaoEtiqueta.lowercase().replaceFirstChar { it.uppercase() }, Modifier.weight(1f))
                    }
                    DetalheDaArea("Responsável", atual.autoria.rotuloEtiqueta())
                    atual.nomeDoLocal?.let { DetalheDaArea("Armazenamento", it) }
                    atual.baixa?.let { baixa ->
                        DetalheDaArea("Destinação", listOfNotNull(baixa.motivo.rotulo, baixa.observacao).joinToString(" · "), corDoValor = cores.critico)
                    }
                }
            }

            item {
                SecaoDaArea(
                    "Histórico",
                    Modifier.padding(Medidas.margem, Medidas.espaco)
                )
            }

            items(movimentos, key = { it.id.valor }) { movimento ->
                LinhaDoHistorico(movimento)
                Regua()
            }
            if (movimentos.isEmpty()) item {
                Text("Sem movimentos registrados neste aparelho.", Modifier.padding(horizontal = Medidas.margem, vertical = 12.dp),
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }

            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(
                    Modifier.widthIn(max = 460.dp).fillMaxWidth().padding(horizontal = Medidas.margem).animateContentSize(),
                    verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    if (atual.ativo) {
                        BotaoPrimario(if (escolhendoMotivo) "Fechar motivos" else "Registrar baixa") {
                            escolhendoMotivo = !escolhendoMotivo
                        }
                        AnimatedVisibility(escolhendoMotivo) {
                            SecaoDeFormulario("Motivo da baixa", detalhe = "Escolha o destino e confirme antes de registrar.") {
                            MotivoDeBaixa.entries.forEach { motivo ->
                                BotaoSecundario(motivo.rotulo) {
                                    observacao = ""
                                    motivoSelecionado = motivo
                                }
                            }
                            Text(
                                "A baixa exige motivo e fica registrada com autor, data e hora.",
                                style = MaterialTheme.typography.bodySmall,
                                color = cores.tinta3
                            )
                            }
                        }
                    } else {
                        Text(
                            "Este lote já recebeu baixa. O registro permanece consultável e não " +
                                "pode ser apagado.",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta3
                        )
                    }
                    if (podeExcluir) {
                        TextButton(enabled = !salvandoBaixa, onClick = { confirmandoExclusao = true }) {
                            Text("Excluir lote lançado por engano", color = cores.critico)
                        }
                    }
                    BotaoSecundario("Voltar", aoTocar = aoVoltar)
                }
                Spacer(Modifier.height(96.dp))
            }
        }
    }
}

@Composable
private fun LinhaDoHistorico(movimento: MovimentoDeLote) {
    val cores = LocalCores.current
    val quando = movimento.autoria.em.atZone(ZoneId.systemDefault()).toLocalDateTime()

    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = false) {}
            .padding(horizontal = Medidas.margem, vertical = 12.dp)
    ) {
        Box(
            Modifier
                .padding(top = 6.dp)
                .size(7.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(cores.acento)
        )
        Spacer(Modifier.width(Medidas.espaco))
        Column(Modifier.weight(1f)) {
            Text(
                movimento.tipo.rotulo,
                style = MaterialTheme.typography.titleMedium,
                color = cores.tinta
            )
            movimento.detalhe?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
            }
            Text(
                buildString {
                    append(quando.formatoCompletoBr())
                    append(" · ")
                    append(movimento.autoria.nome)
                    movimento.temperatura?.let {
                        append(" · ")
                        append(formatarTemperatura(it))
                    }
                    movimento.autoria.onde?.let {
                        append(" · ")
                        append(it.rotulo())
                    }
                },
                style = MaterialTheme.typography.labelSmall,
                color = cores.tinta3
            )
        }
    }
}
