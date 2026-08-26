package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Anexo
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Item do roteiro — conforme, não conforme ou N/A, com evidência anexa.
 *
 * Os três botões ocupam a largura inteira e têm altura de alvo grande. Esta é a
 * tela em que a pessoa está de luva, no meio do salão, e um toque errado aqui
 * distorce o score da unidade.
 */
class ModeloDeItem(
    private val aplicacao: SaniflowApp,
    private val visitaId: Id,
    private val itemId: Id
) : ViewModel() {

    data class Estado(
        val item: ItemDeRoteiro? = null,
        val resposta: RespostaDeVisita? = null,
        val posicao: Int = 0,
        val totalDoBloco: Int = 0,
        val bloco: String = "",
        val proximoItem: Id? = null,
        val somenteLeitura: Boolean = false
    )

    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()

    init {
        viewModelScope.launch { carregar() }
    }

    private suspend fun carregar() {
        val cabecalho = aplicacao.banco.visitaDao().buscar(visitaId.valor) ?: return
        val roteiro = aplicacao.repositorioDeVisitas.roteiro(Id(cabecalho.roteiroId)) ?: return
        val item = roteiro.itens.firstOrNull { it.id == itemId } ?: return
        val doBloco = roteiro.itensDoBloco(item.bloco)
        val posicao = doBloco.indexOfFirst { it.id == itemId }

        val respostas = aplicacao.banco.visitaDao().respostasAgora(visitaId.valor)
        val minha = respostas.firstOrNull { it.itemId == itemId.valor }

        val sessao = aplicacao.estadoDaSessao()
        val ordenados = roteiro.itens.sortedBy { it.ordem }
        val indiceGeral = ordenados.indexOfFirst { it.id == itemId }

        interno.value = Estado(
            item = item,
            resposta = minha?.let {
                RespostaDeVisita(
                    itemId = Id(it.itemId),
                    resposta = RespostaDeItem.valueOf(it.resposta),
                    comentario = it.comentario,
                    respondidoEm = it.respondidoEm
                )
            },
            posicao = posicao + 1,
            totalDoBloco = doBloco.size,
            bloco = item.bloco,
            proximoItem = ordenados.getOrNull(indiceGeral + 1)?.id,
            somenteLeitura = sessao.profissionalId != Id(cabecalho.donoId) ||
                cabecalho.encerradaEm != null
        )
    }

    fun responder(resposta: RespostaDeItem, comentario: String?, anexos: List<Anexo> = emptyList()) {
        viewModelScope.launch {
            val cabecalho = aplicacao.banco.visitaDao().buscar(visitaId.valor) ?: return@launch
            val sessao = aplicacao.estadoDaSessao()

            aplicacao.repositorioDeVisitas.responder(
                visitaId = visitaId,
                unidadeId = Id(cabecalho.unidadeId),
                itemId = itemId,
                resposta = resposta,
                comentario = comentario?.takeIf { it.isNotBlank() },
                anexos = anexos,
                autoria = sessao.autoria()
            )
            carregar()
        }
    }
}

@Composable
fun TelaItemDoRoteiro(
    visitaId: Id,
    itemId: Id,
    aoAbrirApontamento: (Id) -> Unit,
    aoIrParaItem: (Id) -> Unit,
    aoVoltar: () -> Unit
) {
    val modelo: ModeloDeItem = lembrarModelo { ModeloDeItem(it, visitaId, itemId) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    var comentario by remember(itemId) { mutableStateOf("") }
    LaunchedEffect(estado.resposta) {
        estado.resposta?.comentario?.let { comentario = it }
    }

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = estado.bloco.ifBlank { "Item do roteiro" },
            subtitulo = "${estado.posicao}/${estado.totalDoBloco}",
            aoVoltar = aoVoltar,
            acessorio = {
                estado.resposta?.let {
                    Selo(
                        texto = it.resposta.rotulo.lowercase(),
                        tom = when (it.resposta) {
                            RespostaDeItem.CONFORME -> TomDeSelo.OK
                            RespostaDeItem.NAO_CONFORME -> TomDeSelo.CRITICO
                            RespostaDeItem.NAO_SE_APLICA -> TomDeSelo.NEUTRO
                        }
                    )
                }
            }
        )

        val item = estado.item ?: return@Column

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
        ) {
            Column(Modifier.padding(Medidas.margem)) {
                Text(
                    buildAnnotatedString {
                        withStyle(SpanStyle(color = cores.tinta3)) {
                            append("${item.ordem}. ")
                        }
                        append(item.texto)
                    },
                    style = MaterialTheme.typography.bodyLarge,
                    color = cores.tinta
                )
                item.normaReferencia?.let {
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    RotuloMono(it)
                }
            }
            Regua(forte = true)

            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(Medidas.margem),
                horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
            ) {
                BotaoDeResposta(
                    texto = "Conforme",
                    marca = "✓",
                    escolhido = estado.resposta?.resposta == RespostaDeItem.CONFORME,
                    cor = cores.ok,
                    fundo = cores.okFundo,
                    modifier = Modifier.weight(1f),
                    habilitado = !estado.somenteLeitura
                ) { modelo.responder(RespostaDeItem.CONFORME, comentario) }

                BotaoDeResposta(
                    texto = "Não conf.",
                    marca = "✕",
                    escolhido = estado.resposta?.resposta == RespostaDeItem.NAO_CONFORME,
                    cor = cores.critico,
                    fundo = cores.criticoFundo,
                    modifier = Modifier.weight(1f),
                    habilitado = !estado.somenteLeitura
                ) {
                    modelo.responder(RespostaDeItem.NAO_CONFORME, comentario)
                    aoAbrirApontamento(item.id)
                }

                if (item.permiteNaoSeAplica) {
                    BotaoDeResposta(
                        texto = "N/A",
                        marca = "—",
                        escolhido = estado.resposta?.resposta == RespostaDeItem.NAO_SE_APLICA,
                        cor = cores.tinta3,
                        fundo = cores.papel3,
                        modifier = Modifier.weight(1f),
                        habilitado = !estado.somenteLeitura
                    ) { modelo.responder(RespostaDeItem.NAO_SE_APLICA, comentario) }
                }
            }

            if (!item.permiteNaoSeAplica) {
                Text(
                    "Este item não aceita N/A: a exigência se aplica a qualquer serviço de alimentação.",
                    Modifier.padding(horizontal = Medidas.margem),
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3
                )
            }

            Spacer(Modifier.height(Medidas.espaco))
            Regua()

            Column(Modifier.padding(Medidas.margem)) {
                RotuloMono("Comentário")
                Spacer(Modifier.height(Medidas.espacoCurto))
                CampoDeTextoSimples(
                    valor = comentario,
                    aoMudar = { comentario = it },
                    dica = "Observação sobre o item, opcional",
                    habilitado = !estado.somenteLeitura,
                    linhas = 4
                )
                if (estado.resposta?.resposta == RespostaDeItem.NAO_CONFORME &&
                    item.exigeFotoQuandoNaoConforme
                ) {
                    Spacer(Modifier.height(Medidas.espaco))
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(Medidas.raio2))
                            .background(cores.atencaoFundo)
                            .padding(12.dp)
                    ) {
                        Text(
                            "Este item exige foto quando não conforme. A visita não encerra sem a evidência.",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.atencao
                        )
                    }
                }
            }

            Column(
                Modifier.padding(horizontal = Medidas.margem),
                verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
            ) {
                if (estado.resposta?.resposta == RespostaDeItem.NAO_CONFORME) {
                    BotaoSecundario("Abrir apontamento com foto") { aoAbrirApontamento(item.id) }
                }
                estado.proximoItem?.let { proximo ->
                    BotaoPrimario("Próximo item") { aoIrParaItem(proximo) }
                }
            }
            Spacer(Modifier.height(96.dp))
        }
    }
}

@Composable
private fun BotaoDeResposta(
    texto: String,
    marca: String,
    escolhido: Boolean,
    cor: androidx.compose.ui.graphics.Color,
    fundo: androidx.compose.ui.graphics.Color,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    aoTocar: () -> Unit
) {
    val cores = LocalCores.current
    Column(
        modifier
            .height(Medidas.alvoDeToqueGrande)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(if (escolhido) fundo else cores.papel)
            .border(1.dp, if (escolhido) cor else cores.linha, RoundedCornerShape(Medidas.raio2))
            .clickable(enabled = habilitado, onClick = aoTocar)
            .padding(4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Text(marca, style = MaterialTheme.typography.titleLarge, color = if (escolhido) cor else cores.tinta3)
        Text(
            texto,
            style = MaterialTheme.typography.bodySmall,
            color = if (escolhido) cor else cores.tinta2
        )
    }
}

/** Campo de texto sem Material — mantém a régua fina do resto do produto. */
@Composable
fun CampoDeTextoSimples(
    valor: String,
    aoMudar: (String) -> Unit,
    dica: String,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    linhas: Int = 1
) {
    val cores = LocalCores.current
    Box(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Medidas.raio2))
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
            .background(cores.papel)
            .padding(horizontal = 12.dp, vertical = 12.dp)
    ) {
        if (valor.isEmpty()) {
            Text(dica, style = MaterialTheme.typography.bodyMedium, color = cores.tinta4)
        }
        BasicTextField(
            value = valor,
            onValueChange = aoMudar,
            enabled = habilitado,
            minLines = linhas,
            textStyle = MaterialTheme.typography.bodyMedium.copy(color = cores.tinta),
            cursorBrush = androidx.compose.ui.graphics.SolidColor(cores.acento),
            modifier = Modifier.fillMaxWidth()
        )
    }
}
