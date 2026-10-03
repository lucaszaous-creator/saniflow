package br.com.saniflow.telas

import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.room.withTransaction
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.etiqueta.TextosDaEtiqueta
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
import br.com.saniflow.design.Nota
import br.com.saniflow.design.Regua
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.dados.local.ImpressoraEntidade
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
        val manipuladoEm: LocalDateTime = LocalDateTime.now(java.time.ZoneId.of("America/Sao_Paulo")),
        val quantidade: Int = 12,
        val quantidadeDoLote: String = "12",
        val unidadeDoLote: String = "un.",
        val validade: ValidadeCalculada? = null,
        val impressora: String? = null,
        val rodapeDaImpressora: String? = null,
        val erro: String? = null,
        val trabalhoCriado: Id? = null,
        val imprimindo: Boolean = false,
        val enviado: Boolean = false,
        /**
         * A etiqueta do rascunho, quando a prévia está aberta.
         *
         * Fica no estado da tela, e não numa rota: a prévia precisa do rascunho
         * inteiro — produto, conservação, prazo, quantidade e responsável — e
         * remontá-lo a partir de argumentos de rota criaria uma segunda fonte da
         * verdade para o mesmo rascunho.
         */
        val previa: EtiquetaDeManipulado? = null
    ) {
        val quantidadeDoLoteNumerica: Double? get() = quantidadeDoLote.trim().replace(',', '.').toDoubleOrNull()
            ?.takeIf { it.isFinite() && it > 0 && it <= 1_000_000_000 }
        val podeImprimir: Boolean get() = !imprimindo && !enviado && produtoEscolhido != null && validade != null && quantidade > 0 && quantidadeDoLoteNumerica != null
    }

    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()
    private var calculo: Job? = null
    private var fusoDaUnidade = java.time.ZoneId.of("America/Sao_Paulo")

    init {
        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch
            fusoDaUnidade = aplicacao.fusoDoLote(unidade.valor)
            interno.value = interno.value.copy(manipuladoEm = LocalDateTime.now(fusoDaUnidade))
            val impressora = aplicacao.repositorioDeImpressao.impressoraPadrao()

            aplicacao.repositorioDeCadastro.produtos(unidade).collect { produtos ->
                interno.value = interno.value.copy(
                    produtos = produtos,
                    impressora = impressora?.nome,
                    rodapeDaImpressora = impressora?.let(::rodapeDe)
                )
                if (interno.value.produtoEscolhido == null && produtos.isNotEmpty()) {
                    escolher(produtos.first())
                }
            }
        }
    }

    fun escolher(produto: Produto) {
        if (interno.value.imprimindo || interno.value.enviado) return
        val conservacao = produto.conservacoesDisponiveis.firstOrNull()
            ?: Conservacao.CONGELADO
        interno.value = interno.value.copy(produtoEscolhido = produto, conservacao = conservacao)
        recalcular()
    }

    fun mudarConservacao(conservacao: Conservacao) {
        if (interno.value.imprimindo || interno.value.enviado) return
        interno.value = interno.value.copy(conservacao = conservacao)
        recalcular()
    }

    fun mudarQuantidade(quantidade: Int) {
        if (interno.value.imprimindo || interno.value.enviado) return
        interno.value = interno.value.copy(quantidade = quantidade.coerceIn(1, 999))
    }

    fun mudarQuantidadeDoLote(valor: String) { if (interno.value.imprimindo || interno.value.enviado) return; interno.value = interno.value.copy(quantidadeDoLote = valor, previa = null) }
    fun mudarUnidadeDoLote(valor: String) { if (interno.value.imprimindo || interno.value.enviado) return; interno.value = interno.value.copy(unidadeDoLote = valor, previa = null) }

    fun agoraComoManipulacao() {
        if (interno.value.imprimindo || interno.value.enviado) return
        interno.value = interno.value.copy(manipuladoEm = LocalDateTime.now(fusoDaUnidade))
        recalcular()
    }

    private fun recalcular() {
        val atual = interno.value
        val produto = atual.produtoEscolhido ?: return
        calculo?.cancel()
        interno.value = interno.value.copy(validade = null, previa = null)
        calculo = viewModelScope.launch {
            try {
            val validade = aplicacao.repositorioDeLotes.previsaoDeValidade(
                produtoId = produto.id,
                conservacao = atual.conservacao,
                manipuladoEm = atual.manipuladoEm
            )
            interno.value = interno.value.copy(validade = validade, erro = null)
            } catch (cancelado: CancellationException) { throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível calcular a validade.")
            }
        }
    }

    /** `50 mm · Elgin L42 Pro · ZPL · 203 dpi` */
    private fun rodapeDe(impressora: ImpressoraEntidade): String {
        val dpi = Math.round(impressora.pontosPorMilimetro * 25.4)
        return "${impressora.larguraMaximaEmMm} mm · ${impressora.fabricante} " +
            "${impressora.modelo} · ${impressora.dialeto.uppercase()} · $dpi dpi"
    }

    /**
     * Abre a prévia com a etiqueta do rascunho — sem criar lote.
     *
     * O código e o QR ficam vazios de propósito: os dois nascem em `etiquetar`, e
     * reservar a sequência só para exibi-la obrigaria a devolvê-la quando a
     * pessoa desistisse. `ConferenciaDeEtiqueta.faltasAntesDoLote` sabe disso e
     * não cobra o que ainda não existe.
     */
    fun conferirAntesDeImprimir() {
        val atual = interno.value
        if (!atual.podeImprimir) return
        val produto = atual.produtoEscolhido ?: return
        val validade = atual.validade ?: return

        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch

            interno.value = interno.value.copy(
                previa = EtiquetaDeManipulado(
                    // Sem lote ainda: o registro nasce no botão da prévia.
                    loteId = Id(""),
                    nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                    nomeDoProduto = produto.nome,
                    manipuladoEm = atual.manipuladoEm,
                    venceEm = validade.venceEm,
                    conservacao = atual.conservacao,
                    codigoDoLote = "",
                    responsavel = sessao.autoria().rotuloEtiqueta(),
                    // A norma estadual vem da unidade, e não do padrão do modelo.
                    normas = aplicacao.repositorioDeLotes.normasDaUnidade(unidade),
                    quantidade = "${atual.quantidadeDoLote} ${atual.unidadeDoLote}",
                    urlDoQr = ""
                )
            )
        }
    }

    fun fecharPrevia() {
        if (interno.value.imprimindo) return
        interno.value = interno.value.copy(previa = null)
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
        if (!atual.podeImprimir) return
        val produto = atual.produtoEscolhido ?: return

        interno.value = atual.copy(imprimindo = true, erro = null)
        viewModelScope.launch {
            try {
                val sessao = aplicacao.estadoDaSessao()
                val unidade = requireNotNull(sessao.unidadeAtual) { "Selecione uma unidade." }
                // Capture os repositórios antes da primeira suspensão de banco.
                val banco = aplicacao.banco
                val lotes = aplicacao.repositorioDeLotes
                val impressao = aplicacao.repositorioDeImpressao
                val impressora = requireNotNull(impressao.impressoraPadrao()) {
                    "Nenhuma impressora pareada. Configure em Impressoras."
                }
                if (!sessao.emDemonstracao) aplicacao.prepararFaixa(unidade.valor, atual.manipuladoEm.toLocalDate())
                val trabalho = banco.withTransaction {
                    val ativa = aplicacao.estadoDaSessao()
                    check(ativa.profissionalId == sessao.profissionalId && ativa.unidadeAtual == unidade &&
                        ativa.emDemonstracao == sessao.emDemonstracao) { "A sessão mudou. Reabra a tela de etiquetas." }
                    val (lote, etiqueta) = lotes.etiquetar(
                        unidadeId = unidade, produtoId = produto.id, nomeDoProduto = produto.nome,
                        conservacao = atual.conservacao, manipuladoEm = atual.manipuladoEm,
                        quantidade = requireNotNull(atual.quantidadeDoLoteNumerica),
                        unidadeDeMedida = atual.unidadeDoLote, localId = null, nomeDoLocal = null,
                        autoria = sessao.autoria(), nomeDaUnidade = sessao.nomeDaUnidadeAtual
                    )
                    impressao.enfileirar(
                        unidadeId = unidade, nome = "Etiquetagem · ${produto.nome}", impressora = impressora,
                        pedidos = listOf(RepositorioDeImpressao.Pedido(lote.id, etiqueta, atual.quantidade))
                    ).getOrThrow()
                }
                interno.value = interno.value.copy(trabalhoCriado = trabalho, enviado = true, erro = null, previa = null)
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível registrar a impressão. Tente novamente.", previa = null)
            } finally {
                interno.value = interno.value.copy(imprimindo = false)
            }
        }
    }

    fun limparNavegacao() {
        interno.value = interno.value.copy(trabalhoCriado = null)
    }

    fun iniciarOutroLote() {
        if (interno.value.imprimindo || !interno.value.enviado) return
        interno.value = interno.value.copy(enviado = false, erro = null, manipuladoEm = LocalDateTime.now(fusoDaUnidade))
        recalcular()
    }

    suspend fun nomeDaUnidade(): String = aplicacao.sessao.estado.first().nomeDaUnidadeAtual
}

@Composable
fun TelaNovaEtiqueta(
    aoAbrirFila: (Id) -> Unit,
    aoConfigurarImpressora: () -> Unit,
    /**
     * Avisa a navegação quando a prévia abre.
     *
     * A prévia é um passo empilhado — no mockup, como toda tela empilhada, ela
     * não tem barra de abas. Como aqui ela é estado desta tela e não rota
     * própria (o rascunho inteiro mora neste modelo), quem desenha a barra
     * precisa ser avisado.
     */
    aoMudarPrevia: (Boolean) -> Unit = {}
) {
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

    // `onDispose` junto: sair da tela com a prévia aberta precisa devolver a
    // barra de abas, senão ela some para o resto da sessão.
    DisposableEffect(estado.previa != null) {
        aoMudarPrevia(estado.previa != null)
        onDispose { aoMudarPrevia(false) }
    }

    // A prévia é a mesma tela em outro estado, e não outra rota: ela precisa do
    // rascunho inteiro, que mora aqui. Voltar do aparelho fecha a prévia antes de
    // sair da tela — é o que a pessoa espera de «Voltar e editar».
    estado.previa?.let { previa ->
        BackHandler { modelo.fecharPrevia() }
        TelaPreviaDaEtiqueta(
            etiqueta = previa,
            quantidade = estado.quantidade,
            rodapeDaImpressora = estado.rodapeDaImpressora,
            imprimindo = estado.imprimindo,
            aoImprimir = { modelo.etiquetarEImprimir() },
            aoVoltar = { modelo.fecharPrevia() }
        )
        return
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
                SeletorDeOpcoes(
                    opcoes = Conservacao.principais,
                    escolhida = estado.conservacao,
                    rotulo = { it.rotulo },
                    modifier = Modifier.padding(horizontal = Medidas.margem),
                    habilitada = { conservacao ->
                        estado.produtoEscolhido
                            ?.conservacoesDisponiveis
                            ?.contains(conservacao) != false
                    },
                    aoEscolher = modelo::mudarConservacao
                )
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
                                append(validade.regraAplicada?.rotulo() ?: "Origem indisponível")
                                validade.regraAplicada?.normaReferencia?.let {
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
                    br.com.saniflow.design.CampoDeFormulario(
                        rotulo = "Quantidade total do lote", valor = estado.quantidadeDoLote,
                        aoMudar = modelo::mudarQuantidadeDoLote,
                        teclado = androidx.compose.ui.text.input.KeyboardType.Decimal,
                        erro = if (estado.quantidadeDoLoteNumerica == null) "Informe uma quantidade maior que zero." else null
                    )
                    SeletorDeOpcoes(opcoes = listOf("un.", "porções", "g", "kg", "ml", "L"),
                        escolhida = estado.unidadeDoLote, rotulo = { it }, aoEscolher = modelo::mudarUnidadeDoLote)
                    CampoDeLeitura(rotulo = "Número de etiquetas", valor = estado.quantidade.toString(), mono = true)
                    // Atalhos de quantidade: a cozinha porciona em cuba de 6, 12
                    // ou 40, e digitar o número a cada lote é o que faz alguém
                    // imprimir 4 quando queria 40.
                    SeletorDeOpcoes(
                        opcoes = listOf(1, 6, 12, 24, 40),
                        escolhida = estado.quantidade,
                        rotulo = { it.toString() },
                        aoEscolher = modelo::mudarQuantidade
                    )
                }
            }

            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(
                    Modifier.padding(horizontal = Medidas.margem),
                    verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    Nota(
                        texto = estado.impressora?.let { "$it pareada" }
                            ?: "Nenhuma impressora pareada",
                        tom = if (estado.impressora != null) TomDeSelo.OK else TomDeSelo.ATENCAO
                    )
                    estado.erro?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico)
                    }
                    // A prévia entra ANTES de `etiquetarEImprimir`: é o botão dela
                    // que cria o lote. Assim a pessoa confere o prazo e o
                    // responsável antes de gastar quarenta etiquetas, e o lote
                    // continua nascendo antes de a impressora receber byte.
                    BotaoPrimario(
                        texto = if (estado.enviado) "Criar outro lote" else TextosDaEtiqueta.botaoImprimir(estado.quantidade),
                        habilitado = estado.enviado || estado.podeImprimir,
                        aoTocar = {
                            if (estado.enviado) modelo.iniciarOutroLote() else modelo.conferirAntesDeImprimir()
                        }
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

