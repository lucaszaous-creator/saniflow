package br.com.saniflow.telas

import androidx.activity.compose.BackHandler

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircleOutline
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.RemoveCircleOutline
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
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
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeTextoSimples
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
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

    enum class Saida { VOLTAR, PROXIMO, APONTAMENTO }

    data class Estado(
        val item: ItemDeRoteiro? = null,
        val resposta: RespostaDeVisita? = null,
        val posicao: Int = 0,
        val totalDoBloco: Int = 0,
        val bloco: String = "",
        val proximoItem: Id? = null,
        val somenteLeitura: Boolean = false,
        val comentario: String = "",
        val salvando: Boolean = false,
        val erro: String? = null,
        val saida: Saida? = null
    )

    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()

    init {
        viewModelScope.launch {
            try { carregar() }
            catch (cancelado: kotlinx.coroutines.CancellationException) { throw cancelado }
            catch (erro: Exception) { interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível abrir este item.") }
        }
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

        val anexos = minha?.anexos.orEmpty().map { id ->
            checkNotNull(aplicacao.banco.anexoDao().buscarUm(id)) { "Uma evidência deste item está indisponível. Sincronize e tente novamente." }.paraDominio()
        }
        interno.value = interno.value.copy(
            item = item,
            resposta = minha?.let {
                RespostaDeVisita(
                    itemId = Id(it.itemId),
                    resposta = RespostaDeItem.valueOf(it.resposta),
                    comentario = it.comentario,
                    respondidoEm = it.respondidoEm,
                    anexos = anexos
                )
            },
            posicao = posicao + 1,
            totalDoBloco = doBloco.size,
            bloco = item.bloco,
            proximoItem = ordenados.getOrNull(indiceGeral + 1)?.id,
            somenteLeitura = sessao.profissionalId != Id(cabecalho.donoId) ||
                cabecalho.encerradaEm != null,
            comentario = minha?.comentario.orEmpty()
        )
    }

    fun comentar(texto: String) {
        if (!interno.value.salvando && !interno.value.somenteLeitura)
            interno.value = interno.value.copy(comentario = texto, erro = null)
    }

    fun consumirSaida() { interno.value = interno.value.copy(saida = null) }

    fun sair(destino: Saida) {
        val atual = interno.value
        if (atual.salvando) return
        val resposta = atual.resposta
        if (atual.somenteLeitura || atual.comentario.takeIf(String::isNotBlank) == resposta?.comentario) {
            interno.value = atual.copy(saida = destino)
        } else if (resposta != null) {
            responder(resposta.resposta, destino)
        } else {
            interno.value = atual.copy(erro = "Selecione uma resposta para salvar esta observação antes de sair.")
        }
    }

    fun responder(resposta: RespostaDeItem, destino: Saida? = null) {
        val atual = interno.value
        if (atual.salvando || atual.somenteLeitura || atual.item == null) return
        val comentario = atual.comentario.takeIf(String::isNotBlank)
        val registrada = atual.resposta
        if (registrada != null && registrada.resposta == resposta && registrada.comentario == comentario) {
            interno.value = atual.copy(saida = destino)
            return
        }
        interno.value = atual.copy(salvando = true, erro = null)
        viewModelScope.launch {
            try {
                val cabecalho = checkNotNull(aplicacao.banco.visitaDao().buscar(visitaId.valor)) { "Esta visita não está mais disponível." }
                val sessao = aplicacao.estadoDaSessao()
                check(sessao.profissionalId == Id(cabecalho.donoId) && cabecalho.encerradaEm == null) { "Esta visita não está aberta para edição por sua conta." }
                aplicacao.repositorioDeVisitas.responder(
                    visitaId = visitaId,
                    unidadeId = Id(cabecalho.unidadeId),
                    itemId = itemId,
                    resposta = resposta,
                    comentario = comentario,
                    anexos = atual.resposta?.anexos.orEmpty(),
                    autoria = sessao.autoria()
                )
                carregar()
                interno.value = interno.value.copy(saida = destino)
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível salvar. Sua observação foi preservada; tente novamente.")
            } finally {
                interno.value = interno.value.copy(salvando = false)
            }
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

    BackHandler { modelo.sair(ModeloDeItem.Saida.VOLTAR) }
    LaunchedEffect(estado.saida) {
        val saida = estado.saida ?: return@LaunchedEffect
        modelo.consumirSaida()
        when (saida) {
            ModeloDeItem.Saida.VOLTAR -> aoVoltar()
            ModeloDeItem.Saida.PROXIMO -> estado.proximoItem?.let(aoIrParaItem)
            ModeloDeItem.Saida.APONTAMENTO -> aoAbrirApontamento(itemId)
        }
    }

    MolduraDoFormulario(larguraMaxima = 720.dp) { amplo ->
        CabecalhoDeTela(
            titulo = estado.bloco.ifBlank { "Item do roteiro" },
            subtitulo = "Item ${estado.posicao} de ${estado.totalDoBloco}",
            aoVoltar = { modelo.sair(ModeloDeItem.Saida.VOLTAR) },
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

        val item = estado.item ?: return@MolduraDoFormulario

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
        ) {
            Column(Modifier.padding(Medidas.margem).animateContentSize().clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel).padding(Medidas.margem)) {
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
                    Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                }
            }
            Regua(forte = true)

            Column(
                Modifier
                    .fillMaxWidth()
                    .selectableGroup()
                    .padding(Medidas.margem),
                verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
            ) {
                BotaoDeResposta(
                    texto = "Conforme",
                    icone = Icons.Outlined.CheckCircleOutline,
                    escolhido = estado.resposta?.resposta == RespostaDeItem.CONFORME,
                    cor = cores.ok,
                    fundo = cores.okFundo,
                    modifier = Modifier.fillMaxWidth(),
                    habilitado = !estado.somenteLeitura && !estado.salvando
                ) { modelo.responder(RespostaDeItem.CONFORME) }

                BotaoDeResposta(
                    texto = "Não conforme",
                    icone = Icons.Outlined.ErrorOutline,
                    escolhido = estado.resposta?.resposta == RespostaDeItem.NAO_CONFORME,
                    cor = cores.critico,
                    fundo = cores.criticoFundo,
                    modifier = Modifier.fillMaxWidth(),
                    habilitado = !estado.somenteLeitura && !estado.salvando
                ) {
                    modelo.responder(RespostaDeItem.NAO_CONFORME, ModeloDeItem.Saida.APONTAMENTO)
                }

                if (item.permiteNaoSeAplica) {
                    BotaoDeResposta(
                        texto = "Não se aplica",
                        icone = Icons.Outlined.RemoveCircleOutline,
                        escolhido = estado.resposta?.resposta == RespostaDeItem.NAO_SE_APLICA,
                        cor = cores.tinta3,
                        fundo = cores.papel3,
                        modifier = Modifier.fillMaxWidth(),
                        habilitado = !estado.somenteLeitura && !estado.salvando
                    ) { modelo.responder(RespostaDeItem.NAO_SE_APLICA) }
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

            Column(Modifier.padding(Medidas.margem).clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel).padding(Medidas.margem)) {
                Text("Observação", style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                Spacer(Modifier.height(Medidas.espacoCurto))
                CampoDeTextoSimples(
                    valor = estado.comentario,
                    aoMudar = modelo::comentar,
                    dica = "Observação sobre o item, opcional",
                    habilitado = !estado.somenteLeitura && !estado.salvando,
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
                estado.erro?.let { AvisoDeFormulario(it) }
                if (estado.salvando) Text("Salvando resposta…", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                if (estado.resposta?.resposta == RespostaDeItem.NAO_CONFORME) {
                    BotaoSecundario("Abrir apontamento com foto", habilitado = !estado.salvando) { modelo.sair(ModeloDeItem.Saida.APONTAMENTO) }
                }
                estado.proximoItem?.let { proximo ->
                    BotaoPrimario("Próximo item", habilitado = !estado.salvando, emAndamento = estado.salvando) { modelo.sair(ModeloDeItem.Saida.PROXIMO) }
                }
            }
            Spacer(Modifier.height(96.dp))
        }
    }
}

@Composable
private fun BotaoDeResposta(
    texto: String,
    icone: ImageVector,
    escolhido: Boolean,
    cor: androidx.compose.ui.graphics.Color,
    fundo: androidx.compose.ui.graphics.Color,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    aoTocar: () -> Unit
) {
    val cores = LocalCores.current
    val corDaBorda by animateColorAsState(if (escolhido) cor else cores.linha, label = "resposta do item")
    val corDoFundo by animateColorAsState(if (escolhido) fundo else cores.papel, label = "fundo da resposta")
    Row(
        modifier
            .heightIn(min = 60.dp)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(corDoFundo)
            .border(1.dp, corDaBorda, RoundedCornerShape(Medidas.raio2))
            .selectable(selected = escolhido, enabled = habilitado, role = Role.RadioButton, onClick = aoTocar)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Icon(icone, contentDescription = null, tint = if (escolhido) cor else cores.tinta3, modifier = Modifier.size(24.dp))
        Text(
            texto,
            style = MaterialTheme.typography.titleSmall,
            color = if (escolhido) cor else cores.tinta2
        )
    }
}
