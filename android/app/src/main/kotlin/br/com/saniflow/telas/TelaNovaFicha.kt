package br.com.saniflow.telas

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.ui.draw.rotate

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.Icon
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.MenuBook
import androidx.compose.material.icons.outlined.Scale
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.foundation.border
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.cadastro.ErroDeFichaTecnica
import br.com.saniflow.core.cadastro.RascunhoDeFichaTecnica
import br.com.saniflow.core.cadastro.RascunhoDeIngrediente
import br.com.saniflow.core.cadastro.ValidacaoDeFichaTecnica
import br.com.saniflow.core.ficha.FichaCalculada
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.UnidadeDeMedida
import br.com.saniflow.dados.repositorio.RepositorioDeCadastro
import br.com.saniflow.dados.Sessao
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/** Rascunho e gravação pertencem à ficha desta entrada de navegação. */
class ModeloDeNovaFicha(private val app: SaniflowApp) : ViewModel() {
    data class Estado(
        val rascunho: RascunhoDeFichaTecnica? = null,
        val erros: List<ErroDeFichaTecnica> = emptyList(),
        val mensagem: String? = null,
        val salvando: Boolean = false,
        val falhaAoCarregarOrigem: Boolean = false,
        val salva: Boolean = false,
        val navegar: Boolean = false
    )
    private val interno = MutableStateFlow(Estado())
    val estado = interno.asStateFlow()
    private var origem: Pair<Id, Id?>? = null
    private var carregamento: Job? = null

    fun preparar(unidade: Id, fichaOrigemId: Id?) {
        val chave = unidade to fichaOrigemId
        if (origem == chave) return
        origem = chave
        carregamento?.cancel()
        interno.value = Estado()
        carregamento = viewModelScope.launch {
            try {
                val draft = if (fichaOrigemId == null) RascunhoDeFichaTecnica.novo(unidade)
                else app.repositorioDeCadastro.fichas(unidade).first()
                    .firstOrNull { it.id == fichaOrigemId }?.let(RascunhoDeFichaTecnica::novaVersao)
                interno.value = interno.value.copy(rascunho = draft, falhaAoCarregarOrigem = draft == null)
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(falhaAoCarregarOrigem = true, mensagem = "Não foi possível abrir os dados da ficha. Volte e tente novamente.")
            }
        }
    }

    fun atualizar(transformar: (RascunhoDeFichaTecnica) -> RascunhoDeFichaTecnica) {
        val atual = interno.value
        if (atual.salvando || atual.salva) return
        atual.rascunho?.let { interno.value = atual.copy(rascunho = transformar(it), erros = emptyList(), mensagem = null) }
    }

    fun salvar(insumos: Map<Id, Insumo>, sessao: Sessao.Estado) {
        val atual = interno.value
        if (atual.salvando || atual.salva) return
        val draft = atual.rascunho ?: return
        val validacao = ValidacaoDeFichaTecnica.validar(draft, insumos)
        if (validacao.isNotEmpty()) {
            interno.value = atual.copy(erros = validacao)
            return
        }
        if (sessao.unidadeAtual != draft.unidadeId) {
            interno.value = atual.copy(mensagem = "A unidade mudou. Abra a ficha novamente.")
            return
        }
        interno.value = atual.copy(salvando = true, mensagem = null)
        viewModelScope.launch {
            try {
                when (val resultado = app.repositorioDeCadastro.salvarFicha(draft, sessao.autoria(), sessao.perfil)) {
                    is RepositorioDeCadastro.ResultadoDaFicha.Salva -> {
                        interno.value = interno.value.copy(salva = true, navegar = true)
                        TrabalhoDeSincronizacao.agora(app)
                    }
                    RepositorioDeCadastro.ResultadoDaFicha.SemPermissao -> interno.value = interno.value.copy(mensagem = "Seu perfil não pode criar fichas técnicas.")
                    is RepositorioDeCadastro.ResultadoDaFicha.Invalida -> interno.value = interno.value.copy(mensagem = resultado.mensagens.joinToString(" "))
                }
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(mensagem = "Não foi possível salvar a ficha. Seus dados continuam no formulário; tente novamente.")
            } finally {
                interno.value = interno.value.copy(salvando = false)
            }
        }
    }
    fun consumirSalva() { interno.value = interno.value.copy(navegar = false) }
}

@Composable
fun TelaNovaFicha(
    fichaOrigemId: Id? = null,
    aoSalvar: () -> Unit,
    aoGerenciarInsumos: () -> Unit,
    aoVoltar: () -> Unit
) {
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    val cores = LocalCores.current
    val modelo: ModeloDeNovaFicha = lembrarModelo { ModeloDeNovaFicha(it) }
    val formulario by modelo.estado.collectAsStateWithLifecycle()
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val unidade = sessao?.unidadeAtual
    // Nulo até o banco responder: sem isso, "Cadastre os insumos primeiro"
    // piscava antes do formulário em toda abertura.
    val insumosCarregados by remember(unidade) {
        unidade?.let { app.repositorioDeCadastro.insumosAtivos(it) } ?: flowOf(emptyList())
    }.collectAsState(initial = null)
    val insumos = insumosCarregados.orEmpty()
    val produtos by remember(unidade) {
        unidade?.let { app.repositorioDeCadastro.produtos(it) } ?: flowOf(emptyList())
    }.collectAsState(initial = emptyList())
    val erros = formulario.erros
    val mensagem = formulario.mensagem
    val salvando = formulario.salvando
    val falhaAoCarregarOrigem = formulario.falhaAoCarregarOrigem

    LaunchedEffect(unidade, fichaOrigemId) {
        unidade?.let { modelo.preparar(it, fichaOrigemId) }
    }
    LaunchedEffect(formulario.navegar) {
        if (formulario.navegar) { modelo.consumirSalva(); aoSalvar() }
    }

    val atual = formulario.rascunho
    val podeEditar = sessao?.perfil?.veCusto == true
    fun erro(campo: String) = erros.firstOrNull { it.campo == campo }?.mensagem
    fun atualizar(transformar: (RascunhoDeFichaTecnica) -> RascunhoDeFichaTecnica) {
        modelo.atualizar(transformar)
    }
    fun atualizarIngrediente(indice: Int, transformar: (RascunhoDeIngrediente) -> RascunhoDeIngrediente) {
        atualizar { draft ->
            draft.copy(ingredientes = draft.ingredientes.mapIndexed { i, linha -> if (i == indice) transformar(linha) else linha })
        }
    }

    val mapaDeInsumos = remember(insumos) { insumos.associateBy { it.id } }
    val preview = remember(atual, insumos, erros) {
        if (atual == null || ValidacaoDeFichaTecnica.validar(atual, mapaDeInsumos).isNotEmpty()) null
        else ValidacaoDeFichaTecnica.converter(atual, mapaDeInsumos)?.let { FichaCalculada(it, mapaDeInsumos) }
    }

    MolduraDoFormulario(larguraMaxima = 900.dp, modifier =
        Modifier
            .fillMaxSize()
            .background(cores.papel2)
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) { amplo ->
        CabecalhoDeTela(
            titulo = if (fichaOrigemId == null) "Nova ficha técnica" else "Nova versão da ficha",
            subtitulo = if (fichaOrigemId == null) "Crie uma receita versionada para a unidade" else "A versão anterior continua disponível para consulta",
            aoVoltar = aoVoltar
        )
        if (atual == null || (!falhaAoCarregarOrigem && (sessao == null || insumosCarregados == null))) {
            EstadoVazio(
                titulo = if (falhaAoCarregarOrigem) "Ficha indisponível" else "Carregando",
                detalhe = if (falhaAoCarregarOrigem) mensagem ?: "Atualize a lista de fichas e tente novamente." else "Preparando os dados da unidade."
            )
            return@MolduraDoFormulario
        }
        if (!podeEditar) {
            EstadoVazio(titulo = "Acesso técnico restrito", detalhe = "Somente a responsável técnica ou a nutricionista pode criar fichas técnicas.")
            return@MolduraDoFormulario
        }
        if (insumos.isEmpty()) {
            EstadoVazio(
                titulo = "Cadastre os insumos primeiro",
                detalhe = "A ficha usa os dados de preço, composição e alergênicos dos insumos para calcular custo e rótulo.",
                acao = { BotaoPrimario("Gerenciar insumos", aoTocar = aoGerenciarInsumos) }
            )
            return@MolduraDoFormulario
        }

        LazyVerticalGrid(columns = GridCells.Fixed(if (amplo) 2 else 1),
            modifier = Modifier.weight(1f).padding(horizontal = Medidas.margem),
            verticalArrangement = Arrangement.spacedBy(Medidas.espaco),
            horizontalArrangement = Arrangement.spacedBy(Medidas.espaco)
        ) {
            item {
                SecaoDeFormulario("Identificação da receita", detalhe = "1 de 4 · Nome, tipo e produto relacionado", icone = Icons.Outlined.MenuBook) {
                    CampoDeFormulario(
                        rotulo = "Nome da ficha",
                        valor = atual.nome,
                        aoMudar = { valor -> atualizar { it.copy(nome = valor) } },
                        dica = "Sopa de legumes",
                        erro = erro("nome"),
                        acaoDoTeclado = ImeAction.Next
                    )
                    CampoDeFormulario(
                        rotulo = "Tipo de preparação",
                        valor = atual.tipo,
                        aoMudar = { valor -> atualizar { it.copy(tipo = valor) } },
                        dica = "Acompanhamento",
                        apoio = "Opcional.",
                        erro = erro("tipo")
                    )
                    SeletorDeRegistro(
                        rotulo = "Produto relacionado · opcional",
                        selecionado = produtos.firstOrNull { it.id == atual.produtoId }?.let { it.id.valor to it.nome },
                        opcoes = produtos.map { it.id.valor to it.nome },
                        aoEscolher = { valor -> atualizar { it.copy(produtoId = valor?.let(::Id)) } },
                        textoVazio = "Sem produto vinculado",
                        opcaoVazia = "Remover vínculo com produto"
                    )
                }
            }
            item {
                SecaoDeFormulario("Rendimento e conservação", detalhe = "2 de 4 · Porções, preparo e prazo", icone = Icons.Outlined.Scale) {
                    Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                        CampoDeFormulario(
                            rotulo = "Número de porções",
                            valor = atual.porcoes,
                            aoMudar = { valor -> atualizar { it.copy(porcoes = valor) } },
                            modifier = Modifier.weight(1f),
                            dica = "4",
                            teclado = KeyboardType.Number,
                            erro = erro("porcoes")
                        )
                        CampoDeFormulario(
                            rotulo = "Rendimento final",
                            valor = atual.rendimento,
                            aoMudar = { valor -> atualizar { it.copy(rendimento = valor) } },
                            modifier = Modifier.weight(1f),
                            dica = "1000",
                            teclado = KeyboardType.Decimal,
                            erro = erro("rendimento")
                        )
                    }
                    RotuloDeCampo("Unidade do rendimento")
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    SeletorDeOpcoes(
                        opcoes = UnidadeDeMedida.entries,
                        escolhida = atual.unidadeDoRendimento,
                        rotulo = { it.sigla },
                        aoEscolher = { valor -> atualizar { it.copy(unidadeDoRendimento = valor) } }
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                        CampoDeFormulario(
                            rotulo = "Preparo · minutos",
                            valor = atual.tempoDePreparoEmMinutos,
                            aoMudar = { valor -> atualizar { it.copy(tempoDePreparoEmMinutos = valor) } },
                            modifier = Modifier.weight(1f),
                            dica = "45",
                            apoio = "Opcional.",
                            teclado = KeyboardType.Number,
                            erro = erro("tempoDePreparo")
                        )
                        CampoDeFormulario(
                            rotulo = "Validade · dias",
                            valor = atual.validadeEmDias,
                            aoMudar = { valor -> atualizar { it.copy(validadeEmDias = valor) } },
                            modifier = Modifier.weight(1f),
                            dica = "3",
                            apoio = "Opcional.",
                            teclado = KeyboardType.Number,
                            erro = erro("validade")
                        )
                    }
                    RotuloDeCampo("Conservação após preparo")
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    SeletorDeOpcoes(
                        opcoes = Conservacao.entries,
                        escolhida = atual.conservacao,
                        rotulo = { it.rotulo },
                        aoEscolher = { valor -> atualizar { it.copy(conservacao = valor) } }
                    )
                }
            }
            item(span = { GridItemSpan(maxLineSpan) }) {
                Column {
                Text("Ingredientes", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                Text("3 de 4 · Composição da receita", style = MaterialTheme.typography.bodySmall, color = cores.acento)
                Text(
                    "Informe a quantidade bruta retirada do estoque. O fator de correção converte o peso bruto no peso comestível.",
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3
                )
                erro("ingredientes")?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
                }
            }
            atual.ingredientes.forEachIndexed { indice, linha ->
                item(key = "ingrediente-$indice") {
                    BlocoDeIngrediente(
                        indice = indice,
                        linha = linha,
                        insumos = insumos,
                        erro = ::erro,
                        aoMudar = { transformar -> atualizarIngrediente(indice, transformar) },
                        aoRemover = if (atual.ingredientes.size > 1) {
                            { atualizar { it.copy(ingredientes = it.ingredientes.filterIndexed { i, _ -> i != indice }) } }
                        } else null
                    )
                }
            }
            item(span = { GridItemSpan(maxLineSpan) }) {
                BotaoSecundario("Adicionar ingrediente") {
                    atualizar { it.copy(ingredientes = it.ingredientes + RascunhoDeIngrediente()) }
                }
            }
            item {
                SecaoDeFormulario("Modo de preparo", detalhe = "4 de 4 · Instruções e utensílios da produção", icone = Icons.Outlined.Restaurant) {
                    CampoDeFormulario(
                        rotulo = "Modo de preparo",
                        valor = atual.modoDePreparo,
                        aoMudar = { valor -> atualizar { it.copy(modoDePreparo = valor) } },
                        dica = "Um passo por linha",
                        apoio = "Até 50 passos, um por linha. Inicie com [CRÍTICO] para destacar um ponto crítico na produção.",
                        erro = erro("modoDePreparo"),
                        linhas = 5
                    )
                    CampoDeFormulario(
                        rotulo = "Utensílios",
                        valor = atual.utensilios,
                        aoMudar = { valor -> atualizar { it.copy(utensilios = valor) } },
                        dica = "Panela, balança, liquidificador",
                        apoio = "Opcional. Separe por vírgula ou por linha.",
                        erro = erro("utensilios"),
                        linhas = 2
                    )
                }
            }
            if (preview != null) {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio3)).background(cores.acentoFundo).padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text("Prévia calculada", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                        // Custos em mono: são os números que se comparam.
                        Text(buildAnnotatedString {
                            append("Custo total ")
                            withStyle(SpanStyle(fontFamily = Monoespacada, fontWeight = FontWeight.SemiBold)) { append(preview.custoTotal.formatado()) }
                            append(" · ")
                            withStyle(SpanStyle(fontFamily = Monoespacada, fontWeight = FontWeight.SemiBold)) { append(preview.custoPorPorcao.formatado()) }
                            append(" por porção")
                        }, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                        Text("Composição e alergênicos serão calculados dos ingredientes selecionados.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    }
                }
            }
            mensagem?.let { item(span = { GridItemSpan(maxLineSpan) }) { AvisoDeFormulario(it) } }
            item { Spacer(Modifier.height(Medidas.espacoCurto)) }
        }

        Column(Modifier.align(Alignment.End).widthIn(max = 420.dp).fillMaxWidth().padding(Medidas.margem)) {
            BotaoPrimario(if (salvando) "Salvando…" else "Salvar ficha", habilitado = !salvando && !formulario.salva, emAndamento = salvando) {
                sessao?.let { modelo.salvar(mapaDeInsumos, it) }
            }
        }
    }
}

@Composable
private fun BlocoDeIngrediente(
    indice: Int,
    linha: RascunhoDeIngrediente,
    insumos: List<Insumo>,
    erro: (String) -> String?,
    aoMudar: ((RascunhoDeIngrediente) -> RascunhoDeIngrediente) -> Unit,
    aoRemover: (() -> Unit)?
) {
    val cores = LocalCores.current
    Column(
        // Cartão do padrão: raio 24, borda `linha`, padding de 20.
        Modifier.fillMaxWidth().animateContentSize().clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel).border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3)).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(Medidas.espaco)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Ingrediente ${indice + 1}", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, color = cores.tinta)
            if (aoRemover != null) AcaoDeTexto("Remover", cores.critico, aoRemover)
        }
        SeletorDeRegistro(
            rotulo = "Insumo",
            selecionado = insumos.firstOrNull { it.id == linha.insumoId }?.let { it.id.valor to "${it.nome} · ${it.preco.rotulo()}" },
            opcoes = insumos.map { it.id.valor to "${it.nome} · ${it.preco.rotulo()}" },
            aoEscolher = { valor -> aoMudar { it.copy(insumoId = valor?.let(::Id)) } },
            textoVazio = "Escolha um insumo"
        )
        erro("ingrediente:$indice:insumo")?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
        Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
            CampoDeFormulario(
                rotulo = "Quantidade bruta",
                valor = linha.quantidade,
                aoMudar = { valor -> aoMudar { it.copy(quantidade = valor) } },
                modifier = Modifier.weight(1f),
                dica = "500",
                teclado = KeyboardType.Decimal,
                erro = erro("ingrediente:$indice:quantidade")
            )
            CampoDeFormulario(
                rotulo = "Fator de correção",
                valor = linha.fatorDeCorrecao,
                aoMudar = { valor -> aoMudar { it.copy(fatorDeCorrecao = valor) } },
                modifier = Modifier.weight(1f),
                dica = "1",
                apoio = "1 = sem perda",
                teclado = KeyboardType.Decimal,
                erro = erro("ingrediente:$indice:fator")
            )
        }
        RotuloDeCampo("Unidade da receita")
        SeletorDeOpcoes(
            opcoes = UnidadeDeMedida.entries,
            escolhida = linha.unidade,
            rotulo = { it.sigla },
            aoEscolher = { valor -> aoMudar { it.copy(unidade = valor) } }
        )
        erro("ingrediente:$indice:unidade")?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
        CampoDeFormulario(
            rotulo = "Observação do ingrediente",
            valor = linha.observacao,
            aoMudar = { valor -> aoMudar { it.copy(observacao = valor) } },
            dica = "Opcional",
            erro = erro("ingrediente:$indice:observacao")
        )
    }
}

@Composable
private fun SeletorDeRegistro(
    rotulo: String,
    selecionado: Pair<String, String>?,
    opcoes: List<Pair<String, String>>,
    aoEscolher: (String?) -> Unit,
    textoVazio: String,
    opcaoVazia: String? = null
) {
    val cores = LocalCores.current
    var expandido by remember(selecionado?.first, opcoes.size) { mutableStateOf(false) }
    val rotacao by animateFloatAsState(if (expandido) 90f else 0f, label = "lista de registros")
    Column {
        RotuloDeCampo(rotulo)
        Spacer(Modifier.height(6.dp))
        Box {
            Row(
                Modifier.caixaDeEscolha(cores) { expandido = true },
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(selecionado?.second ?: textoVazio, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = if (selecionado == null) cores.tinta3 else cores.tinta)
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = cores.tinta3, modifier = Modifier.rotate(rotacao))
            }
            DropdownMenu(expanded = expandido, onDismissRequest = { expandido = false }) {
                if (opcaoVazia != null) {
                    DropdownMenuItem(
                        text = { Text(opcaoVazia) },
                        onClick = { expandido = false; aoEscolher(null) }
                    )
                }
                opcoes.forEach { (id, nome) ->
                    DropdownMenuItem(
                        text = { Text(nome, maxLines = 2) },
                        onClick = { expandido = false; aoEscolher(id) }
                    )
                }
            }
        }
    }
}
