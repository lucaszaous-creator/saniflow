package br.com.saniflow.telas

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.cadastro.ErroDeInsumo
import br.com.saniflow.core.cadastro.RascunhoDeInsumo
import br.com.saniflow.core.cadastro.ValidacaoDeInsumo
import br.com.saniflow.core.ficha.Alergenico
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.ficha.OrigemDaComposicao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.UnidadeDeMedida
import br.com.saniflow.dados.repositorio.RepositorioDeCadastro
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import br.com.saniflow.design.BotaoSecundario
import kotlinx.coroutines.launch
import kotlinx.coroutines.CancellationException

@Composable
fun TelaInsumos(
    aoNovo: () -> Unit,
    aoEditar: (Id) -> Unit,
    aoVoltar: () -> Unit
) {
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    val cores = LocalCores.current
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val unidade = sessao?.unidadeAtual
    val podeEditar = sessao?.perfil?.veCusto == true
    val insumos by remember(unidade) {
        unidade?.let { app.repositorioDeCadastro.insumos(it) } ?: flowOf(emptyList())
    }.collectAsState(initial = emptyList())
    val arquivados by remember(unidade) {
        unidade?.let { app.repositorioDeCadastro.insumosArquivados(it) } ?: flowOf(emptySet())
    }.collectAsState(initial = emptySet())

    var busca by remember(unidade) { mutableStateOf("") }
    val visiveis = insumos.filter { it.nome.contains(busca, ignoreCase = true) }

    AreaResponsiva {
        val colunas = colunasDaArea()
        CabecalhoDeTela(
            titulo = "Insumos",
            subtitulo = "Custos, composição nutricional e alergênicos",
            aoVoltar = aoVoltar
        )
        if (!podeEditar) {
            EstadoDaArea(
                titulo = "Acesso técnico restrito",
                detalhe = "Custos e dados nutricionais ficam disponíveis para a responsável técnica e a nutricionista."
            )
            return@AreaResponsiva
        }
        if (insumos.isEmpty()) {
            EstadoDaArea(
                titulo = "Nenhum insumo cadastrado",
                detalhe = "Cadastre os ingredientes e os dados do fornecedor para alimentar custos e rótulos.",
                acao = { BotaoPrimario("Novo insumo", aoTocar = aoNovo) }
            )
            return@AreaResponsiva
        }

        BuscaDaArea(busca, "Buscar insumo") { busca = it }
        LazyColumn(Modifier.weight(1f)) {
            item { SecaoDaArea("${visiveis.size} ingredientes", detalhe = "Preço e composição das fichas") }
            if (visiveis.isEmpty()) item { EstadoDaArea("Nenhum resultado", "Tente outro nome na busca.") }
            registrosEmColunas(visiveis, colunas, key = { it.id.valor }) { insumo ->
                CartaoDeRegistro(
                    titulo = insumo.nome,
                    detalhe = insumo.preco.rotulo(),
                    icone = IconeDaArea.INSUMO,
                    selo = {
                        if (insumo.id in arquivados) Selo("Arquivado", TomDeSelo.NEUTRO) else Selo(
                            texto = if (insumo.alergenicos.isEmpty() && insumo.podeConter.isEmpty()) "Sem alertas" else "Alergênicos",
                            tom = if (insumo.alergenicos.isEmpty() && insumo.podeConter.isEmpty()) TomDeSelo.NEUTRO else TomDeSelo.ATENCAO
                        )
                    },
                    aoTocar = { aoEditar(insumo.id) }
                )
            }
            item { Spacer(Modifier.height(Medidas.espacoLongo)) }
        }
        Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(Medidas.margem)) {
            BotaoPrimario("Novo insumo", aoTocar = aoNovo)
        }
    }
}

@Composable
fun TelaInsumo(
    insumoId: Id?,
    aoSalvar: () -> Unit,
    aoVoltar: () -> Unit
) {
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    val sessao by app.sessao.estado.collectAsState(initial = null)
    var rascunho by remember { mutableStateOf<RascunhoDeInsumo?>(null) }
    var erros by remember { mutableStateOf(emptyList<ErroDeInsumo>()) }
    var mostrandoAlergenicos by remember(insumoId) { mutableStateOf(false) }
    var salvando by remember { mutableStateOf(false) }
    var mensagem by remember { mutableStateOf<String?>(null) }
    val arquivados by remember(sessao?.unidadeAtual) {
        sessao?.unidadeAtual?.let { app.repositorioDeCadastro.insumosArquivados(it) } ?: flowOf(emptySet())
    }.collectAsState(initial = emptySet())

    LaunchedEffect(insumoId, sessao?.unidadeAtual) {
        val unidade = sessao?.unidadeAtual ?: return@LaunchedEffect
        rascunho = if (insumoId == null) {
            RascunhoDeInsumo.novo(unidade)
        } else {
            app.repositorioDeCadastro.insumos(unidade).first()
                .firstOrNull { it.id == insumoId }
                ?.let { RascunhoDeInsumo.de(it, unidade) }
        }
    }

    val atual = rascunho
    val podeEditar = sessao?.perfil?.veCusto == true
    fun erro(campo: String) = erros.firstOrNull { it.campo == campo }?.mensagem
    fun atualizar(transformar: (RascunhoDeInsumo) -> RascunhoDeInsumo) {
        atual?.let { rascunho = transformar(it) }
        erros = emptyList()
        mensagem = null
    }

    AreaResponsiva(larguraMaxima = 760.dp) {
        CabecalhoDeTela(
            titulo = if (insumoId == null) "Novo insumo" else "Editar insumo",
            subtitulo = "Use os dados do rótulo ou do laudo do fornecedor",
            aoVoltar = aoVoltar
        )
        if (atual == null) {
            EstadoVazio(
                titulo = if (insumoId == null) "Carregando" else "Insumo indisponível",
                detalhe = if (insumoId == null) "Preparando o cadastro da unidade." else "Atualize a lista de insumos e abra o cadastro novamente."
            )
            return@AreaResponsiva
        }
        if (!podeEditar) {
            EstadoVazio(
                titulo = "Acesso técnico restrito",
                detalhe = "Custos e dados nutricionais ficam disponíveis para a responsável técnica e a nutricionista."
            )
            return@AreaResponsiva
        }

        LazyColumn(
            Modifier.weight(1f).padding(horizontal = Medidas.margem),
            verticalArrangement = Arrangement.spacedBy(Medidas.espaco)
        ) {
            item {
                SecaoDeFormulario("Identificação e compra", detalhe = "Use o preço e a quantidade da mesma compra.") {
                CampoDeFormulario(
                    rotulo = "Nome do insumo",
                    valor = atual.nome,
                    aoMudar = { valor -> atualizar { r -> r.copy(nome = valor) } },
                    dica = "Farinha de trigo",
                    apoio = "Como aparece na ficha técnica.",
                    erro = erro("nome"),
                    acaoDoTeclado = ImeAction.Next
                )
                Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                    CampoDeFormulario(
                        rotulo = "Preço de compra (R$)",
                        valor = atual.precoEmReais,
                        aoMudar = { atualizar { r -> r.copy(precoEmReais = it) } },
                        modifier = Modifier.weight(1f),
                        dica = "12,90",
                        teclado = KeyboardType.Decimal,
                        erro = erro("precoEmReais")
                    )
                    CampoDeFormulario(
                        rotulo = "Quantidade comprada",
                        valor = atual.quantidadeDeCompra,
                        aoMudar = { atualizar { r -> r.copy(quantidadeDeCompra = it) } },
                        modifier = Modifier.weight(1f),
                        dica = "1",
                        teclado = KeyboardType.Decimal,
                        erro = erro("quantidadeDeCompra")
                    )
                }
                }
            }
            item {
                SecaoDeFormulario("Medidas", detalhe = "Unidade da compra e conversão para a receita.") {
                SeletorDeOpcoes(
                    opcoes = UnidadeDeMedida.entries,
                    escolhida = atual.unidadeDeCompra,
                    rotulo = { it.sigla },
                    aoEscolher = { atualizar { r -> r.copy(unidadeDeCompra = it) } }
                )
                Spacer(Modifier.height(Medidas.espacoCurto))
                CampoDeFormulario(
                    rotulo = "Densidade (g/ml)",
                    valor = atual.densidade,
                    aoMudar = { atualizar { r -> r.copy(densidade = it) } },
                    dica = "1",
                    apoio = "Usada para converter medidas de volume e massa; para contagem, mantenha 1.",
                    erro = erro("densidade"),
                    teclado = KeyboardType.Decimal
                )
                }
            }
            item {
                SecaoDeFormulario("Composição por 100 g ou 100 ml",
                    detalhe = "Copie o rótulo ou laudo. Use zero somente quando declarado.") {
                RascunhoDeInsumo.CAMPOS_NUTRICIONAIS.chunked(2).forEach { par ->
                    Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                        par.forEach { (chave, rotulo) ->
                            CampoDeFormulario(
                                rotulo = rotulo,
                                valor = atual.composicao[chave].orEmpty(),
                                aoMudar = { valor -> atualizar { r -> r.copy(composicao = r.composicao + (chave to valor)) } },
                                modifier = Modifier.weight(1f),
                                dica = "0",
                                teclado = KeyboardType.Decimal,
                                erro = erro("nutricao:$chave")
                            )
                        }
                        if (par.size == 1) Spacer(Modifier.weight(1f))
                    }
                    Spacer(Modifier.height(Medidas.espacoCurto))
                }
                }
            }
            item {
                SecaoDeFormulario("Alergênicos", modifier = Modifier.animateContentSize(),
                    detalhe = "Selecione uma declaração por ingrediente.") {
                Text("${atual.alergenicos.size} contém · ${atual.podeConter.size} pode conter",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                TextButton(onClick = { mostrandoAlergenicos = !mostrandoAlergenicos }) {
                    Text(if (mostrandoAlergenicos) "Recolher alergênicos" else "Conferir alergênicos")
                }
                erro("alergenicos")?.let { Text(it, color = cores.critico, style = MaterialTheme.typography.bodySmall) }
                AnimatedVisibility(mostrandoAlergenicos || erro("alergenicos") != null) {
                    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Alergenico.entries.forEach { alergeno ->
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(alergeno.rotulo.replaceFirstChar { it.uppercase() }, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                            SeletorDeOpcoes(opcoes = listOf("Não marcado", "Contém", "Pode conter"),
                                modifier = Modifier.semantics { contentDescription = "Declaração sobre ${alergeno.rotulo}" },
                                escolhida = when { alergeno in atual.alergenicos -> "Contém"; alergeno in atual.podeConter -> "Pode conter"; else -> "Não marcado" },
                                rotulo = { it }, aoEscolher = { escolha -> atualizar { r ->
                                    r.copy(alergenicos = if (escolha == "Contém") r.alergenicos + alergeno else r.alergenicos - alergeno,
                                        podeConter = if (escolha == "Pode conter") r.podeConter + alergeno else r.podeConter - alergeno)
                                } })
                        }
                    }
                    }
                }
                }
            }
            item {
                SecaoDeFormulario("Fonte e referência", detalhe = "Identifique a origem da composição informada.") {
                SeletorDeOpcoes(
                    opcoes = OrigemDaComposicao.entries,
                    escolhida = atual.origem,
                    rotulo = {
                        when (it) {
                            OrigemDaComposicao.TABELA_PUBLICA -> "Tabela"
                            OrigemDaComposicao.ROTULO_DO_FORNECEDOR -> "Rótulo"
                            OrigemDaComposicao.LAUDO_PROPRIO -> "Laudo"
                            OrigemDaComposicao.ESTIMADA -> "Estimada"
                        }
                    },
                    aoEscolher = { atualizar { r -> r.copy(origem = it) } }
                )
                Text(atual.origem.rotulo, Modifier.padding(top = 6.dp), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                Spacer(Modifier.height(Medidas.espaco))
                CampoDeFormulario(
                    rotulo = "Referência",
                    valor = atual.referencia,
                    aoMudar = { atualizar { r -> r.copy(referencia = it) } },
                    dica = "Marca, página ou número do laudo",
                    apoio = "Opcional, até 500 caracteres.",
                    erro = erro("referencia"),
                    linhas = 2
                )
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio2))
                        .toggleable(value = atual.transgenico, role = Role.Switch, onValueChange = { valor -> atualizar { it.copy(transgenico = valor) } })
                        .padding(vertical = Medidas.espaco),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Ingrediente transgênico", style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                        Text("Use a informação declarada pelo fornecedor.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    }
                    Switch(checked = atual.transgenico, onCheckedChange = null)
                }
                }
            }
            mensagem?.let { item { AvisoDeFormulario(it) } }
            item { Spacer(Modifier.height(Medidas.espacoCurto)) }
        }
        Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(Medidas.margem)) {
            if (insumoId != null) {
                // Arquivar tira o insumo das fichas novas; as fichas que já o usam continuam legíveis.
                val arquivado = insumoId in arquivados
                BotaoSecundario(if (arquivado) "Desarquivar insumo" else "Arquivar insumo", habilitado = !salvando) {
                    val estado = sessao ?: return@BotaoSecundario
                    salvando = true
                    escopo.launch {
                        try {
                            when (val resultado = app.repositorioDeCadastro.arquivarInsumo(insumoId, !arquivado, estado.autoria(), estado.perfil)) {
                                is RepositorioDeCadastro.ResultadoDoInsumo.Salvo -> {
                                    TrabalhoDeSincronizacao.agora(contexto)
                                    mensagem = if (arquivado) "Insumo desarquivado." else "Insumo arquivado. Ele não aparece mais na escolha de ingredientes."
                                }
                                RepositorioDeCadastro.ResultadoDoInsumo.SemPermissao -> mensagem = "Seu perfil não pode alterar insumos."
                                is RepositorioDeCadastro.ResultadoDoInsumo.Invalido -> mensagem = resultado.mensagens.joinToString(" ")
                            }
                        } catch (cancelamento: CancellationException) {
                            throw cancelamento
                        } catch (_: Exception) {
                            mensagem = "Não foi possível arquivar o insumo. Tente novamente."
                        } finally {
                            salvando = false
                        }
                    }
                }
                Spacer(Modifier.height(Medidas.espacoCurto))
            }
            BotaoPrimario("Salvar insumo", habilitado = !salvando, emAndamento = salvando) {
                val validacao = ValidacaoDeInsumo.validar(atual)
                if (validacao.isNotEmpty()) {
                    erros = validacao
                    return@BotaoPrimario
                }
                val estado = sessao ?: return@BotaoPrimario
                salvando = true
                mensagem = null
                escopo.launch {
                    try {
                    val resultado = app.repositorioDeCadastro.salvarInsumo(atual, estado.autoria(), estado.perfil)
                    when (resultado) {
                        is RepositorioDeCadastro.ResultadoDoInsumo.Salvo -> {
                            TrabalhoDeSincronizacao.agora(contexto)
                            android.widget.Toast.makeText(contexto, "Insumo salvo", android.widget.Toast.LENGTH_SHORT).show()
                            aoSalvar()
                        }
                        RepositorioDeCadastro.ResultadoDoInsumo.SemPermissao -> mensagem = "Seu perfil não pode alterar insumos."
                        is RepositorioDeCadastro.ResultadoDoInsumo.Invalido -> mensagem = resultado.mensagens.joinToString(" ")
                    }
                    } catch (cancelamento: CancellationException) {
                        throw cancelamento
                    } catch (_: Exception) {
                        mensagem = "Não foi possível salvar o insumo. Tente novamente."
                    } finally {
                        salvando = false
                    }
                }
            }
        }
    }
}
