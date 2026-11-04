package br.com.saniflow.telas

import androidx.compose.material3.SwitchDefaults
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.Switch
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.cadastro.CategoriasDeProduto
import br.com.saniflow.core.cadastro.ErroDeProduto
import br.com.saniflow.core.cadastro.RascunhoDeProduto
import br.com.saniflow.core.cadastro.RascunhoDeRegra
import br.com.saniflow.core.cadastro.ValidacaoDeProduto
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.validade.UnidadeDePrazo
import br.com.saniflow.dados.repositorio.RepositorioDeCadastro
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.CancellationException

/**
 * Produtos da unidade.
 *
 * É o catálogo que alimenta a tela de nova etiqueta: só existe etiqueta de
 * produto cadastrado, porque é o cadastro que carrega a regra de validade.
 *
 * A criação fica aqui e não só no painel web porque o caso real é descobrir no
 * meio da produção que vai etiquetar algo que ninguém cadastrou — e mandar a
 * cozinha abrir um computador que ela não tem é como o manipulado acaba
 * etiquetado à mão.
 */
@Composable
fun TelaProdutos(
    aoNovo: () -> Unit,
    aoEditar: (Id) -> Unit,
    aoVoltar: () -> Unit
) {
    val cores = LocalCores.current
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp

    val sessao by app.sessao.estado.collectAsState(initial = null)
    val unidade = sessao?.unidadeAtual
    val podeEditar = sessao?.perfil?.cadastraProduto == true

    val produtos by remember(unidade) {
        unidade?.let { app.repositorioDeCadastro.produtos(it) }
            ?: flowOf(emptyList())
    }.collectAsState(initial = emptyList())

    var busca by remember(unidade) { mutableStateOf("") }
    var categoria by remember(unidade) { mutableStateOf(TODAS) }
    val categoriasPresentes = produtos.mapNotNull { it.categoria?.trim()?.takeIf(String::isNotEmpty) }.distinct()
        .let { usadas -> CategoriasDeProduto.sugeridas(usadas).filter { it in usadas } }
    // Categoria que ficou sem produto (arquivado, renomeado) volta para Todas em vez de deixar a lista vazia sem chip marcado.
    val categoriaEfetiva = categoria.takeIf { it == TODAS || it in categoriasPresentes } ?: TODAS
    val visiveis = produtos.filter { it.nome.contains(busca, ignoreCase = true) && (categoriaEfetiva == TODAS || it.categoria?.trim() == categoriaEfetiva) }

    AreaResponsiva {
        val colunas = colunasDaArea()
        CabecalhoDeTela(
            titulo = "Produtos",
            subtitulo = "Catálogo e regras da produção",
            aoVoltar = aoVoltar
        )

        if (produtos.isEmpty()) {
            EstadoDaArea(
                titulo = "Nenhum produto cadastrado",
                detalhe = if (podeEditar) {
                    "Cadastre o primeiro produto para registrar a produção. " +
                        "É o cadastro que carrega a regra de validade."
                } else {
                    "O acesso do cliente só consulta o cadastro de produtos."
                },
                acao = if (podeEditar) {
                    { BotaoPrimario(texto = "Novo produto") { aoNovo() } }
                } else {
                    null
                }
            )
            return@AreaResponsiva
        }

        BuscaDaArea(busca, "Buscar produto") { busca = it }
        if (categoriasPresentes.isNotEmpty()) {
            Column(Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto)) {
                br.com.saniflow.design.SeletorDeOpcoes(listOf(TODAS) + categoriasPresentes, categoriaEfetiva, { it }) { categoria = it }
            }
        }
        LazyColumn(Modifier.weight(1f)) {
            item { SecaoDaArea(if (visiveis.size == 1) "1 produto" else "${visiveis.size} produtos", detalhe = "Regras de validade por conservação") }
            if (visiveis.isEmpty()) item { EstadoDaArea("Nenhum resultado", "Tente outro nome na busca.") }
            registrosEmColunas(visiveis, colunas, key = { it.id.valor }) { produto ->
                LinhaDeProduto(produto, podeEditar) { aoEditar(produto.id) }
            }
            item { Spacer(Modifier.height(Medidas.espacoLongo)) }
        }

        if (podeEditar) {
            Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(Medidas.margem)) {
                BotaoPrimario(texto = "Novo produto") { aoNovo() }
            }
        }
    }
}

@Composable
private fun LinhaDeProduto(produto: Produto, podeEditar: Boolean, aoTocar: () -> Unit) {
    CartaoDeRegistro(
        titulo = produto.nome,
        icone = IconeDaArea.PRODUTO,
        detalhe = produto.conservacoesDisponiveis.joinToString(" · ") { conservacao ->
            "${conservacao.rotulo} ${produto.regraPara(conservacao)?.rotulo().orEmpty()}"
        }.ifBlank { produto.categoria.orEmpty() },
        selo = { Selo(texto = produto.conservacoesDisponiveis.size.let { if (it == 1) "1 regra" else "$it regras" }, tom = TomDeSelo.NEUTRO) },
        aoTocar = if (podeEditar) aoTocar else null
    )
}

/**
 * Criação e edição de produto.
 *
 * A tela inteira é sobre uma coisa: o prazo. Nome e categoria são identificação;
 * a regra de validade é o que sai impresso e o que a fiscalização lê.
 *
 * Cada conservação ligada abre o próprio prazo, e o erro aparece colado na linha
 * daquela conservação — não numa faixa no topo, que obrigaria a pessoa a
 * descobrir qual das três linhas o aplicativo não aceitou.
 */
@Composable
fun TelaProduto(
    produtoId: Id?,
    aoSalvar: () -> Unit,
    aoVoltar: () -> Unit
) {
    val cores = LocalCores.current
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    val escopo = rememberCoroutineScope()

    val sessao by app.sessao.estado.collectAsState(initial = null)
    var rascunho by remember { mutableStateOf<RascunhoDeProduto?>(null) }
    var erros by remember { mutableStateOf(emptyList<ErroDeProduto>()) }
    var salvando by remember { mutableStateOf(false) }
    var recusado by remember { mutableStateOf<String?>(null) }

    // Monta o rascunho quando a unidade e o produto estiverem disponíveis.
    LaunchedEffect(produtoId, sessao?.unidadeAtual) {
        val unidade = sessao?.unidadeAtual ?: return@LaunchedEffect
        rascunho = if (produtoId == null) {
            RascunhoDeProduto.novo(unidade)
        } else {
            app.repositorioDeCadastro.produtos(unidade).first()
                .firstOrNull { it.id == produtoId }
                ?.let(RascunhoDeProduto::de)
                ?: RascunhoDeProduto.novo(unidade)
        }
    }

    val atual = rascunho
    val podeEditar = sessao?.perfil?.cadastraProduto == true
    // Categorias: as de partida e as que a unidade já usa (proposta aprovada em 04/11/2026).
    val produtosDaUnidade by remember(sessao?.unidadeAtual) {
        sessao?.unidadeAtual?.let { app.repositorioDeCadastro.produtos(it) } ?: flowOf(emptyList())
    }.collectAsState(initial = emptyList())
    val categorias = CategoriasDeProduto.sugeridas(produtosDaUnidade.mapNotNull { it.categoria })

    /** Salva; depois de salvar, volta ou abre um cadastro novo na mesma unidade. */
    fun salvar(cadastrarOutro: Boolean) {
        val corrente = rascunho ?: return
        if (corrente.nome.isBlank()) { erros = listOf(ErroDeProduto("Informe o nome do produto.")); return }
        val locais = ValidacaoDeProduto.validar(corrente)
        if (locais.isNotEmpty()) { erros = locais; return }
        val estado = sessao ?: return
        salvando = true
        recusado = null
        escopo.launch {
            try {
                when (val resultado = app.repositorioDeCadastro.salvarProduto(rascunho = corrente, autoria = estado.autoria(), perfil = estado.perfil)) {
                    is RepositorioDeCadastro.ResultadoDoProduto.Salvo -> {
                        android.widget.Toast.makeText(contexto, if (cadastrarOutro) "Produto salvo. Cadastre o próximo." else "Produto salvo", android.widget.Toast.LENGTH_SHORT).show()
                        if (cadastrarOutro) { rascunho = RascunhoDeProduto.novo(corrente.unidadeId).copy(categoria = corrente.categoria); erros = emptyList() } else aoSalvar()
                    }
                    is RepositorioDeCadastro.ResultadoDoProduto.SemPermissao ->
                        recusado = "Sua conta não cadastra produtos nesta unidade. Peça à responsável técnica para liberar Validades."
                    is RepositorioDeCadastro.ResultadoDoProduto.Invalido ->
                        recusado = resultado.mensagens.joinToString(" ") { mensagemDeProdutoNaTela(it) }
                }
            } catch (cancelamento: CancellationException) {
                throw cancelamento
            } catch (_: Exception) {
                recusado = "Não foi possível salvar o produto. Tente novamente."
            } finally {
                salvando = false
            }
        }
    }

    AreaResponsiva(larguraMaxima = 760.dp) {
        CabecalhoDeTela(
            titulo = if (atual?.edicao == true) "Editar produto" else "Novo produto",
            subtitulo = "Os prazos daqui calculam a validade dos novos lotes",
            aoVoltar = aoVoltar
        )

        if (atual == null) {
            EstadoVazio(titulo = "Carregando", detalhe = "Lendo o cadastro da unidade.")
            return@AreaResponsiva
        }

        if (!podeEditar) {
            EstadoVazio(
                titulo = "O acesso do cliente só consulta",
                detalhe = "Mudar a regra de validade de um produto altera os prazos de " +
                    "toda a produção seguinte. Quem altera é a equipe da unidade."
            )
            return@AreaResponsiva
        }

        LazyColumn(
            Modifier
                .weight(1f)
                .padding(horizontal = Medidas.margem),
            verticalArrangement = Arrangement.spacedBy(Medidas.espaco)
        ) {
            item {
                SecaoDeFormulario("Identificação", detalhe = "O nome acompanha os registros de produção.") {
                CampoDeFormulario(
                    rotulo = "Nome do produto",
                    valor = atual.nome,
                    aoMudar = { rascunho = atual.copy(nome = it); erros = emptyList() },
                    dica = "Purê de batata rústico",
                    apoio = "Como deve aparecer nos registros de produção.",
                    erro = erros.firstOrNull { it.conservacao == null && it.mensagem.contains("nome", true) }?.mensagem?.let(::mensagemDeProdutoNaTela),
                    acaoDoTeclado = ImeAction.Next
                )
                Text("Categoria", style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                br.com.saniflow.design.SeletorDeOpcoes(categorias, atual.categoria.takeIf { it in categorias } ?: "", { it }) { escolhida ->
                    rascunho = atual.copy(categoria = if (atual.categoria == escolhida) "" else escolhida)
                }
                CampoDeFormulario(
                    rotulo = "Ou uma categoria nova",
                    valor = atual.categoria.takeIf { it !in categorias }.orEmpty(),
                    aoMudar = { rascunho = atual.copy(categoria = it.take(60)) },
                    dica = "Saladas",
                    apoio = "A categoria agrupa os produtos e filtra a tela Etiquetar.",
                    acaoDoTeclado = ImeAction.Next
                )
                }
            }

            item {
                SecaoDaArea("Prazos de conservação",
                    detalhe = "Ative as formas usadas na cozinha e confira os prazos sugeridos.")
                erros.firstOrNull { it.conservacao == null && it.mensagem.contains("conservação") }
                    ?.let {
                        Spacer(Modifier.height(Medidas.espacoCurto))
                        Text(mensagemDeProdutoNaTela(it.mensagem), style = MaterialTheme.typography.bodySmall, color = cores.critico)
                    }
            }

            items(Conservacao.principais, key = { it.name }) { conservacao ->
                BlocoDeConservacao(
                    conservacao = conservacao,
                    regra = atual.regras[conservacao],
                    erro = erros.firstOrNull { it.conservacao == conservacao }?.mensagem,
                    aoLigar = { ligada ->
                        rascunho = atual.comConservacao(conservacao, ligada)
                        erros = emptyList()
                    },
                    aoMudarRegra = { nova ->
                        rascunho = atual.comRegra(conservacao, nova)
                        erros = emptyList()
                    }
                )
            }

            recusado?.let {
                item {
                    AvisoDeFormulario(it)
                }
            }

            item { Spacer(Modifier.height(Medidas.espacoCurto)) }
        }

        Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(Medidas.margem)) {
            if (atual.edicao) {
                // Arquivar é o `ativo: false` do contrato: o produto sai da produção,
                // e os lotes já etiquetados continuam rastreáveis.
                BotaoSecundario("Arquivar produto", habilitado = !salvando) {
                    val estado = sessao ?: return@BotaoSecundario
                    salvando = true
                    recusado = null
                    escopo.launch {
                        try {
                            when (val resultado = app.repositorioDeCadastro.salvarProduto(atual.copy(ativo = false), estado.autoria(), estado.perfil)) {
                                is RepositorioDeCadastro.ResultadoDoProduto.Salvo -> {
                                    android.widget.Toast.makeText(contexto, "Produto arquivado", android.widget.Toast.LENGTH_SHORT).show()
                                    aoSalvar()
                                }
                                is RepositorioDeCadastro.ResultadoDoProduto.SemPermissao -> recusado = "Sua conta não cadastra produtos nesta unidade. Peça à responsável técnica para liberar Validades."
                                is RepositorioDeCadastro.ResultadoDoProduto.Invalido ->
                                    recusado = resultado.mensagens.joinToString(" ") { mensagemDeProdutoNaTela(it) }
                            }
                        } catch (cancelamento: CancellationException) {
                            throw cancelamento
                        } catch (_: Exception) {
                            recusado = "Não foi possível arquivar o produto. Tente novamente."
                        } finally {
                            salvando = false
                        }
                    }
                }
                Spacer(Modifier.height(Medidas.espacoCurto))
            }
            BotaoPrimario(texto = "Salvar produto", habilitado = !salvando, emAndamento = salvando) { salvar(cadastrarOutro = false) }
            if (!atual.edicao) {
                Spacer(Modifier.height(Medidas.espacoCurto))
                BotaoSecundario("Salvar e cadastrar outro", habilitado = !salvando) { salvar(cadastrarOutro = true) }
            }
        }
    }
}

/** Tradução apenas das mensagens conhecidas do cadastro; dados do produto não são alterados. */
private fun mensagemDeProdutoNaTela(mensagem: String): String = when (mensagem) {
    "Informe o nome do produto como ele aparece na etiqueta." -> "Informe o nome do produto."
    "O nome passa de ${ValidacaoDeProduto.TAMANHO_MAXIMO_DO_NOME} caracteres e não cabe na etiqueta." ->
        "Use um nome com até ${ValidacaoDeProduto.TAMANHO_MAXIMO_DO_NOME} caracteres para identificar o produto nos lotes."
    "Escolha pelo menos uma forma de conservação. É ela que define o prazo da etiqueta." ->
        "Escolha pelo menos uma forma de conservação para calcular o prazo dos lotes."
    else -> mensagem
}

@Composable
private fun BlocoDeConservacao(
    conservacao: Conservacao,
    regra: RascunhoDeRegra?,
    erro: String?,
    aoLigar: (Boolean) -> Unit,
    aoMudarRegra: (RascunhoDeRegra) -> Unit
) {
    val cores = LocalCores.current
    val ligada = regra != null

    SecaoDeFormulario(conservacao.rotulo, modifier = Modifier.animateContentSize()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(
                    conservacao.descricaoEtiqueta.lowercase().replaceFirstChar { it.uppercase() },
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3
                )
            }
            Switch(checked = ligada, onCheckedChange = aoLigar,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = if (cores.escuro) cores.papel else androidx.compose.ui.graphics.Color.White,
                    checkedTrackColor = cores.acento, checkedBorderColor = cores.acento,
                    uncheckedThumbColor = cores.tinta4, uncheckedTrackColor = cores.papel3,
                    uncheckedBorderColor = cores.linhaForte
                ),
                modifier = Modifier.semantics { contentDescription = "Usar conservação ${conservacao.rotulo}" })
        }

        AnimatedVisibility(regra != null) {
            val ativa = regra ?: return@AnimatedVisibility
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto),
                verticalAlignment = Alignment.Top
            ) {
                Box(Modifier.weight(1f)) {
                    CampoDeFormulario(
                        rotulo = "Prazo",
                        valor = ativa.quantidade,
                        aoMudar = { aoMudarRegra(ativa.copy(quantidade = it.filter(Char::isDigit))) },
                        dica = "5",
                        teclado = KeyboardType.Number,
                        erro = erro
                    )
                }
                Box(Modifier.weight(1f)) {
                    SeletorDeUnidade(ativa.unidade) { aoMudarRegra(ativa.copy(unidade = it)) }
                }
            }
        }
    }
}

/**
 * Dias ou horas.
 *
 * Dois botões e não uma lista suspensa: são só duas opções, e trocar a unidade é
 * justamente o erro que o teto de prazo do núcleo tenta pegar. Deixar a escolha
 * visível o tempo todo é mais barato que a mensagem de erro depois.
 */
@Composable
private fun SeletorDeUnidade(escolhida: UnidadeDePrazo, aoEscolher: (UnidadeDePrazo) -> Unit) {
    val cores = LocalCores.current
    Column {
        RotuloDeCampo("Unidade")
        Spacer(Modifier.height(6.dp))
        SeletorDeOpcoes(opcoes = UnidadeDePrazo.entries, escolhida = escolhida,
            rotulo = { it.rotulo }, aoEscolher = aoEscolher)
    }
}

private const val TODAS = "Todas"
