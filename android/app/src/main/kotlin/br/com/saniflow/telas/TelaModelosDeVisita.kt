package br.com.saniflow.telas

import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.border
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.checklist.ModelosDeVisita
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.SituacaoDoRoteiro
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.dados.repositorio.RepositorioDeModelos
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/**
 * Modelos de visita da organização.
 *
 * Uma linha por modelo, na versão mais recente. Quem cria e edita é a RT ou a
 * nutricionista, a mesma regra das fichas técnicas; a equipe da cozinha só usa
 * modelos publicados, na hora de iniciar a visita.
 */
class ModeloDeModelosDeVisita(private val app: SaniflowApp) : ViewModel() {
    val todos: StateFlow<List<Roteiro>> = app.repositorioDeModelos.todos()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    data class Estado(val trabalhando: Boolean = false, val mensagem: String? = null, val erro: Boolean = false)
    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()

    /** Publicar, arquivar ou desarquivar. A tela só oferece o que o servidor aceita. */
    fun mudar(id: Id, para: SituacaoDoRoteiro) {
        if (interno.value.trabalhando) return
        interno.value = Estado(trabalhando = true)
        viewModelScope.launch {
            try {
                val sessao = app.estadoDaSessao()
                when (val resultado = app.repositorioDeModelos.mudarSituacao(id, para, sessao.autoria(), sessao.perfil, sessao.unidadeAtual)) {
                    is RepositorioDeModelos.Resultado.Salvo -> {
                        interno.value = Estado(mensagem = "Modelo ${para.rotulo.lowercase()}. A alteração sobe na próxima sincronização.")
                        TrabalhoDeSincronizacao.agora(app)
                    }
                    RepositorioDeModelos.Resultado.SemPermissao ->
                        interno.value = Estado(mensagem = "Seu perfil não pode alterar modelos de visita.", erro = true)
                    is RepositorioDeModelos.Resultado.Invalido ->
                        interno.value = Estado(mensagem = resultado.mensagens.joinToString(" "), erro = true)
                }
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = Estado(mensagem = erro.message ?: "Não foi possível alterar o modelo. Tente novamente.", erro = true)
            }
        }
    }

    fun limparMensagem() { interno.value = interno.value.copy(mensagem = null) }
}

@Composable
fun TelaModelosDeVisita(
    aoAbrirModelo: (Id) -> Unit,
    aoNovoModelo: () -> Unit,
    aoVoltar: () -> Unit
) {
    val modelo: ModeloDeModelosDeVisita = lembrarModelo { ModeloDeModelosDeVisita(it) }
    val todos by modelo.todos.collectAsStateWithLifecycle()
    val app = LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val cores = LocalCores.current
    val atuais = remember(todos) { ModelosDeVisita.atuais(todos) }
    val podeGerir = sessao?.perfil?.veCusto == true

    AreaResponsiva {
        CabecalhoDeTela(titulo = "Modelos de visita", subtitulo = "Roteiros da organização, com versões", aoVoltar = aoVoltar)
        LazyColumn(Modifier.fillMaxSize()) {
            item {
                IndicadoresDaArea(listOf(
                    atuais.count { it.situacao == SituacaoDoRoteiro.PUBLICADO }.toString() to "Publicados",
                    atuais.count { it.situacao == SituacaoDoRoteiro.RASCUNHO }.toString() to "Rascunhos",
                    atuais.count { it.situacao == SituacaoDoRoteiro.ARQUIVADO }.toString() to "Arquivados"
                ))
                if (podeGerir) {
                    Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp)) {
                        BotaoPrimario("Novo modelo", aoTocar = aoNovoModelo)
                        Text("Para partir da RDC 216, abra o modelo do sistema e toque em Duplicar.",
                            Modifier.padding(top = 8.dp), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    }
                }
                SecaoDaArea("Modelos")
            }
            if (atuais.isEmpty()) {
                item { EstadoDaArea("Nenhum modelo neste aparelho", "Sincronize para receber os modelos da organização.", icone = IconeDaArea.VISITA) }
            }
            items(atuais, key = { it.id.valor }) { roteiro ->
                CartaoDeRegistro(
                    icone = IconeDaArea.VISITA,
                    titulo = roteiro.nome,
                    detalhe = listOfNotNull("versão ${roteiro.versao}", "${roteiro.itens.size} itens", "do sistema".takeIf { roteiro.doSistema })
                        .joinToString(" · "),
                    selo = { SeloDeSituacao(roteiro) },
                    aoTocar = { aoAbrirModelo(roteiro.id) }
                )
            }
            item { Spacer(Modifier.height(96.dp)) }
        }
    }
}

@Composable
internal fun SeloDeSituacao(roteiro: Roteiro) {
    Selo(
        texto = if (roteiro.doSistema) "sistema" else roteiro.situacao.rotulo.lowercase(),
        tom = when (roteiro.situacao) {
            SituacaoDoRoteiro.PUBLICADO -> if (roteiro.doSistema) TomDeSelo.INFO else TomDeSelo.OK
            SituacaoDoRoteiro.RASCUNHO -> TomDeSelo.ATENCAO
            SituacaoDoRoteiro.ARQUIVADO -> TomDeSelo.NEUTRO
        }
    )
}

/** Como o item é respondido, em poucas palavras: `Número · 0 a 5 °C`. */
internal fun resumoDoTipo(item: ItemDeRoteiro): String = when (item.tipo) {
    TipoDeItem.NUMERO -> "Número · ${item.faixa?.rotulo().orEmpty()}"
    TipoDeItem.MULTIPLA_ESCOLHA -> "Escolha · ${item.opcoes.joinToString(", ") { if (it.conforme) it.rotulo else "${it.rotulo} ✕" }}"
    TipoDeItem.SIM_NAO -> if (item.naoConformeQuandoSim) "Sim / não · sim é não conforme" else "Sim / não · não é não conforme"
    else -> item.tipo.rotulo
}

/** Ações por situação do modelo, para o detalhe. */
enum class AcaoDoModelo { EDITAR_RASCUNHO, NOVA_VERSAO, DUPLICAR }

@Composable
fun TelaModeloDeVisita(
    roteiroId: Id,
    aoEditar: (AcaoDoModelo, Id) -> Unit,
    aoVoltar: () -> Unit
) {
    val modelo: ModeloDeModelosDeVisita = lembrarModelo { ModeloDeModelosDeVisita(it) }
    val todos by modelo.todos.collectAsStateWithLifecycle()
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val app = LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val cores = LocalCores.current
    val roteiro = todos.firstOrNull { it.id == roteiroId }
    val podeGerir = sessao?.perfil?.veCusto == true

    LaunchedEffect(roteiroId) { modelo.limparMensagem() }

    MolduraDoFormulario(larguraMaxima = 900.dp) { _ ->
        CabecalhoDeTela(
            titulo = roteiro?.nome ?: "Modelo de visita",
            subtitulo = roteiro?.let { "Versão ${it.versao} · ${it.itens.size} itens" },
            aoVoltar = aoVoltar,
            acessorio = { roteiro?.let { SeloDeSituacao(it) } }
        )
        if (roteiro == null) {
            EstadoVazio("Modelo indisponível", "Sincronize e abra a lista de modelos novamente.")
            return@MolduraDoFormulario
        }
        val versoes = remember(roteiro, todos) {
            val ids = ModelosDeVisita.linhagem(roteiro, todos)
            todos.filter { it.id in ids }.sortedByDescending { it.versao }
        }
        LazyColumn(Modifier.weight(1f)) {
            item {
                Column(Modifier.padding(Medidas.margem), verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                    estado.mensagem?.let { AvisoDeFormulario(it, erro = estado.erro) }
                    if (podeGerir) AcoesDoModelo(roteiro, todos, estado.trabalhando,
                        aoEditar = aoEditar,
                        aoMudar = { modelo.mudar(roteiro.id, it) })
                    if (!podeGerir) Text("Somente a responsável técnica ou a nutricionista altera modelos.",
                        style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                }
            }
            if (versoes.size > 1) {
                item { SecaoDaArea("Versões") }
                items(versoes, key = { "versao-${it.id.valor}" }) { versao ->
                    CartaoDeRegistro(
                        icone = IconeDaArea.HISTORICO,
                        titulo = "Versão ${versao.versao}",
                        detalhe = "${versao.itens.size} itens",
                        selo = { SeloDeSituacao(versao) }
                    )
                }
            }
            roteiro.blocos.forEach { bloco ->
                item(key = "bloco-$bloco") { SecaoDaArea(bloco) }
                items(roteiro.itensDoBloco(bloco), key = { "item-${it.id.valor}" }) { item ->
                    Column(
                        Modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = 5.dp)
                            .clip(RoundedCornerShape(Medidas.raio2)).background(cores.papel)
                            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2)).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text("${item.ordem}. ${item.titulo}", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                        if (item.texto != item.titulo) Text(item.texto, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                        Text(
                            listOfNotNull(
                                resumoDoTipo(item),
                                "gravidade ${item.gravidadePadrao.rotulo.lowercase()}",
                                "foto se não conforme".takeIf { item.exigeFotoQuandoNaoConforme && !item.tipo.informativo },
                                "aceita N/A".takeIf { item.permiteNaoSeAplica },
                                item.normaReferencia
                            ).joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall, color = cores.tinta3
                        )
                    }
                }
            }
            item { Spacer(Modifier.height(96.dp)) }
        }
    }
}

@Composable
private fun AcoesDoModelo(
    roteiro: Roteiro,
    todos: List<Roteiro>,
    trabalhando: Boolean,
    aoEditar: (AcaoDoModelo, Id) -> Unit,
    aoMudar: (SituacaoDoRoteiro) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
        if (ModelosDeVisita.podeEditarItens(roteiro)) {
            BotaoPrimario("Editar rascunho", habilitado = !trabalhando) { aoEditar(AcaoDoModelo.EDITAR_RASCUNHO, roteiro.id) }
        }
        if (ModelosDeVisita.podeMudar(roteiro, SituacaoDoRoteiro.PUBLICADO)) {
            BotaoSecundario(if (roteiro.situacao == SituacaoDoRoteiro.ARQUIVADO) "Desarquivar" else "Publicar",
                habilitado = !trabalhando) { aoMudar(SituacaoDoRoteiro.PUBLICADO) }
        }
        if (ModelosDeVisita.podeCriarNovaVersao(roteiro, todos)) {
            BotaoPrimario("Criar nova versão", habilitado = !trabalhando) { aoEditar(AcaoDoModelo.NOVA_VERSAO, roteiro.id) }
        }
        if (ModelosDeVisita.podeMudar(roteiro, SituacaoDoRoteiro.ARQUIVADO)) {
            BotaoSecundario("Arquivar", habilitado = !trabalhando) { aoMudar(SituacaoDoRoteiro.ARQUIVADO) }
        }
        BotaoSecundario("Duplicar", habilitado = !trabalhando) { aoEditar(AcaoDoModelo.DUPLICAR, roteiro.id) }
        Row {
            Text(
                when {
                    roteiro.doSistema -> "O modelo do sistema não muda. Duplique para criar um modelo da organização."
                    roteiro.situacao == SituacaoDoRoteiro.PUBLICADO -> "Publicado não muda: editar cria uma nova versão, e as visitas antigas mantêm a nota."
                    roteiro.situacao == SituacaoDoRoteiro.ARQUIVADO -> "Arquivado não aparece ao iniciar visita, mas as visitas feitas com ele continuam legíveis."
                    else -> "Rascunho não aparece ao iniciar visita até ser publicado."
                },
                style = MaterialTheme.typography.bodySmall, color = LocalCores.current.tinta3
            )
        }
    }
}
