package br.com.saniflow.telas

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts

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
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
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
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.checklist.CondicoesDoRoteiro
import br.com.saniflow.core.checklist.RespostaTipada
import br.com.saniflow.core.modelo.Anexo
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.dados.local.itensExtras
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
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
import java.io.File
import java.time.Instant

/**
 * Item do roteiro — respondido conforme o tipo, com evidência anexa.
 *
 * Os botões ocupam a largura inteira e têm altura de alvo grande. Esta é a tela
 * em que a pessoa está de luva, no meio do salão, e um toque errado aqui
 * distorce o score da unidade. Número, opção e texto passam pela mesma regra do
 * servidor ([RespostaTipada]) antes de gravar.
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
        /** O que está no campo de número ou de texto, antes de gravar. */
        val valor: String = "",
        val salvando: Boolean = false,
        val erro: String? = null,
        val saida: Saida? = null,
        /** Regras do modelo para este item, em frases. */
        val regras: List<String> = emptyList(),
        /** Evidência que a regra pede para a resposta gravada. */
        val exigencias: CondicoesDoRoteiro.Exigencias = CondicoesDoRoteiro.Exigencias(),
        /** Parte da evidência pedida que ainda não está na visita: `foto e comentário`. */
        val falta: String? = null,
        /** Sub-item: títulos dos itens cuja resposta o abriu. */
        val abertoPor: String? = null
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
        // A visita guarda a versão exata do modelo: o item é lido dela, nunca da versão atual.
        val roteiro = aplicacao.repositorioDeVisitas.roteiro(Id(cabecalho.roteiroId)) ?: return
        val extras = cabecalho.itensExtras().sortedBy { it.ordem }
        val respostas = aplicacao.banco.visitaDao().respostasAgora(visitaId.valor)
        val minha = respostas.firstOrNull { it.itemId == itemId.valor }
        // Sub-item fechado pelas regras não entra na sequência "próximo item".
        val avaliacao = CondicoesDoRoteiro.avaliar(roteiro.itens,
            respostas.associate { Id(it.itemId) to RespostaDeItem.valueOf(it.resposta) })
        val ordenados = roteiro.itens.sortedBy { it.ordem }.filter { avaliacao.visivel(it.id) || it.id == itemId } + extras
        val item = ordenados.firstOrNull { it.id == itemId } ?: return
        val doBloco = if (item in extras) extras else roteiro.itensDoBloco(item.bloco).filter { avaliacao.visivel(it.id) || it.id == itemId }
        val posicao = doBloco.indexOfFirst { it.id == itemId }
        val apontamentos = aplicacao.banco.visitaDao().naoConformidadesAgora(visitaId.valor)

        val sessao = aplicacao.estadoDaSessao()
        val indiceGeral = ordenados.indexOfFirst { it.id == itemId }

        val anexos = minha?.anexos.orEmpty().map { id ->
            checkNotNull(aplicacao.banco.anexoDao().buscarUm(id)) { "Uma evidência deste item está indisponível. Sincronize e tente novamente." }.paraDominio()
        }
        val resposta = minha?.let { it.paraDominio(anexos) }
        interno.value = interno.value.copy(
            item = item,
            resposta = resposta,
            posicao = posicao + 1,
            totalDoBloco = doBloco.size,
            bloco = item.bloco,
            proximoItem = ordenados.getOrNull(indiceGeral + 1)?.id,
            somenteLeitura = sessao.profissionalId != Id(cabecalho.donoId) ||
                cabecalho.encerradaEm != null,
            comentario = minha?.comentario.orEmpty(),
            valor = when (item.tipo) {
                TipoDeItem.NUMERO -> resposta?.valor?.replace('.', ',').orEmpty()
                TipoDeItem.TEXTO -> resposta?.valor.orEmpty()
                else -> ""
            },
            regras = if (item in extras) emptyList() else CondicoesDoRoteiro.descrever(item, roteiro.itens),
            exigencias = avaliacao.exigenciasDe(item.id),
            falta = avaliacao.exigenciasDe(item.id).let { exige ->
                CondicoesDoRoteiro.Exigencias(
                    foto = exige.foto && anexos.isEmpty(),
                    comentario = exige.comentario && minha?.comentario.isNullOrBlank(),
                    acao = exige.acao && apontamentos.none { it.itemId == item.id.valor }
                ).takeIf { it.alguma }?.rotulo()
            },
            abertoPor = avaliacao.abertoPor[item.id]?.mapNotNull { pai -> roteiro.itens.firstOrNull { it.id == pai }?.titulo }
                ?.joinToString(", ")?.takeIf { it.isNotEmpty() }
        )
    }

    fun comentar(texto: String) {
        if (!interno.value.salvando && !interno.value.somenteLeitura)
            interno.value = interno.value.copy(comentario = texto, erro = null)
    }

    fun digitar(texto: String) {
        if (!interno.value.salvando && !interno.value.somenteLeitura)
            interno.value = interno.value.copy(valor = texto, erro = null)
    }

    fun consumirSaida() { interno.value = interno.value.copy(saida = null) }

    fun sair(destino: Saida) {
        val atual = interno.value
        if (atual.salvando) return
        val resposta = atual.resposta
        val item = atual.item
        // Número ou texto digitado e ainda não gravado: grava antes de sair, como a observação.
        val valorPendente = item != null && (item.tipo == TipoDeItem.NUMERO || item.tipo == TipoDeItem.TEXTO) &&
            atual.valor.isNotBlank() &&
            (RespostaTipada.classificar(item, atual.valor) as? RespostaTipada.Resultado.Valida)?.valor != resposta?.valor
        if (!atual.somenteLeitura && valorPendente) {
            confirmarValor(destino)
        } else if (atual.somenteLeitura || atual.comentario.takeIf(String::isNotBlank) == resposta?.comentario) {
            interno.value = atual.copy(saida = destino)
        } else if (resposta != null) {
            gravar(resposta.resposta, resposta.valor, resposta.anexos, destino)
        } else {
            interno.value = atual.copy(erro = "Responda o item para salvar esta observação antes de sair.")
        }
    }

    /** Conforme, não conforme ou N/A, sem valor: itens de conformidade e o N/A de qualquer tipo. */
    fun responder(resposta: RespostaDeItem, destino: Saida? = null) {
        val atual = interno.value
        gravar(resposta, null, atual.resposta?.anexos.orEmpty(), destino)
    }

    /** Sim/não e opção: o toque já é o valor. */
    fun escolher(valor: String, destino: Saida? = null) {
        val item = interno.value.item ?: return
        when (val resultado = RespostaTipada.classificar(item, valor)) {
            is RespostaTipada.Resultado.Valida ->
                gravar(resultado.resposta, resultado.valor, interno.value.resposta?.anexos.orEmpty(), destino)
            is RespostaTipada.Resultado.Invalida -> interno.value = interno.value.copy(erro = resultado.mensagem)
        }
    }

    /** Número e texto: grava o que está no campo. */
    fun confirmarValor(destino: Saida? = null) = escolher(interno.value.valor, destino)

    /** Foto do item de foto obrigatória: carimba e grava como registrado. */
    fun anexarFoto(arquivo: File) {
        val atual = interno.value
        if (atual.salvando || atual.somenteLeitura || atual.item == null) return
        interno.value = atual.copy(salvando = true, erro = null)
        viewModelScope.launch {
            try {
                val sessao = aplicacao.estadoDaSessao()
                val onde = aplicacao.captura.coordenadaAtual()
                val resultado = aplicacao.captura.carimbar(arquivo, Instant.now(), onde, sessao.nomeDaUnidadeAtual)
                interno.value = interno.value.copy(salvando = false)
                val registrada = interno.value.resposta
                val anexos = registrada?.anexos.orEmpty() + resultado.anexo
                val item = interno.value.item ?: return@launch
                if (item.tipo == TipoDeItem.FOTO) {
                    gravar(RespostaDeItem.REGISTRADO, null, anexos, null)
                } else if (registrada != null) {
                    gravar(registrada.resposta, registrada.valor, anexos, null)
                }
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(salvando = false, erro = erro.message ?: "Não foi possível preparar a foto. Tente novamente.")
            }
        }
    }

    fun arquivoDeCaptura(): File = aplicacao.captura.arquivoTemporario()

    private fun gravar(resposta: RespostaDeItem, valor: String?, anexos: List<Anexo>, destino: Saida?) {
        val atual = interno.value
        if (atual.salvando || atual.somenteLeitura || atual.item == null) return
        val comentario = atual.comentario.takeIf(String::isNotBlank)
        val registrada = atual.resposta
        if (registrada != null && registrada.resposta == resposta && registrada.valor == valor &&
            registrada.comentario == comentario && registrada.anexos.map { it.id } == anexos.map { it.id }
        ) {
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
                    anexos = anexos,
                    autoria = sessao.autoria(onde = anexos.lastOrNull()?.onde),
                    valor = valor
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
    val contexto = LocalContext.current

    var caminhoPendente by rememberSaveable(visitaId.valor, itemId.valor) { mutableStateOf<String?>(null) }
    val capturar = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { deuCerto ->
        val arquivo = caminhoPendente?.let(::File)
        if (deuCerto && arquivo != null) modelo.anexarFoto(arquivo)
        caminhoPendente = null
    }
    val pedirCamera = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { concedida ->
        if (concedida) {
            val arquivo = modelo.arquivoDeCaptura()
            caminhoPendente = arquivo.absolutePath
            capturar.launch(FileProvider.getUriForFile(contexto, "${contexto.packageName}.arquivos", arquivo))
        }
    }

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

    MolduraDoFormulario(larguraMaxima = 720.dp) { _ ->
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
                            RespostaDeItem.REGISTRADO -> TomDeSelo.INFO
                        }
                    )
                }
            }
        )

        val item = estado.item ?: return@MolduraDoFormulario
        val habilitado = !estado.somenteLeitura && !estado.salvando
        val resposta = estado.resposta?.resposta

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
                if (item.tipo.informativo) {
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    Text("Registro informativo: fica no relatório, fora da nota.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                }
                if (item.critico || item.peso != 1 || estado.abertoPor != null || estado.regras.isNotEmpty()) {
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    if (item.critico || item.peso != 1) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (item.critico) Selo("Item crítico", TomDeSelo.CRITICO)
                        if (item.peso != 1) Selo("Peso ${item.peso}", TomDeSelo.INFO)
                    }
                    if (item.critico) Text("Não conforme reprova a visita, qualquer que seja o percentual.",
                        style = MaterialTheme.typography.bodySmall, color = cores.critico)
                    estado.abertoPor?.let { Text("Item aberto pela resposta de: $it", style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
                    estado.regras.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
                }
            }
            // Orientação do modelo (G15): como avaliar, escrita por quem montou o modelo.
            item.referencia?.takeIf { it.isNotBlank() }?.let { orientacao ->
                Column(
                    Modifier
                        .padding(start = Medidas.margem, end = Medidas.margem, bottom = Medidas.margem)
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(Medidas.raio3))
                        .background(cores.infoFundo)
                        .padding(Medidas.margem),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text("Como avaliar", style = MaterialTheme.typography.titleSmall, color = cores.info)
                    Text(orientacao, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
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
                when (item.tipo) {
                    TipoDeItem.CONFORMIDADE -> {
                        BotaoDeResposta("Conforme", Icons.Outlined.CheckCircleOutline, resposta == RespostaDeItem.CONFORME,
                            cores.ok, cores.okFundo, Modifier.fillMaxWidth(), habilitado) { modelo.responder(RespostaDeItem.CONFORME) }
                        BotaoDeResposta("Não conforme", Icons.Outlined.ErrorOutline, resposta == RespostaDeItem.NAO_CONFORME,
                            cores.critico, cores.criticoFundo, Modifier.fillMaxWidth(), habilitado) {
                            modelo.responder(RespostaDeItem.NAO_CONFORME, ModeloDeItem.Saida.APONTAMENTO)
                        }
                    }
                    TipoDeItem.SIM_NAO -> listOf(RespostaTipada.SIM to "Sim", RespostaTipada.NAO to "Não").forEach { (valor, rotulo) ->
                        val naoConforme = (valor == RespostaTipada.SIM) == item.naoConformeQuandoSim
                        BotaoDeResposta(rotulo, if (naoConforme) Icons.Outlined.ErrorOutline else Icons.Outlined.CheckCircleOutline,
                            estado.resposta?.valor == valor,
                            if (naoConforme) cores.critico else cores.ok, if (naoConforme) cores.criticoFundo else cores.okFundo,
                            Modifier.fillMaxWidth(), habilitado) { modelo.escolher(valor) }
                    }
                    TipoDeItem.MULTIPLA_ESCOLHA -> item.opcoes.forEach { opcao ->
                        BotaoDeResposta(opcao.rotulo, Icons.Outlined.RadioButtonUnchecked, estado.resposta?.valor == opcao.rotulo,
                            if (opcao.conforme) cores.ok else cores.critico, if (opcao.conforme) cores.okFundo else cores.criticoFundo,
                            Modifier.fillMaxWidth(), habilitado) { modelo.escolher(opcao.rotulo) }
                    }
                    TipoDeItem.NUMERO -> {
                        CampoDeFormulario(
                            rotulo = "Valor medido${item.faixa?.unidade?.takeIf(String::isNotBlank)?.let { " ($it)" }.orEmpty()}",
                            valor = estado.valor,
                            aoMudar = modelo::digitar,
                            dica = "4,5",
                            apoio = item.faixa?.rotulo()?.takeIf(String::isNotEmpty)?.let { "Faixa aceita: $it" },
                            teclado = KeyboardType.Decimal,
                            habilitado = habilitado,
                            aoConcluir = { modelo.confirmarValor() }
                        )
                        // A leitura aparece antes de gravar: quem mede sabe na hora se precisa agir.
                        if (estado.valor.isNotBlank()) {
                            when (val previa = RespostaTipada.classificar(item, estado.valor)) {
                                is RespostaTipada.Resultado.Valida -> AvisoDeFormulario(
                                    if (previa.resposta == RespostaDeItem.CONFORME) "Dentro da faixa: conforme."
                                    else "Fora da faixa: não conforme.",
                                    erro = previa.resposta == RespostaDeItem.NAO_CONFORME
                                )
                                is RespostaTipada.Resultado.Invalida -> AvisoDeFormulario(previa.mensagem)
                            }
                        }
                        BotaoPrimario("Registrar medição", habilitado = habilitado && estado.valor.isNotBlank()) { modelo.confirmarValor() }
                    }
                    TipoDeItem.TEXTO -> {
                        CampoDeFormulario(rotulo = "Registro", valor = estado.valor, aoMudar = modelo::digitar,
                            dica = "O que foi observado", habilitado = habilitado, linhas = 4)
                        BotaoPrimario("Registrar", habilitado = habilitado && estado.valor.isNotBlank()) { modelo.confirmarValor() }
                    }
                    TipoDeItem.FOTO -> Unit
                }

                // Foto: obrigatória no item de foto, evidência opcional nos demais tipos já respondidos.
                if (item.tipo == TipoDeItem.FOTO || estado.exigencias.foto ||
                    (resposta != null && resposta != RespostaDeItem.NAO_SE_APLICA && item.tipo != TipoDeItem.CONFORMIDADE)) {
                    val fotos = estado.resposta?.anexos.orEmpty().size
                    BotaoDeResposta(
                        texto = if (fotos == 0) "Tirar foto" else "Tirar outra foto · $fotos registrada(s)",
                        icone = Icons.Outlined.PhotoCamera,
                        escolhido = fotos > 0,
                        cor = cores.acento,
                        fundo = cores.acentoFundo,
                        modifier = Modifier.fillMaxWidth(),
                        habilitado = habilitado
                    ) { pedirCamera.launch(android.Manifest.permission.CAMERA) }
                }

                if (item.permiteNaoSeAplica) {
                    BotaoDeResposta("Não se aplica", Icons.Outlined.RemoveCircleOutline, resposta == RespostaDeItem.NAO_SE_APLICA,
                        cores.tinta3, cores.papel3, Modifier.fillMaxWidth(), habilitado) { modelo.responder(RespostaDeItem.NAO_SE_APLICA) }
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
                    dica = if (estado.exigencias.comentario) "Comentário obrigatório para esta resposta" else "Observação sobre o item, opcional",
                    habilitado = habilitado,
                    linhas = 4
                )
                if (resposta == RespostaDeItem.NAO_CONFORME && item.exigeFotoQuandoNaoConforme) {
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
                // Evidência pedida pela regra do modelo para a resposta dada.
                if (estado.exigencias.alguma) {
                    Spacer(Modifier.height(Medidas.espaco))
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(Medidas.raio2))
                            .background(cores.atencaoFundo)
                            .padding(12.dp)
                    ) {
                        Text(
                            "A regra do modelo pede ${estado.exigencias.rotulo()} para esta resposta. " +
                                (estado.falta?.let { "Falta $it: a visita não encerra sem isso." } ?: "Tudo registrado."),
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.atencao
                        )
                    }
                }
                if (item.tipo == TipoDeItem.FOTO && estado.resposta?.anexos.isNullOrEmpty()) {
                    Spacer(Modifier.height(Medidas.espaco))
                    Text("Este item só conta como feito com pelo menos uma foto.", style = MaterialTheme.typography.bodySmall, color = cores.atencao)
                }
            }

            Column(
                Modifier.padding(horizontal = Medidas.margem),
                verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
            ) {
                estado.erro?.let { AvisoDeFormulario(it) }
                if (estado.salvando) Text("Salvando resposta…", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                if (resposta == RespostaDeItem.NAO_CONFORME || estado.exigencias.acao) {
                    BotaoSecundario("Abrir apontamento com foto", habilitado = !estado.salvando) { modelo.sair(ModeloDeItem.Saida.APONTAMENTO) }
                }
                estado.proximoItem?.let {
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
