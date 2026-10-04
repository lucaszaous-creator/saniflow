package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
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
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.ResumoDeArea
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch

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
    val escopo = rememberCoroutineScope()
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val unidade = sessao?.unidadeAtual
    val insumos by remember(unidade) {
        unidade?.let { app.repositorioDeCadastro.insumos(it) } ?: flowOf(emptyList())
    }.collectAsState(initial = emptyList())
    val produtos by remember(unidade) {
        unidade?.let { app.repositorioDeCadastro.produtos(it) } ?: flowOf(emptyList())
    }.collectAsState(initial = emptyList())
    var rascunho by remember { mutableStateOf<RascunhoDeFichaTecnica?>(null) }
    var erros by remember { mutableStateOf(emptyList<ErroDeFichaTecnica>()) }
    var mensagem by remember { mutableStateOf<String?>(null) }
    var salvando by remember { mutableStateOf(false) }
    var falhaAoCarregarOrigem by remember { mutableStateOf(false) }

    LaunchedEffect(unidade, fichaOrigemId) {
        if (unidade != null) {
            rascunho = if (fichaOrigemId == null) {
                RascunhoDeFichaTecnica.novo(unidade)
            } else {
                app.repositorioDeCadastro.fichas(unidade).first()
                    .firstOrNull { it.id == fichaOrigemId }
                    ?.let(RascunhoDeFichaTecnica::novaVersao)
            }
            falhaAoCarregarOrigem = fichaOrigemId != null && rascunho == null
        }
    }

    val atual = rascunho
    val podeEditar = sessao?.perfil?.veCusto == true
    fun erro(campo: String) = erros.firstOrNull { it.campo == campo }?.mensagem
    fun atualizar(transformar: (RascunhoDeFichaTecnica) -> RascunhoDeFichaTecnica) {
        atual?.let { rascunho = transformar(it) }
        erros = emptyList()
        mensagem = null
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

    Column(
        Modifier
            .fillMaxSize()
            .background(cores.papel2)
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) {
        CabecalhoDeTela(
            titulo = if (fichaOrigemId == null) "Nova ficha técnica" else "Nova versão da ficha",
            subtitulo = if (fichaOrigemId == null) "Crie uma receita versionada para a unidade" else "A versão anterior continua disponível para consulta",
            aoVoltar = aoVoltar
        )
        if (atual == null) {
            EstadoVazio(
                titulo = if (falhaAoCarregarOrigem) "Ficha indisponível" else "Carregando",
                detalhe = if (falhaAoCarregarOrigem) "Atualize a lista de fichas e tente novamente." else "Preparando os dados da unidade."
            )
            return@Column
        }
        if (!podeEditar) {
            EstadoVazio(titulo = "Acesso técnico restrito", detalhe = "Somente a responsável técnica ou a nutricionista pode criar fichas técnicas.")
            return@Column
        }
        if (insumos.isEmpty()) {
            EstadoVazio(
                titulo = "Cadastre os insumos primeiro",
                detalhe = "A ficha usa os dados de preço, composição e alergênicos dos insumos para calcular custo e rótulo.",
                acao = { BotaoPrimario("Gerenciar insumos", aoTocar = aoGerenciarInsumos) }
            )
            return@Column
        }

        LazyColumn(
            Modifier.weight(1f).padding(horizontal = Medidas.margem),
            verticalArrangement = Arrangement.spacedBy(Medidas.espaco)
        ) {
            item { ResumoDeArea("Monte a ficha por etapas", "Identifique a receita, escolha os ingredientes e confirme o rendimento antes de salvar.") }
            item {
                CampoDeFormulario(
                    rotulo = "Nome da ficha",
                    valor = atual.nome,
                    aoMudar = { valor -> atualizar { it.copy(nome = valor) } },
                    dica = "Sopa de legumes",
                    erro = erro("nome"),
                    acaoDoTeclado = ImeAction.Next
                )
            }
            item {
                CampoDeFormulario(
                    rotulo = "Tipo de preparação",
                    valor = atual.tipo,
                    aoMudar = { valor -> atualizar { it.copy(tipo = valor) } },
                    dica = "Acompanhamento",
                    apoio = "Opcional.",
                    erro = erro("tipo")
                )
            }
            item {
                SeletorDeRegistro(
                    rotulo = "Produto relacionado · opcional",
                    selecionado = produtos.firstOrNull { it.id == atual.produtoId }?.let { it.id.valor to it.nome },
                    opcoes = produtos.map { it.id.valor to it.nome },
                    aoEscolher = { valor -> atualizar { it.copy(produtoId = valor?.let(::Id)) } },
                    textoVazio = "Sem produto vinculado",
                    opcaoVazia = "Remover vínculo com produto"
                )
            }
            item {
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
            }
            item {
                Text("Unidade do rendimento", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                Spacer(Modifier.height(Medidas.espacoCurto))
                SeletorDeOpcoes(
                    opcoes = UnidadeDeMedida.entries,
                    escolhida = atual.unidadeDoRendimento,
                    rotulo = { it.sigla },
                    aoEscolher = { valor -> atualizar { it.copy(unidadeDoRendimento = valor) } }
                )
            }
            item {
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
            }
            item {
                Text("Conservação após preparo", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                Spacer(Modifier.height(Medidas.espacoCurto))
                SeletorDeOpcoes(
                    opcoes = Conservacao.entries,
                    escolhida = atual.conservacao,
                    rotulo = { it.rotulo },
                    aoEscolher = { valor -> atualizar { it.copy(conservacao = valor) } }
                )
            }
            item {
                Regua()
                Text("Ingredientes", style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                Text(
                    "Informe a quantidade bruta retirada do estoque. O fator de correção converte o peso bruto no peso comestível.",
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3
                )
                erro("ingredientes")?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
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
            item {
                BotaoSecundario("Adicionar ingrediente") {
                    atualizar { it.copy(ingredientes = it.ingredientes + RascunhoDeIngrediente()) }
                }
            }
            item {
                CampoDeFormulario(
                    rotulo = "Modo de preparo",
                    valor = atual.modoDePreparo,
                    aoMudar = { valor -> atualizar { it.copy(modoDePreparo = valor) } },
                    dica = "Um passo por linha",
                    apoio = "Até 50 passos, um por linha. Inicie com [CRÍTICO] para destacar um ponto crítico na produção.",
                    erro = erro("modoDePreparo"),
                    linhas = 5
                )
            }
            item {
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
            if (preview != null) {
                item {
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio2)).background(cores.acentoFundo).padding(Medidas.espaco),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text("Prévia calculada", style = MaterialTheme.typography.titleSmall, color = cores.tinta)
                        Text("Custo total ${preview.custoTotal.formatado()} · ${preview.custoPorPorcao.formatado()} por porção", style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                        Text("Composição e alergênicos serão calculados dos ingredientes selecionados.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    }
                }
            }
            mensagem?.let { item { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) } }
            item { Spacer(Modifier.height(Medidas.espacoCurto)) }
        }

        Column(Modifier.padding(Medidas.margem)) {
            BotaoPrimario("Salvar ficha", habilitado = !salvando) {
                val validacao = ValidacaoDeFichaTecnica.validar(atual, mapaDeInsumos)
                if (validacao.isNotEmpty()) {
                    erros = validacao
                    return@BotaoPrimario
                }
                val estado = sessao ?: return@BotaoPrimario
                salvando = true
                mensagem = null
                escopo.launch {
                    val resultado = try {
                        app.repositorioDeCadastro.salvarFicha(atual, estado.autoria(), estado.perfil)
                    } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                        throw cancelamento
                    } catch (erro: Exception) {
                        mensagem = "Não foi possível salvar a ficha. Seus dados continuam no formulário; tente novamente."
                        return@launch
                    } finally {
                        salvando = false
                    }
                    when (resultado) {
                        is RepositorioDeCadastro.ResultadoDaFicha.Salva -> {
                            TrabalhoDeSincronizacao.agora(contexto)
                            aoSalvar()
                        }
                        RepositorioDeCadastro.ResultadoDaFicha.SemPermissao -> mensagem = "Seu perfil não pode criar fichas técnicas."
                        is RepositorioDeCadastro.ResultadoDaFicha.Invalida -> mensagem = resultado.mensagens.joinToString(" ")
                    }
                }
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
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio2)).background(cores.papel2).padding(Medidas.espaco),
        verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Ingrediente ${indice + 1}", Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = cores.tinta)
            if (aoRemover != null) Text("Remover", Modifier.clickable(onClick = aoRemover).padding(8.dp), style = MaterialTheme.typography.labelMedium, color = cores.critico)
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
        Text("Unidade da receita", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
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
    Column {
        Text(rotulo, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        Spacer(Modifier.height(6.dp))
        Box {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio2)).background(cores.papel)
                    .clickable { expandido = true }.padding(horizontal = 12.dp, vertical = 14.dp)
            ) {
                Text(selecionado?.second ?: textoVazio, style = MaterialTheme.typography.bodyMedium, color = if (selecionado == null) cores.tinta4 else cores.tinta)
                if (selecionado != null && selecionado.second.length > 45) {
                    Text("Toque para alterar", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                }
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
