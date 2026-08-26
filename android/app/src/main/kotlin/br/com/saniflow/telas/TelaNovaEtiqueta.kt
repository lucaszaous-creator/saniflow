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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.item
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.formatoBr
import br.com.saniflow.core.modelo.formatoCurtoBr
import br.com.saniflow.core.validade.ValidadeCalculada
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeLeitura
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.impressao.RepositorioDeImpressao
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.time.LocalDateTime

/**
 * Nova etiqueta.
 *
 * A tela mais usada do produto. Escolher o produto, confirmar a conservação e
 * imprimir — três toques, com a validade recalculada a cada mudança e visível
 * antes de qualquer confirmação. A cozinha precisa ver o prazo antes de gastar
 * quarenta etiquetas com ele.
 */
class ModeloDeNovaEtiqueta(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val produtos: List<Produto> = emptyList(),
        val produtoEscolhido: Produto? = null,
        val conservacao: Conservacao = Conservacao.CONGELADO,
        val manipuladoEm: LocalDateTime = LocalDateTime.now(),
        val quantidade: Int = 12,
        val validade: ValidadeCalculada? = null,
        val impressora: String? = null,
        val erro: String? = null,
        val trabalhoCriado: Id? = null
    ) {
        val podeImprimir: Boolean get() = produtoEscolhido != null && validade != null && quantidade > 0
    }

    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()

    init {
        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch
            val impressora = aplicacao.repositorioDeImpressao.impressoraPadrao()

            aplicacao.repositorioDeCadastro.produtos(unidade).collect { produtos ->
                interno.value = interno.value.copy(
                    produtos = produtos,
                    impressora = impressora?.nome
                )
                if (interno.value.produtoEscolhido == null && produtos.isNotEmpty()) {
                    escolher(produtos.first())
                }
            }
        }
    }

    fun escolher(produto: Produto) {
        val conservacao = produto.conservacoesDisponiveis.firstOrNull()
            ?: Conservacao.CONGELADO
        interno.value = interno.value.copy(produtoEscolhido = produto, conservacao = conservacao)
        recalcular()
    }

    fun mudarConservacao(conservacao: Conservacao) {
        interno.value = interno.value.copy(conservacao = conservacao)
        recalcular()
    }

    fun mudarQuantidade(quantidade: Int) {
        interno.value = interno.value.copy(quantidade = quantidade.coerceIn(1, 999))
    }

    fun agoraComoManipulacao() {
        interno.value = interno.value.copy(manipuladoEm = LocalDateTime.now())
        recalcular()
    }

    private fun recalcular() {
        val atual = interno.value
        val produto = atual.produtoEscolhido ?: return
        viewModelScope.launch {
            val validade = aplicacao.repositorioDeLotes.previsaoDeValidade(
                produtoId = produto.id,
                conservacao = atual.conservacao,
                manipuladoEm = atual.manipuladoEm
            )
            interno.value = interno.value.copy(validade = validade)
        }
    }

    /**
     * Cria o lote e enfileira a impressão.
     *
     * O lote nasce antes de a impressora receber qualquer byte. Se a impressão
     * falhar, o produto continua registrado e rastreável, e a etiqueta pode ser
     * reimpressa — o inverso, imprimir sem registrar, produz etiqueta que não
     * existe no sistema.
     */
    fun etiquetarEImprimir() {
        val atual = interno.value
        val produto = atual.produtoEscolhido ?: return

        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch
            val impressora = aplicacao.repositorioDeImpressao.impressoraPadrao()
            if (impressora == null) {
                interno.value = atual.copy(erro = "Nenhuma impressora pareada. Configure em Impressoras.")
                return@launch
            }

            val (lote, etiqueta) = aplicacao.repositorioDeLotes.etiquetar(
                unidadeId = unidade,
                produtoId = produto.id,
                nomeDoProduto = produto.nome,
                conservacao = atual.conservacao,
                manipuladoEm = atual.manipuladoEm,
                quantidade = atual.quantidade.toDouble(),
                unidadeDeMedida = "un.",
                localId = null,
                nomeDoLocal = null,
                autoria = sessao.autoria(),
                nomeDaUnidade = sessao.nomeDaUnidadeAtual
            )

            val resultado = aplicacao.repositorioDeImpressao.enfileirar(
                unidadeId = unidade,
                nome = "Etiquetagem · ${produto.nome}",
                impressora = impressora,
                pedidos = listOf(
                    RepositorioDeImpressao.Pedido(lote.id, etiqueta, atual.quantidade)
                )
            )

            interno.value = resultado.fold(
                onSuccess = { atual.copy(trabalhoCriado = it, erro = null) },
                onFailure = { atual.copy(erro = it.message) }
            )
        }
    }

    fun limparNavegacao() {
        interno.value = interno.value.copy(trabalhoCriado = null)
    }

    suspend fun nomeDaUnidade(): String = aplicacao.sessao.estado.first().nomeDaUnidadeAtual
}

@Composable
fun TelaNovaEtiqueta(aoAbrirFila: (Id) -> Unit, aoConfigurarImpressora: () -> Unit) {
    val modelo: ModeloDeNovaEtiqueta = lembrarModelo { ModeloDeNovaEtiqueta(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    // Navegação é efeito, não composição: fazer isso no corpo do composable
    // dispararia a troca de tela a cada recomposição.
    LaunchedEffect(estado.trabalhoCriado) {
        estado.trabalhoCriado?.let { trabalho ->
            modelo.limparNavegacao()
            aoAbrirFila(trabalho)
        }
    }

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Nova etiqueta",
            subtitulo = "Validade calculada pela regra do produto"
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                RotuloMono("Produto", Modifier.padding(Medidas.margem, Medidas.espaco))
            }

            items(estado.produtos, key = { it.id.valor }) { produto ->
                val escolhido = produto.id == estado.produtoEscolhido?.id
                LinhaDeLista(
                    titulo = produto.nome,
                    detalhe = produto.categoria,
                    marcador = if (escolhido) cores.acento else null,
                    selo = if (escolhido) {
                        { Selo("escolhido", TomDeSelo.OK) }
                    } else null,
                    aoTocar = { modelo.escolher(produto) }
                )
                Regua()
            }

            item {
                Spacer(Modifier.height(Medidas.espaco))
                RotuloMono("Conservação", Modifier.padding(horizontal = Medidas.margem))
                Spacer(Modifier.height(Medidas.espacoCurto))
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Medidas.margem),
                    horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    Conservacao.principais.forEach { conservacao ->
                        val disponivel = estado.produtoEscolhido
                            ?.conservacoesDisponiveis
                            ?.contains(conservacao) != false
                        BotaoDeConservacao(
                            texto = conservacao.rotulo,
                            escolhido = estado.conservacao == conservacao,
                            habilitado = disponivel,
                            modifier = Modifier.weight(1f)
                        ) { modelo.mudarConservacao(conservacao) }
                    }
                }
            }

            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(Modifier.padding(horizontal = Medidas.margem)) {
                    CampoDeLeitura(
                        rotulo = "Manipulação",
                        valor = estado.manipuladoEm.formatoCurtoBr(),
                        mono = true
                    )
                    Regua()
                    val validade = estado.validade
                    CampoDeLeitura(
                        rotulo = "Validade",
                        valor = validade?.venceEm?.toLocalDate()?.formatoBr() ?: "—",
                        mono = true,
                        corDoValor = cores.acento
                    )
                    if (validade != null) {
                        Text(
                            buildString {
                                append("Regra aplicada: ")
                                append(validade.regraAplicada.rotulo())
                                validade.regraAplicada.normaReferencia?.let {
                                    append(" · ")
                                    append(it)
                                }
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = cores.tinta3
                        )
                        if (validade.regraSugerida) {
                            Spacer(Modifier.height(Medidas.espacoCurto))
                            AvisoDeRegraSugerida()
                        }
                    }
                    Regua()
                    CampoDeLeitura(rotulo = "Quantidade", valor = "${estado.quantidade} un.", mono = true)
                    Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                        listOf(1, 6, 12, 24, 40).forEach { quantidade ->
                            BotaoDeConservacao(
                                texto = quantidade.toString(),
                                escolhido = estado.quantidade == quantidade,
                                habilitado = true,
                                modifier = Modifier.weight(1f)
                            ) { modelo.mudarQuantidade(quantidade) }
                        }
                    }
                }
            }

            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(
                    Modifier.padding(horizontal = Medidas.margem),
                    verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    Text(
                        estado.impressora?.let { "$it conectada" } ?: "Nenhuma impressora pareada",
                        style = MaterialTheme.typography.bodySmall,
                        color = if (estado.impressora != null) cores.acento else cores.atencao
                    )
                    estado.erro?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico)
                    }
                    BotaoPrimario(
                        texto = "Imprimir ${estado.quantidade} etiquetas",
                        habilitado = estado.podeImprimir,
                        aoTocar = { modelo.etiquetarEImprimir() }
                    )
                    BotaoSecundario("Impressoras", aoTocar = aoConfigurarImpressora)
                }
                Spacer(Modifier.height(96.dp))
            }
        }
    }
}

/**
 * Aviso de regra não confirmada.
 *
 * Quando o produto não tem regra cadastrada, o sistema usa a sugestão de
 * implantação. Isso precisa estar visível na hora de imprimir: uma etiqueta com
 * prazo que ninguém habilitado revisou não é registro de conformidade, é chute
 * com aparência de registro.
 */
@Composable
private fun AvisoDeRegraSugerida() {
    val cores = LocalCores.current
    Box(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.atencaoFundo)
            .padding(12.dp)
    ) {
        Text(
            "Prazo sugerido pelo sistema. Este produto ainda não tem regra confirmada pelo " +
                "responsável técnico — revise antes de usar em produção.",
            style = MaterialTheme.typography.bodySmall,
            color = cores.atencao
        )
    }
}

@Composable
private fun BotaoDeConservacao(
    texto: String,
    escolhido: Boolean,
    habilitado: Boolean,
    modifier: Modifier = Modifier,
    aoTocar: () -> Unit
) {
    val cores = LocalCores.current
    Box(
        modifier
            .height(Medidas.alvoDeToque)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(if (escolhido) cores.acentoFundo else cores.papel)
            .border(
                1.dp,
                if (escolhido) cores.acento else cores.linha,
                RoundedCornerShape(Medidas.raio2)
            )
            .clickable(enabled = habilitado, onClick = aoTocar),
        contentAlignment = Alignment.Center
    ) {
        Text(
            texto,
            style = MaterialTheme.typography.labelLarge.copy(fontFamily = Monoespacada),
            textAlign = TextAlign.Center,
            color = when {
                !habilitado -> cores.tinta4
                escolhido -> cores.acento
                else -> cores.tinta
            }
        )
    }
}
