package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.formatoCompletoBr
import br.com.saniflow.core.validade.ValidadeCalculada
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.ResumoDeArea
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.design.Nota
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.CampoDeLeitura
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.SeletorDeOpcoes
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import java.time.ZoneId

/** Registro de produção gravado com autoria e fila offline, sem criar impressão. */
class ModeloDeNovoLote(private val app: SaniflowApp) : ViewModel() {
    data class Estado(
        val produtos: List<Produto> = emptyList(),
        val produto: Produto? = null,
        val conservacao: Conservacao = Conservacao.RESFRIADO,
        val manipuladoEm: LocalDateTime = LocalDateTime.now(ZoneId.of("America/Sao_Paulo")),
        val quantidade: String = "1",
        val unidade: String = "un.",
        val validade: ValidadeCalculada? = null,
        val salvando: Boolean = false,
        val loteSalvo: Id? = null,
        val erro: String? = null
    ) {
        val quantidadeNumerica get() = quantidade.trim().replace(',', '.').toDoubleOrNull()
            ?.takeIf { it.isFinite() && it > 0 && it <= 1_000_000_000 }
        val podeSalvar get() = !salvando && loteSalvo == null && produto != null && validade != null && quantidadeNumerica != null
    }

    private val interno = MutableStateFlow(Estado())
    val estado = interno.asStateFlow()
    private var calculo: Job? = null
    private var fuso = ZoneId.of("America/Sao_Paulo")

    init {
        viewModelScope.launch {
            app.sessao.estado.map { Triple(it.profissionalId, it.emDemonstracao, it.unidadeAtual) }
                .distinctUntilChanged().collectLatest { (_, _, unidadeAtual) ->
                val unidade = unidadeAtual ?: return@collectLatest
                calculo?.cancel()
                fuso = app.fusoDoLote(unidade.valor)
                interno.value = Estado(manipuladoEm = LocalDateTime.now(fuso))
                app.repositorioDeCadastro.produtos(unidade).collect { produtos ->
                    interno.value = interno.value.copy(produtos = produtos)
                    if (interno.value.produto == null) produtos.firstOrNull()?.let(::escolher)
                }
            }
        }
    }

    fun escolher(produto: Produto) {
        if (interno.value.salvando) return
        interno.value = interno.value.copy(produto = produto,
            conservacao = produto.conservacoesDisponiveis.firstOrNull() ?: Conservacao.RESFRIADO,
            loteSalvo = null)
        recalcular()
    }
    fun conservacao(valor: Conservacao) {
        if (interno.value.salvando) return
        interno.value = interno.value.copy(conservacao = valor, loteSalvo = null)
        recalcular()
    }
    fun quantidade(valor: String) { if (!interno.value.salvando) interno.value = interno.value.copy(quantidade = valor, loteSalvo = null) }
    fun unidade(valor: String) { if (!interno.value.salvando) interno.value = interno.value.copy(unidade = valor, loteSalvo = null) }
    fun atualizarHorario() {
        if (interno.value.salvando) return
        interno.value = interno.value.copy(manipuladoEm = LocalDateTime.now(fuso), loteSalvo = null)
        recalcular()
    }
    fun outroLote() { interno.value = interno.value.copy(loteSalvo = null, erro = null); atualizarHorario() }

    private fun recalcular() {
        calculo?.cancel()
        val atual = interno.value
        val produto = atual.produto ?: return
        interno.value = atual.copy(validade = null, erro = null)
        calculo = viewModelScope.launch {
            try {
                val validade = app.repositorioDeLotes.previsaoDeValidade(produto.id, atual.conservacao, atual.manipuladoEm)
                interno.value = interno.value.copy(validade = validade)
            } catch (cancelada: CancellationException) { throw cancelada
            } catch (erro: Exception) { interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível calcular a validade.") }
        }
    }

    fun salvar() {
        val atual = interno.value
        if (!atual.podeSalvar) return
        val produto = atual.produto ?: return
        interno.value = atual.copy(salvando = true, erro = null)
        viewModelScope.launch {
            try {
                val sessao = app.estadoDaSessao()
                val unidade = requireNotNull(sessao.unidadeAtual) { "Selecione uma unidade." }
                val (lote, _) = app.repositorioDeLotes.etiquetar(
                    unidadeId = unidade, produtoId = produto.id, nomeDoProduto = produto.nome,
                    conservacao = atual.conservacao, manipuladoEm = atual.manipuladoEm,
                    quantidade = requireNotNull(atual.quantidadeNumerica), unidadeDeMedida = atual.unidade,
                    localId = null, nomeDoLocal = null, autoria = sessao.autoria(), nomeDaUnidade = sessao.nomeDaUnidadeAtual
                )
                interno.value = interno.value.copy(loteSalvo = lote.id)
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(app)
            } catch (cancelada: CancellationException) { throw cancelada
            } catch (erro: Exception) { interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível registrar o lote.")
            } finally { interno.value = interno.value.copy(salvando = false) }
        }
    }
}

@Composable
fun TelaNovoLote(aoAbrirLote: (Id) -> Unit, aoAbrirProdutos: () -> Unit) {
    val modelo: ModeloDeNovoLote = lembrarModelo { ModeloDeNovoLote(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(titulo = "Registrar produção", subtitulo = "Do produto ao lote, em poucos passos")
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item {
                ResumoDeArea("Um lote com histórico completo", "Selecione o produto, confirme a conservação e informe a quantidade. O registro funciona mesmo sem conexão.")
                Column(Modifier.padding(Medidas.margem), verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                    BotaoSecundario("Gerenciar produtos", habilitado = !estado.salvando, aoTocar = aoAbrirProdutos)
                    RotuloMono("01 · Selecione o produto")
                }
            }
            if (estado.produtos.isEmpty()) item {
                EstadoVazio(titulo = "Cadastre o primeiro produto", detalhe = "Abra Produtos para cadastrar o catálogo desta unidade.")
            }
            items(estado.produtos, key = { it.id.valor }) { produto ->
                LinhaDeLista(titulo = produto.nome,
                    detalhe = if (estado.produto?.id == produto.id) "Selecionado" else "Selecionar produto",
                    aoTocar = { modelo.escolher(produto) })
            }
            estado.produto?.let { produto -> item {
                Column(Modifier.padding(Medidas.margem), verticalArrangement = Arrangement.spacedBy(Medidas.espaco)) {
                    SecaoDeFormulario("02 · Conservação e prazo", detalhe = "A validade usa a regra cadastrada para ${produto.nome}.") {
                    SeletorDeOpcoes(opcoes = produto.conservacoesDisponiveis, escolhida = estado.conservacao,
                        rotulo = { it.descricaoEtiqueta }, aoEscolher = modelo::conservacao)
                    CampoDeLeitura("Manipulação", estado.manipuladoEm.formatoCompletoBr(), mono = true)
                    BotaoSecundario("Usar horário atual", habilitado = !estado.salvando, aoTocar = modelo::atualizarHorario)
                    estado.validade?.let { validade ->
                        CampoDeLeitura("Validade", validade.venceEm.formatoCompletoBr(), mono = true)
                        if (validade.regraSugerida) Text("Prazo sugerido. Revise a regra do produto com o responsável técnico antes de usar em produção.",
                            style = MaterialTheme.typography.bodySmall, color = cores.atencao)
                    }
                    }
                    SecaoDeFormulario("03 · Quantidade produzida", detalhe = "Informe o total deste lote e a unidade de medida.") {
                    CampoDeFormulario(rotulo = "Quantidade do lote", valor = estado.quantidade,
                        aoMudar = modelo::quantidade, teclado = KeyboardType.Decimal, habilitado = !estado.salvando,
                        erro = if (estado.quantidadeNumerica == null) "Informe uma quantidade maior que zero." else null)
                    SeletorDeOpcoes(opcoes = listOf("un.", "porções", "g", "kg", "ml", "L"),
                        escolhida = estado.unidade, rotulo = { it }, aoEscolher = modelo::unidade)
                    }
                    estado.erro?.let { Text(it, color = cores.critico, style = MaterialTheme.typography.bodySmall) }
                    if (estado.loteSalvo != null) {
                        Nota("Lote registrado com sucesso.", tom = TomDeSelo.OK)
                        BotaoPrimario("Consultar lote") { estado.loteSalvo?.let(aoAbrirLote) }
                        BotaoSecundario("Registrar outro lote", aoTocar = modelo::outroLote)
                    } else BotaoPrimario(if (estado.salvando) "Salvando…" else "Registrar lote",
                        habilitado = estado.podeSalvar, aoTocar = modelo::salvar)
                }
            } }
        }
    }
}
