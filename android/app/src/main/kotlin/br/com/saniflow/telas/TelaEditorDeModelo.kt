package br.com.saniflow.telas

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.cadastro.ErroDeRoteiro
import br.com.saniflow.core.cadastro.RascunhoDeItem
import br.com.saniflow.core.cadastro.RascunhoDeRoteiro
import br.com.saniflow.core.cadastro.ValidacaoDeRoteiro
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.dados.repositorio.RepositorioDeModelos
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** De onde o editor parte. O id de origem é ignorado em [NOVO]. */
enum class ModoDoEditorDeModelo(val rota: String) {
    NOVO("novo"), DUPLICAR("duplicar"), RASCUNHO("rascunho"), NOVA_VERSAO("versao");

    companion object {
        fun deRota(valor: String?): ModoDoEditorDeModelo = entries.firstOrNull { it.rota == valor } ?: NOVO
    }
}

/** Rascunho do modelo nesta entrada de navegação, como o da ficha técnica. */
class ModeloDoEditorDeModelo(private val app: SaniflowApp) : ViewModel() {
    data class Estado(
        val rascunho: RascunhoDeRoteiro? = null,
        val erros: List<ErroDeRoteiro> = emptyList(),
        val mensagem: String? = null,
        val salvando: Boolean = false,
        val falhaAoCarregar: Boolean = false,
        val salvo: Boolean = false,
        val navegar: Boolean = false
    )

    private val interno = MutableStateFlow(Estado())
    val estado = interno.asStateFlow()
    private var origem: Pair<ModoDoEditorDeModelo, Id?>? = null
    private var carregamento: Job? = null

    fun preparar(modo: ModoDoEditorDeModelo, origemId: Id?) {
        val chave = modo to origemId
        if (origem == chave) return
        origem = chave
        carregamento?.cancel()
        interno.value = Estado()
        carregamento = viewModelScope.launch {
            val base = origemId?.let { app.repositorioDeModelos.modelo(it) }
            val rascunho = when (modo) {
                ModoDoEditorDeModelo.NOVO -> RascunhoDeRoteiro.novo()
                ModoDoEditorDeModelo.DUPLICAR -> base?.let(RascunhoDeRoteiro::duplicar)
                ModoDoEditorDeModelo.RASCUNHO -> base?.let(RascunhoDeRoteiro::editar)
                ModoDoEditorDeModelo.NOVA_VERSAO -> base?.let(RascunhoDeRoteiro::novaVersao)
            }
            interno.value = interno.value.copy(rascunho = rascunho, falhaAoCarregar = rascunho == null,
                mensagem = if (rascunho == null) "O modelo de origem não está disponível neste aparelho." else null)
        }
    }

    fun atualizar(transformar: (RascunhoDeRoteiro) -> RascunhoDeRoteiro) {
        val atual = interno.value
        if (atual.salvando || atual.salvo) return
        atual.rascunho?.let { interno.value = atual.copy(rascunho = transformar(it), erros = emptyList(), mensagem = null) }
    }

    fun atualizarItem(indice: Int, transformar: (RascunhoDeItem) -> RascunhoDeItem) = atualizar { rascunho ->
        rascunho.copy(itens = rascunho.itens.mapIndexed { i, item -> if (i == indice) transformar(item) else item })
    }

    fun mover(indice: Int, deslocamento: Int) = atualizar { rascunho ->
        val destino = indice + deslocamento
        if (destino !in rascunho.itens.indices) rascunho
        else rascunho.copy(itens = rascunho.itens.toMutableList().apply { add(destino, removeAt(indice)) })
    }

    fun remover(indice: Int) = atualizar { rascunho ->
        if (rascunho.itens.size <= 1) rascunho else rascunho.copy(itens = rascunho.itens.filterIndexed { i, _ -> i != indice })
    }

    /** Item novo herda o bloco do último: quem monta o roteiro costuma seguir no mesmo bloco. */
    fun adicionarItem() = atualizar { rascunho ->
        rascunho.copy(itens = rascunho.itens + RascunhoDeItem(bloco = rascunho.itens.lastOrNull()?.bloco.orEmpty()))
    }

    fun salvar(publicar: Boolean) {
        val atual = interno.value
        if (atual.salvando || atual.salvo) return
        val rascunho = atual.rascunho ?: return
        val erros = ValidacaoDeRoteiro.validar(rascunho)
        if (erros.isNotEmpty()) {
            interno.value = atual.copy(erros = erros, mensagem = "Confira os campos destacados. ${erros.first().mensagem}")
            return
        }
        interno.value = atual.copy(salvando = true, mensagem = null)
        viewModelScope.launch {
            try {
                val sessao = app.estadoDaSessao()
                when (val resultado = app.repositorioDeModelos.salvar(rascunho, publicar, sessao.autoria(), sessao.perfil, sessao.unidadeAtual)) {
                    is RepositorioDeModelos.Resultado.Salvo -> {
                        interno.value = interno.value.copy(salvo = true, navegar = true)
                        TrabalhoDeSincronizacao.agora(app)
                    }
                    RepositorioDeModelos.Resultado.SemPermissao ->
                        interno.value = interno.value.copy(mensagem = "Seu perfil não pode criar modelos de visita.")
                    is RepositorioDeModelos.Resultado.Invalido ->
                        interno.value = interno.value.copy(mensagem = resultado.mensagens.joinToString(" "))
                }
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(mensagem = erro.message ?: "Não foi possível salvar o modelo. Os dados continuam no formulário.")
            } finally {
                interno.value = interno.value.copy(salvando = false)
            }
        }
    }

    fun consumirNavegacao() { interno.value = interno.value.copy(navegar = false) }
}

@Composable
fun TelaEditorDeModelo(
    modo: ModoDoEditorDeModelo,
    origemId: Id?,
    aoSalvar: () -> Unit,
    aoVoltar: () -> Unit
) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val cores = LocalCores.current
    val modelo: ModeloDoEditorDeModelo = lembrarModelo { ModeloDoEditorDeModelo(it) }
    val formulario by modelo.estado.collectAsStateWithLifecycle()
    val sessao by app.sessao.estado.collectAsState(initial = null)

    LaunchedEffect(modo, origemId) { modelo.preparar(modo, origemId) }
    LaunchedEffect(formulario.navegar) {
        if (formulario.navegar) { modelo.consumirNavegacao(); aoSalvar() }
    }

    val atual = formulario.rascunho
    fun erro(campo: String) = formulario.erros.firstOrNull { it.campo == campo }?.mensagem

    MolduraDoFormulario(larguraMaxima = 900.dp, modifier = Modifier.fillMaxSize().background(cores.papel2)
        .windowInsetsPadding(WindowInsets.safeDrawing)) { _ ->
        CabecalhoDeTela(
            titulo = when (modo) {
                ModoDoEditorDeModelo.NOVO -> "Novo modelo"
                ModoDoEditorDeModelo.DUPLICAR -> "Duplicar modelo"
                ModoDoEditorDeModelo.RASCUNHO -> "Editar rascunho"
                ModoDoEditorDeModelo.NOVA_VERSAO -> "Nova versão"
            },
            subtitulo = atual?.let { "Versão ${it.versao} · ${it.itens.size} itens" },
            aoVoltar = aoVoltar
        )
        if (sessao?.perfil?.veCusto != true) {
            EstadoVazio("Acesso técnico restrito", "Somente a responsável técnica ou a nutricionista cria modelos de visita.")
            return@MolduraDoFormulario
        }
        if (atual == null) {
            EstadoVazio(if (formulario.falhaAoCarregar) "Modelo indisponível" else "Carregando",
                formulario.mensagem ?: "Preparando o modelo.")
            return@MolduraDoFormulario
        }
        val blocos = atual.itens.map { it.bloco.trim() }.filter(String::isNotEmpty).distinct()

        LazyColumn(Modifier.weight(1f).padding(horizontal = Medidas.margem), verticalArrangement = Arrangement.spacedBy(Medidas.espaco)) {
            item {
                SecaoDeFormulario("Identificação", detalhe = "Nome que aparece ao iniciar a visita", icone = Icons.Outlined.Checklist) {
                    CampoDeFormulario(
                        rotulo = "Nome do modelo",
                        valor = atual.nome,
                        aoMudar = { valor -> modelo.atualizar { it.copy(nome = valor) } },
                        dica = "Roteiro de escola municipal",
                        erro = erro("nome")
                    )
                    erro("versao")?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
                    if (modo == ModoDoEditorDeModelo.NOVA_VERSAO) Text(
                        "Itens que mantêm o id continuam comparáveis com as visitas da versão anterior.",
                        style = MaterialTheme.typography.bodySmall, color = cores.tinta3
                    )
                }
            }
            item {
                Column {
                    Text("Itens", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                    Text("A ordem dos blocos segue o primeiro item de cada bloco.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    erro("itens")?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
                }
            }
            itemsIndexed(atual.itens, key = { _, item -> item.id.valor }) { indice, item ->
                BlocoDoItemDoModelo(
                    indice = indice,
                    total = atual.itens.size,
                    item = item,
                    blocos = blocos,
                    erro = ::erro,
                    aoMudar = { transformar -> modelo.atualizarItem(indice, transformar) },
                    aoMover = { modelo.mover(indice, it) },
                    aoRemover = { modelo.remover(indice) }
                )
            }
            item { BotaoSecundario("Adicionar item") { modelo.adicionarItem() } }
            formulario.mensagem?.let { item { AvisoDeFormulario(it) } }
            item { Spacer(Modifier.height(Medidas.espacoCurto)) }
        }

        Column(Modifier.align(Alignment.End).widthIn(max = 420.dp).fillMaxWidth().padding(Medidas.margem),
            verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
            BotaoPrimario(if (formulario.salvando) "Salvando…" else "Publicar", habilitado = !formulario.salvando && !formulario.salvo,
                emAndamento = formulario.salvando) { modelo.salvar(publicar = true) }
            BotaoSecundario("Salvar rascunho", habilitado = !formulario.salvando && !formulario.salvo) { modelo.salvar(publicar = false) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BlocoDoItemDoModelo(
    indice: Int,
    total: Int,
    item: RascunhoDeItem,
    blocos: List<String>,
    erro: (String) -> String?,
    aoMudar: ((RascunhoDeItem) -> RascunhoDeItem) -> Unit,
    aoMover: (Int) -> Unit,
    aoRemover: () -> Unit
) {
    val cores = LocalCores.current
    val campo = "item:$indice"
    Column(
        // Cartão do padrão: raio 24, borda `linha`, padding de 20.
        Modifier.fillMaxWidth().animateContentSize().clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel)
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3)).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(Medidas.espaco)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Item ${indice + 1}", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, color = cores.tinta)
            if (indice > 0) AcaoDeTexto("Subir", cores.acento) { aoMover(-1) }
            if (indice < total - 1) AcaoDeTexto("Descer", cores.acento) { aoMover(1) }
            if (total > 1) AcaoDeTexto("Remover", cores.critico, aoRemover)
        }
        CampoDeFormulario(rotulo = "Bloco", valor = item.bloco, aoMudar = { valor -> aoMudar { it.copy(bloco = valor) } },
            dica = "Higienização", erro = erro("$campo:bloco"))
        val sugestoes = blocos.filter { it != item.bloco.trim() }
        if (sugestoes.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                sugestoes.take(8).forEach { bloco ->
                    // Sugestão em pílula clara com alvo de toque de 48dp, como os filtros do padrão.
                    Box(Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(50)).background(cores.acentoFundo)
                        .clickable { aoMudar { it.copy(bloco = bloco) } }.padding(horizontal = 14.dp),
                        contentAlignment = Alignment.Center) {
                        Text(bloco, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.acentoForte)
                    }
                }
            }
        }
        CampoDeFormulario(rotulo = "Título", valor = item.titulo, aoMudar = { valor -> aoMudar { it.copy(titulo = valor) } },
            dica = "Piso, parede e teto", erro = erro("$campo:titulo"))
        CampoDeFormulario(rotulo = "Texto lido em campo", valor = item.texto, aoMudar = { valor -> aoMudar { it.copy(texto = valor) } },
            dica = "O que precisa ser verificado", apoio = "Opcional. Sem texto, o título é usado.", erro = erro("$campo:texto"), linhas = 3)
        SeletorDeLista(
            rotulo = "Tipo de resposta",
            selecionado = item.tipo.codigo to item.tipo.rotulo,
            opcoes = TipoDeItem.entries.map { it.codigo to it.rotulo },
            aoEscolher = { codigo -> aoMudar { it.copy(tipo = TipoDeItem.deCodigo(codigo)) } },
            textoVazio = "Escolha o tipo"
        )
        when (item.tipo) {
            TipoDeItem.NUMERO -> {
                Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                    CampoDeFormulario(rotulo = "Mínimo", valor = item.minimo, aoMudar = { valor -> aoMudar { it.copy(minimo = valor) } },
                        modifier = Modifier.weight(1f), dica = "0", teclado = KeyboardType.Decimal)
                    CampoDeFormulario(rotulo = "Máximo", valor = item.maximo, aoMudar = { valor -> aoMudar { it.copy(maximo = valor) } },
                        modifier = Modifier.weight(1f), dica = "5", teclado = KeyboardType.Decimal)
                    CampoDeFormulario(rotulo = "Unidade", valor = item.unidade, aoMudar = { valor -> aoMudar { it.copy(unidade = valor) } },
                        modifier = Modifier.weight(1f), dica = "°C", erro = erro("$campo:unidade"))
                }
                (erro("$campo:faixa"))?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
                    ?: Text("Fora da faixa é não conforme. Os limites entram na faixa; deixe um vazio para só mínimo ou só máximo.",
                        style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
            TipoDeItem.MULTIPLA_ESCOLHA -> CampoDeFormulario(rotulo = "Opções", valor = item.opcoes,
                aoMudar = { valor -> aoMudar { it.copy(opcoes = valor) } }, dica = "Funcionando\nDesligado *",
                apoio = "Uma opção por linha. Termine com * a opção não conforme.", erro = erro("$campo:opcoes"), linhas = 4)
            TipoDeItem.SIM_NAO -> {
                RotuloDeCampo("Qual resposta é não conforme?")
                SeletorDeOpcoes(opcoes = listOf(false, true), escolhida = item.naoConformeQuandoSim,
                    rotulo = { if (it) "Sim" else "Não" }, aoEscolher = { valor -> aoMudar { it.copy(naoConformeQuandoSim = valor) } })
            }
            TipoDeItem.TEXTO, TipoDeItem.FOTO -> Text("Registro informativo: fica no relatório, fora da nota.",
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            TipoDeItem.CONFORMIDADE -> Unit
        }
        CampoDeFormulario(rotulo = "Norma de referência", valor = item.normaReferencia,
            aoMudar = { valor -> aoMudar { it.copy(normaReferencia = valor) } }, dica = "RDC 216/2004", apoio = "Opcional.",
            erro = erro("$campo:norma"))
        if (!item.tipo.informativo) {
            RotuloDeCampo("Gravidade padrão do apontamento")
            SeletorDeOpcoes(opcoes = Gravidade.entries, escolhida = item.gravidadePadrao, rotulo = { it.rotulo },
                aoEscolher = { valor -> aoMudar { it.copy(gravidadePadrao = valor) } })
            LinhaDeChave("Exige foto quando não conforme", item.exigeFotoQuandoNaoConforme) { valor ->
                aoMudar { it.copy(exigeFotoQuandoNaoConforme = valor) }
            }
        }
        LinhaDeChave("Permite “não se aplica”", item.permiteNaoSeAplica) { valor -> aoMudar { it.copy(permiteNaoSeAplica = valor) } }
    }
}
