package br.com.saniflow.telas

import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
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
import br.com.saniflow.design.ResumoDeArea
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch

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

    Column(
        Modifier
            .fillMaxSize()
            .background(cores.papel2)
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) {
        CabecalhoDeTela(
            titulo = "Insumos",
            subtitulo = "Custos, composição nutricional e alergênicos",
            aoVoltar = aoVoltar
        )
        if (!podeEditar) {
            EstadoVazio(
                titulo = "Acesso técnico restrito",
                detalhe = "Custos e dados nutricionais ficam disponíveis para a responsável técnica e a nutricionista."
            )
            return@Column
        }
        if (insumos.isEmpty()) {
            EstadoVazio(
                titulo = "Nenhum insumo cadastrado",
                detalhe = "Cadastre os ingredientes e os dados do fornecedor para alimentar custos e rótulos.",
                acao = { BotaoPrimario("Novo insumo", aoTocar = aoNovo) }
            )
            return@Column
        }

        LazyColumn(Modifier.weight(1f)) {
            item { ResumoDeArea("Ingredientes que alimentam suas fichas", "Mantenha preços, composição e alergênicos atualizados para calcular as receitas.") }
            items(insumos, key = { it.id.valor }) { insumo ->
                LinhaDeLista(
                    titulo = insumo.nome,
                    detalhe = "${insumo.preco.rotulo()} · densidade ${insumo.densidade}",
                    selo = {
                        Selo(
                            texto = if (insumo.alergenicos.isEmpty() && insumo.podeConter.isEmpty()) "Sem alertas" else "Alergênicos",
                            tom = if (insumo.alergenicos.isEmpty() && insumo.podeConter.isEmpty()) TomDeSelo.NEUTRO else TomDeSelo.ATENCAO
                        )
                    },
                    aoTocar = { aoEditar(insumo.id) }
                )
                Regua()
            }
            item { Spacer(Modifier.height(Medidas.espacoLongo)) }
        }
        Column(Modifier.padding(Medidas.margem)) {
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
    var salvando by remember { mutableStateOf(false) }
    var mensagem by remember { mutableStateOf<String?>(null) }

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

    Column(
        Modifier
            .fillMaxSize()
            .background(cores.papel2)
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) {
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
            return@Column
        }
        if (!podeEditar) {
            EstadoVazio(
                titulo = "Acesso técnico restrito",
                detalhe = "Custos e dados nutricionais ficam disponíveis para a responsável técnica e a nutricionista."
            )
            return@Column
        }

        LazyColumn(
            Modifier.weight(1f).padding(horizontal = Medidas.margem),
            verticalArrangement = Arrangement.spacedBy(Medidas.espaco)
        ) {
            item { ResumoDeArea("Identificação e dados do fornecedor", "Preencha os campos conforme o rótulo ou o laudo do ingrediente. Os erros aparecem junto ao campo.") }
            item {
                CampoDeFormulario(
                    rotulo = "Nome do insumo",
                    valor = atual.nome,
                    aoMudar = { valor -> atualizar { r -> r.copy(nome = valor) } },
                    dica = "Farinha de trigo",
                    apoio = "Como aparece na ficha técnica.",
                    erro = erro("nome"),
                    acaoDoTeclado = ImeAction.Next
                )
            }
            item {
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
            item {
                Text("Unidade e densidade", style = MaterialTheme.typography.titleSmall, color = cores.tinta)
                Spacer(Modifier.height(Medidas.espacoCurto))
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
            item {
                Regua()
                Spacer(Modifier.height(Medidas.espacoCurto))
                Text("Composição por 100 g ou 100 ml", style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                Text(
                    "Copie os valores declarados no rótulo ou laudo. Informe 0 somente quando o valor declarado for zero.",
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3
                )
                Spacer(Modifier.height(Medidas.espaco))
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
            item {
                Regua()
                Spacer(Modifier.height(Medidas.espacoCurto))
                Text("Alergênicos", style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                Text("Marque se contém ou se pode conter. Um mesmo item não pode estar nas duas listas.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                erro("alergenicos")?.let { Text(it, color = cores.critico, style = MaterialTheme.typography.bodySmall) }
                Spacer(Modifier.height(Medidas.espacoCurto))
                Alergenico.values().forEach { alergeno ->
                    Row(
                        Modifier.fillMaxWidth().padding(vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(alergeno.rotulo.replaceFirstChar { it.uppercase() }, Modifier.weight(1f), style = MaterialTheme.typography.bodySmall, color = cores.tinta)
                        Text("Contém", style = MaterialTheme.typography.labelSmall, color = cores.tinta3)
                        Checkbox(
                            checked = alergeno in atual.alergenicos,
                            onCheckedChange = { checked -> atualizar { r -> r.copy(alergenicos = if (checked) r.alergenicos + alergeno else r.alergenicos - alergeno) } }
                        )
                        Text("Pode", style = MaterialTheme.typography.labelSmall, color = cores.tinta3)
                        Checkbox(
                            checked = alergeno in atual.podeConter,
                            onCheckedChange = { checked -> atualizar { r -> r.copy(podeConter = if (checked) r.podeConter + alergeno else r.podeConter - alergeno) } }
                        )
                    }
                    Regua()
                }
            }
            item {
                Regua()
                Spacer(Modifier.height(Medidas.espacoCurto))
                Text("Origem dos dados", style = MaterialTheme.typography.titleSmall, color = cores.tinta)
                Spacer(Modifier.height(Medidas.espacoCurto))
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
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio2)).clickable { atualizar { it.copy(transgenico = !it.transgenico) } }.padding(vertical = Medidas.espaco),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Ingrediente transgênico", style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                        Text("Use a informação declarada pelo fornecedor.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    }
                    Switch(checked = atual.transgenico, onCheckedChange = { atualizar { r -> r.copy(transgenico = it) } })
                }
            }
            mensagem?.let { item { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) } }
            item { Spacer(Modifier.height(Medidas.espacoCurto)) }
        }
        Column(Modifier.padding(Medidas.margem)) {
            BotaoPrimario("Salvar insumo", habilitado = !salvando) {
                val validacao = ValidacaoDeInsumo.validar(atual)
                if (validacao.isNotEmpty()) {
                    erros = validacao
                    return@BotaoPrimario
                }
                val estado = sessao ?: return@BotaoPrimario
                salvando = true
                mensagem = null
                escopo.launch {
                    val resultado = app.repositorioDeCadastro.salvarInsumo(atual, estado.autoria(), estado.perfil)
                    salvando = false
                    when (resultado) {
                        is RepositorioDeCadastro.ResultadoDoInsumo.Salvo -> {
                            TrabalhoDeSincronizacao.agora(contexto)
                            aoSalvar()
                        }
                        RepositorioDeCadastro.ResultadoDoInsumo.SemPermissao -> mensagem = "Seu perfil não pode alterar insumos."
                        is RepositorioDeCadastro.ResultadoDoInsumo.Invalido -> mensagem = resultado.mensagens.joinToString(" ")
                    }
                }
            }
        }
    }
}
