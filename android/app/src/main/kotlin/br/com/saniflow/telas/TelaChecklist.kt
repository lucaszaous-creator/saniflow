package br.com.saniflow.telas

import androidx.compose.animation.core.animateFloatAsState

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.checklist.CondicoesDoRoteiro
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.design.BarraDeProgresso
import br.com.saniflow.design.BarraNoite
import br.com.saniflow.design.CartaoNoite
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.TextoSobreNoite
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.core.checklist.RespostaTipada
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.core.relatorio.BLOCO_DE_EXTRAS
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.setValue
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/**
 * Checklist da visita — o roteiro preenchido em campo, item a item.
 *
 * O progresso mostrado é `respondidos de total`, não o score: durante a visita o
 * que importa é quanto falta. O score aparece no encerramento, quando ele já
 * significa alguma coisa.
 */
class ModeloDeChecklist(
    private val aplicacao: SaniflowApp,
    private val visitaId: Id
) : ViewModel() {

    private val roteiroInterno = MutableStateFlow<Roteiro?>(null)
    val roteiro: StateFlow<Roteiro?> = roteiroInterno.asStateFlow()

    val visita: StateFlow<Visita?> = aplicacao.repositorioDeVisitas.observar(visitaId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val score: StateFlow<ScoreDeConformidade?> = combine(visita, roteiroInterno) { visita, roteiro ->
        if (visita != null && roteiro != null) ScoreDeConformidade.de(visita, roteiro) else null
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    init {
        viewModelScope.launch {
            val cabecalho = aplicacao.banco.visitaDao().buscar(visitaId.valor) ?: return@launch
            roteiroInterno.value = aplicacao.repositorioDeVisitas.roteiro(Id(cabecalho.roteiroId))
        }
    }

    /**
     * Resposta rápida direto na lista.
     *
     * Marcar "conforme" é o gesto mais repetido de uma vistoria — quarenta e
     * poucas vezes por visita. Exigir que a pessoa entre no item para dizer que
     * está tudo certo dobraria o tempo da visita sem acrescentar informação.
     */
    private val falhaDoExtra = MutableStateFlow<String?>(null)
    val erroDoExtra: StateFlow<String?> = falhaDoExtra.asStateFlow()
    private val gravandoExtra = MutableStateFlow(false)
    val salvandoExtra: StateFlow<Boolean> = gravandoExtra.asStateFlow()

    /** Item fora do roteiro: entra no relatório, pode virar apontamento, não muda a nota. */
    fun adicionarItemExtra(titulo: String, texto: String, tipo: TipoDeItem, gravidade: Gravidade, exigeFoto: Boolean, aoConcluir: () -> Unit) {
        if (gravandoExtra.value) return
        gravandoExtra.value = true
        falhaDoExtra.value = null
        viewModelScope.launch {
            try {
                val sessao = aplicacao.estadoDaSessao()
                aplicacao.repositorioDeVisitas.adicionarItemExtra(visitaId, titulo, texto, tipo, gravidade, exigeFoto, sessao.autoria())
                aoConcluir()
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                falhaDoExtra.value = erro.message ?: "Não foi possível acrescentar o item. Tente novamente."
            } finally {
                gravandoExtra.value = false
            }
        }
    }

    fun limparErroDoExtra() { falhaDoExtra.value = null }

    fun responderRapido(item: ItemDeRoteiro, resposta: RespostaDeItem) {
        viewModelScope.launch {
            val atual = visita.value ?: return@launch
            val sessao = aplicacao.estadoDaSessao()
            if (!atual.podeEditar(sessao.profissionalId ?: return@launch)) return@launch

            aplicacao.repositorioDeVisitas.responder(
                visitaId = visitaId,
                unidadeId = atual.unidadeId,
                itemId = item.id,
                resposta = resposta,
                comentario = null,
                anexos = emptyList(),
                autoria = sessao.autoria()
            )
        }
    }
}

@Composable
fun TelaChecklist(
    visitaId: Id,
    aoAbrirItem: (Id) -> Unit,
    aoEncerrar: () -> Unit,
    aoVoltar: () -> Unit
) {
    val modelo: ModeloDeChecklist = lembrarModelo { ModeloDeChecklist(it, visitaId) }
    val visita by modelo.visita.collectAsStateWithLifecycle()
    val roteiro by modelo.roteiro.collectAsStateWithLifecycle()
    val score by modelo.score.collectAsStateWithLifecycle()
    val erroDoExtra by modelo.erroDoExtra.collectAsStateWithLifecycle()
    val salvandoExtra by modelo.salvandoExtra.collectAsStateWithLifecycle()
    val app = androidx.compose.ui.platform.LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsStateWithLifecycle(initialValue = null)
    var criandoExtra by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf(false) }
    val cores = LocalCores.current

    MolduraDoFormulario(larguraMaxima = 900.dp) { amplo ->
        CabecalhoDeTela(
            titulo = "Visita técnica",
            subtitulo = visita?.nomeDaUnidade,
            aoVoltar = aoVoltar,
            acessorio = {
                score?.let { Selo("${it.respondidos}/${it.total}", TomDeSelo.INFO) }
            }
        )

        val roteiroAtual = roteiro ?: return@MolduraDoFormulario
        val visitaAtual = visita ?: return@MolduraDoFormulario
        val scoreAtual = score
        val extras = visitaAtual.itensExtras.sortedBy { it.ordem }
        val extrasSemResposta = extras.count { visitaAtual.respostas[it.id] == null }
        val podeEditar = sessao?.profissionalId?.let(visitaAtual::podeEditar) == true
        val completo = scoreAtual?.completo == true && extrasSemResposta == 0
        // Regras do modelo: sub-item fechado some da lista; a evidência pedida aparece na linha.
        val avaliacao = androidx.compose.runtime.remember(roteiroAtual, visitaAtual.respostas) {
            CondicoesDoRoteiro.avaliar(roteiroAtual.itens, visitaAtual.respostas.mapValues { it.value.resposta })
        }
        val totalVisivel = scoreAtual?.total ?: roteiroAtual.itens.size
        val progresso by animateFloatAsState(
            targetValue = (scoreAtual?.respondidos ?: 0).toFloat() / totalVisivel.coerceAtLeast(1),
            label = "itens respondidos"
        )

        LazyVerticalGrid(columns = GridCells.Fixed(if (amplo) 2 else 1), modifier = Modifier.fillMaxSize()) {
            item(span = { GridItemSpan(maxLineSpan) }) {
                Column {
                val titulo = if (visitaAtual.roteiroVersao > 1) "${roteiroAtual.nome} · versão ${visitaAtual.roteiroVersao}" else roteiroAtual.nome
                val contagem = "${scoreAtual?.respondidos ?: 0} de $totalVisivel itens respondidos"
                if (visitaAtual.encerradaEm == null) {
                    // Visita em andamento: o cartão `noite` da tela, com o progresso em `menta`.
                    CartaoNoite(Modifier.padding(Medidas.margem)) {
                        Text(titulo, style = MaterialTheme.typography.headlineSmall, color = TextoSobreNoite)
                        Text(contagem, style = MaterialTheme.typography.bodyMedium, color = cores.noiteTexto)
                        BarraNoite(progresso)
                    }
                } else Column(Modifier.padding(Medidas.margem)) {
                    // O mockup traz o estabelecimento como campo, e não só como
                    // subtítulo: quem preenche o roteiro atende três unidades no
                    // mesmo dia, e responder pela unidade errada é retrabalho que
                    // só aparece na revisão.
                    Text(titulo, style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    Text(contagem, style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    BarraDeProgresso(
                        progresso = progresso
                    )
                }
                Regua(forte = true)
                }
            }

            roteiroAtual.blocos.forEach { bloco ->
                val visiveisDoBloco = roteiroAtual.itensDoBloco(bloco).filter { avaliacao.visivel(it.id) }
                if (visiveisDoBloco.isEmpty()) return@forEach
                item(key = "bloco-$bloco", span = { GridItemSpan(maxLineSpan) }) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(Medidas.margem, Medidas.espaco),
                    ) {
                        Text(bloco, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                        val doBloco = visiveisDoBloco
                        val respondidos = doBloco.count { visitaAtual.respostas[it.id] != null }
                        Text(
                            "$respondidos/${doBloco.size}",
                            style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada, fontWeight = FontWeight.Medium),
                            color = cores.tinta3
                        )
                    }
                }

                items(visiveisDoBloco, key = { it.id.valor }) { item ->
                    LinhaDoChecklist(
                        item, visitaAtual.respostas[item.id],
                        abertoPor = avaliacao.abertoPor[item.id]?.mapNotNull { pai -> roteiroAtual.itens.firstOrNull { it.id == pai }?.titulo }?.joinToString(", "),
                        falta = evidenciaQueFalta(avaliacao.exigenciasDe(item.id), visitaAtual, item)
                    ) { aoAbrirItem(item.id) }
                }
            }

            // Itens extras: seção própria, fora da nota, como no relatório.
            if (extras.isNotEmpty() || podeEditar) {
                item(key = "bloco-extras", span = { GridItemSpan(maxLineSpan) }) {
                    Column(Modifier.fillMaxWidth().padding(Medidas.margem, Medidas.espaco)) {
                        Row {
                            Text(BLOCO_DE_EXTRAS, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                            if (extras.isNotEmpty()) Text("${extras.size - extrasSemResposta}/${extras.size}",
                                style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada, fontWeight = FontWeight.Medium), color = cores.tinta3)
                        }
                        Text("Problemas fora do roteiro. Entram no relatório e podem gerar apontamento, mas não mudam a nota.",
                            style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                        if (podeEditar) {
                            Spacer(Modifier.height(Medidas.espacoCurto))
                            BotaoSecundario("Adicionar item extra") { modelo.limparErroDoExtra(); criandoExtra = true }
                        }
                    }
                }
                items(extras, key = { "extra-${it.id.valor}" }) { item ->
                    LinhaDoChecklist(item, visitaAtual.respostas[item.id]) { aoAbrirItem(item.id) }
                }
            }

            item(span = { GridItemSpan(maxLineSpan) }) {
                Column {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(Modifier.padding(horizontal = Medidas.margem)) {
                    BotaoPrimario(
                        texto = if (visitaAtual.encerradaEm != null) "Abrir relatório" else "Encerrar visita",
                        habilitado = visitaAtual.encerradaEm != null || completo,
                        aoTocar = aoEncerrar
                    )
                    if (!completo) {
                        Spacer(Modifier.height(Medidas.espacoCurto))
                        Text(
                            "Faltam ${(scoreAtual?.naoRespondidos ?: 0) + extrasSemResposta} itens. " +
                                "O relatório só é gerado com o roteiro completo.",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta3
                        )
                    }
                }
                Spacer(Modifier.height(96.dp))
                }
            }
        }
    }

    if (criandoExtra) {
        DialogoDeItemExtra(
            salvando = salvandoExtra,
            erro = erroDoExtra,
            aoSalvar = { titulo, texto, tipo, gravidade, foto ->
                modelo.adicionarItemExtra(titulo, texto, tipo, gravidade, foto) { criandoExtra = false }
            },
            aoCancelar = { criandoExtra = false }
        )
    }
}

/** O que a regra do modelo pede e ainda não está na visita: `foto e comentário`, ou null. */
internal fun evidenciaQueFalta(exige: CondicoesDoRoteiro.Exigencias, visita: Visita, item: ItemDeRoteiro): String? {
    val resposta = visita.respostas[item.id]
    return CondicoesDoRoteiro.Exigencias(
        foto = exige.foto && resposta?.anexos.isNullOrEmpty(),
        comentario = exige.comentario && resposta?.comentario.isNullOrBlank(),
        acao = exige.acao && visita.naoConformidades.none { it.itemId == item.id }
    ).takeIf { it.alguma }?.rotulo()
}

/** Linha do item: o selo mostra a resposta e, nos itens tipados, o valor dado. */
@Composable
private fun LinhaDoChecklist(
    item: ItemDeRoteiro,
    resposta: RespostaDeVisita?,
    abertoPor: String? = null,
    falta: String? = null,
    aoTocar: () -> Unit
) {
    val cores = LocalCores.current
    val tipo = resposta?.resposta
    Column {
        LinhaDeLista(
            titulo = item.titulo,
            detalhe = listOfNotNull(
                falta?.let { "Falta $it" },
                abertoPor?.let { "Aberto por $it" },
                RespostaTipada.rotuloDoValor(item, resposta?.valor)?.take(60),
                item.faixa?.rotulo()?.takeIf { it.isNotEmpty() && resposta == null }?.let { "faixa $it" },
                item.normaReferencia.takeIf { resposta?.valor == null }
            ).joinToString(" · ").ifBlank { null },
            marcador = when (tipo) {
                RespostaDeItem.CONFORME -> cores.ok
                RespostaDeItem.NAO_CONFORME -> cores.critico
                RespostaDeItem.NAO_SE_APLICA -> cores.tinta4
                RespostaDeItem.REGISTRADO -> cores.info
                null -> cores.linha
            },
            selo = {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (item.critico) Selo("Item crítico", TomDeSelo.ATENCAO)
                Selo(
                    texto = when (tipo) {
                        RespostaDeItem.CONFORME -> "Conforme"
                        RespostaDeItem.NAO_CONFORME -> "Não conforme"
                        RespostaDeItem.NAO_SE_APLICA -> "Não se aplica"
                        RespostaDeItem.REGISTRADO -> "Registrado"
                        null -> if (item.tipo == TipoDeItem.CONFORMIDADE) "Avaliar" else "Responder"
                    },
                    tom = when (tipo) {
                        RespostaDeItem.CONFORME -> TomDeSelo.OK
                        RespostaDeItem.NAO_CONFORME -> TomDeSelo.CRITICO
                        RespostaDeItem.NAO_SE_APLICA -> TomDeSelo.NEUTRO
                        RespostaDeItem.REGISTRADO -> TomDeSelo.INFO
                        null -> TomDeSelo.INFO
                    }
                )
                }
            },
            aoTocar = aoTocar
        )
    }
}

/** Item extra: título, o que foi visto e se é conformidade ou só registro. */
@Composable
private fun DialogoDeItemExtra(
    salvando: Boolean,
    erro: String?,
    aoSalvar: (String, String, TipoDeItem, Gravidade, Boolean) -> Unit,
    aoCancelar: () -> Unit
) {
    var titulo by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf("") }
    var texto by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf("") }
    var conformidade by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf(true) }
    var gravidade by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf(Gravidade.MEDIA) }
    var foto by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf(true) }
    val cores = LocalCores.current
    androidx.compose.material3.AlertDialog(
        onDismissRequest = { if (!salvando) aoCancelar() },
        title = { Text("Item extra") },
        text = {
            Column(
                Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
            ) {
                CampoDeFormulario(rotulo = "Título", valor = titulo, aoMudar = { titulo = it }, dica = "Ralo sem tampa na copa")
                CampoDeFormulario(rotulo = "O que foi visto", valor = texto, aoMudar = { texto = it },
                    dica = "Opcional", linhas = 3)
                Text("Tipo", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
                SeletorDeOpcoes(opcoes = listOf(true, false), escolhida = conformidade,
                    rotulo = { if (it) "Conforme / não conforme" else "Texto" }, aoEscolher = { conformidade = it })
                if (conformidade) {
                    Text("Gravidade do apontamento", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
                    SeletorDeOpcoes(opcoes = Gravidade.entries, escolhida = gravidade, rotulo = { it.rotulo }, aoEscolher = { gravidade = it })
                    LinhaDeChave("Exige foto quando não conforme", foto) { foto = it }
                }
                erro?.let { AvisoDeFormulario(it) }
            }
        },
        confirmButton = {
            androidx.compose.material3.TextButton(
                onClick = { aoSalvar(titulo, texto, if (conformidade) TipoDeItem.CONFORMIDADE else TipoDeItem.TEXTO, gravidade, foto) },
                enabled = !salvando && titulo.isNotBlank()
            ) { Text(if (salvando) "Salvando…" else "Acrescentar") }
        },
        dismissButton = { androidx.compose.material3.TextButton(onClick = aoCancelar, enabled = !salvando) { Text("Cancelar") } }
    )
}
