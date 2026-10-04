package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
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
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.ficha.FichaCalculada
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.rotulagem.DeclaracaoDeAlergenicos
import br.com.saniflow.core.rotulagem.DeclaracaoFrontal
import br.com.saniflow.core.rotulagem.LinhaNutricional
import br.com.saniflow.core.rotulagem.TabelaNutricional
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import br.com.saniflow.core.ficha.FolhaDeProducao
import br.com.saniflow.core.rotulagem.ModeloDeTabela
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.design.ResumoDeArea
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CampoDeLeitura
import br.com.saniflow.design.CartaoDeMetrica
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn

/**
 * Lista de fichas técnicas da unidade.
 */
class ModeloDeFichas(aplicacao: SaniflowApp) : ViewModel() {

    @OptIn(ExperimentalCoroutinesApi::class)
    val fichas: StateFlow<List<FichaTecnica>> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            sessao.unidadeAtual
                ?.let { aplicacao.repositorioDeCadastro.fichas(it) }
                ?: flowOf(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())
}

@Composable
fun TelaFichas(
    aoAbrirFicha: (Id) -> Unit,
    aoCriarFicha: () -> Unit,
    aoGerenciarInsumos: () -> Unit,
    aoVoltar: () -> Unit
) {
    val modelo: ModeloDeFichas = lembrarModelo { ModeloDeFichas(it) }
    val fichas by modelo.fichas.collectAsStateWithLifecycle()
    val app = LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsStateWithLifecycle(initialValue = null)
    val podeGerenciarInsumos = sessao?.perfil?.veCusto == true

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Fichas técnicas",
            subtitulo = "Rendimento, porcionamento e custo por porção",
            aoVoltar = aoVoltar
        )

        if (fichas.isEmpty()) {
            EstadoVazio(
                titulo = "Nenhuma ficha nesta unidade",
                detalhe = "Crie uma ficha com os insumos da unidade para calcular custo, rendimento e informação nutricional.",
                modifier = Modifier.weight(1f),
                acao = if (podeGerenciarInsumos) {
                    {
                        Column(verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                            br.com.saniflow.design.BotaoPrimario("Nova ficha técnica", aoTocar = aoCriarFicha)
                            BotaoSecundario("Gerenciar insumos", aoTocar = aoGerenciarInsumos)
                        }
                    }
                } else null
            )
        } else {
            LazyColumn(Modifier.weight(1f)) {
            item { ResumoDeArea("Receitas organizadas e versionadas", "Consulte ingredientes, rendimento e custo por porção. Novas versões preservam o histórico.") }
                items(fichas, key = { it.id.valor }) { ficha ->
                    LinhaDeLista(
                        titulo = ficha.nome,
                        detalhe = "${ficha.porcoes} porções · ${ficha.rendimento.formatada()} · v${ficha.versao}",
                        aoTocar = { aoAbrirFicha(ficha.id) }
                    )
                    Regua()
                }
                item { Spacer(Modifier.height(96.dp)) }
            }
            if (podeGerenciarInsumos) {
                Column(Modifier.padding(Medidas.margem)) {
                    br.com.saniflow.design.BotaoPrimario("Nova ficha técnica", aoTocar = aoCriarFicha)
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    BotaoSecundario("Gerenciar insumos", aoTocar = aoGerenciarInsumos)
                }
            }
        }
    }
}

/**
 * Ficha técnica com custo e rótulo.
 *
 * A tabela nutricional e a declaração frontal não são campos guardados: são
 * calculadas da ficha toda vez que a tela abre. Mudou o preço de um insumo ou a
 * quantidade de um ingrediente, o custo por porção e o rótulo saem diferentes na
 * próxima abertura, sem ninguém recalcular nada à mão.
 */
class ModeloDeFicha(
    private val aplicacao: SaniflowApp,
    private val fichaId: Id
) : ViewModel() {

    @OptIn(ExperimentalCoroutinesApi::class)
    val ficha: StateFlow<FichaCalculada?> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            sessao.unidadeAtual
                ?.let { aplicacao.repositorioDeCadastro.fichaCalculada(fichaId, it) }
                ?: flowOf(null)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val mostraCusto: StateFlow<Boolean> = aplicacao.sessao.estado
        .map { it.perfil.veCusto }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)
}

@Composable
fun TelaFichaTecnica(
    fichaId: Id,
    aoCriarNovaVersao: () -> Unit,
    aoVoltar: () -> Unit
) {
    val modelo: ModeloDeFicha = lembrarModelo { ModeloDeFicha(it, fichaId) }
    val calculada by modelo.ficha.collectAsStateWithLifecycle()
    val mostraCusto by modelo.mostraCusto.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    val ficha = calculada ?: return

    /*
     * Duas escolhas de leitura, e nenhuma delas muda o dado: a ficha e a folha
     * saem do mesmo cálculo, a tabela vertical e a horizontal trazem os mesmos
     * números. Guardar em `remember` e não no modelo é de propósito — é
     * preferência de quem está olhando agora, não estado da preparação.
     */
    var modeloDaTabela by remember { mutableStateOf(ModeloDeTabela.VERTICAL) }
    var mostrandoFolha by remember { mutableStateOf(false) }

    val tabela = TabelaNutricional.de(ficha, modelo = modeloDaTabela)
    val frontal = DeclaracaoFrontal.avaliar(ficha)
    val alergenicos = DeclaracaoDeAlergenicos.de(ficha)

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = ficha.ficha.nome,
            subtitulo = "Versão ${ficha.ficha.versao} · ${ficha.ficha.tipo.orEmpty()}",
            aoVoltar = aoVoltar,
            acessorio = {
                if (mostraCusto) Selo(ficha.custoPorPorcao.formatado(), TomDeSelo.OK)
            }
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item { ResumoDeArea("Da receita à operação", "Consulte o rendimento, os ingredientes e os dados técnicos desta versão da ficha.") }
            // ── Cabeçalho da preparação ───────────────────────────────────
            item {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Medidas.margem),
                    horizontalArrangement = Arrangement.spacedBy(Medidas.espacoLongo)
                ) {
                    CartaoDeMetrica(
                        rotulo = "Porções",
                        valor = ficha.ficha.porcoes.toString(),
                        modifier = Modifier.weight(1f)
                    )
                    CartaoDeMetrica(
                        rotulo = "Rendimento",
                        valor = ficha.ficha.rendimento.formatada(),
                        modifier = Modifier.weight(1f)
                    )
                    ficha.ficha.tempoDePreparoEmMinutos?.let {
                        CampoDeLeitura("Preparo", "${it}min", mono = true)
                    }
                }
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Medidas.margem),
                    horizontalArrangement = Arrangement.spacedBy(Medidas.espacoLongo)
                ) {
                    CampoDeLeitura("Porção", ficha.ficha.pesoDaPorcao.formatada(), mono = true)
                    CampoDeLeitura(
                        "Fator de correção",
                        String.format(java.util.Locale.US, "%.2f", ficha.fatorDeCorrecaoMedio)
                            .replace('.', ','),
                        mono = true
                    )
                    ficha.ficha.validadeEmDias?.let {
                        CampoDeLeitura("Validade", "$it dias", mono = true)
                    }
                }
                Regua(forte = true)
            }

            item {
                Column(Modifier.padding(Medidas.margem, Medidas.espaco)) {
                    SeletorDeOpcoes(
                        opcoes = listOf(false, true),
                        escolhida = mostrandoFolha,
                        rotulo = { if (it) "Folha de produção" else "Ficha técnica" },
                        aoEscolher = { mostrandoFolha = it }
                    )
                }
            }

            if (mostrandoFolha) {
                item { FolhaDaCozinha(FolhaDeProducao.de(ficha)) }
                return@LazyColumn
            }

            // ── Ingredientes ──────────────────────────────────────────────
            item {
                RotuloMono("Ingredientes da preparação", Modifier.padding(Medidas.margem, Medidas.espaco))
            }

            items(ficha.linhas) { linha ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Medidas.margem, vertical = 10.dp)
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            linha.ingrediente.nome,
                            style = MaterialTheme.typography.titleMedium,
                            color = cores.tinta
                        )
                        Text(
                            buildString {
                                append(linha.ingrediente.quantidadeBruta.formatada())
                                if (linha.ingrediente.fatorDeCorrecao > 1.0) {
                                    append(" bruto · FC ")
                                    append(
                                        String.format(
                                            java.util.Locale.US, "%.2f",
                                            linha.ingrediente.fatorDeCorrecao
                                        ).replace('.', ',')
                                    )
                                }
                                if (mostraCusto) linha.insumo?.let {
                                    append(" · ")
                                    append(it.preco.rotulo())
                                }
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = cores.tinta3
                        )
                        if (linha.insumoAusente) {
                            Text(
                                "Insumo removido do cadastro — o custo desta linha não entra no total",
                                style = MaterialTheme.typography.labelSmall,
                                color = cores.critico
                            )
                        }
                    }
                    if (mostraCusto) {
                        Text(
                            linha.custo.formatado(),
                            style = MaterialTheme.typography.titleMedium.copy(fontFamily = Monoespacada),
                            color = cores.tinta
                        )
                    }
                }
                Regua()
            }

            if (mostraCusto) {
                item {
                    Column(Modifier.padding(Medidas.margem)) {
                        LinhaDeTotal("Custo total", ficha.custoTotal.formatado())
                        LinhaDeTotal("Custo por porção", ficha.custoPorPorcao.formatado(), destaque = true)
                        LinhaDeTotal("Preço sugerido", ficha.precoSugerido().formatado())
                        Text(
                            "Preço sugerido por índice de custo de 30%. O preço de venda é decisão " +
                                "comercial da operação.",
                            style = MaterialTheme.typography.labelSmall,
                            color = cores.tinta3
                        )
                    }
                    Regua(forte = true)
                }
            }

            // ── Modo de preparo ───────────────────────────────────────────
            if (ficha.ficha.modoDePreparo.isNotEmpty()) {
                item {
                    RotuloMono("Modo de preparo", Modifier.padding(Medidas.margem, Medidas.espaco))
                }
                items(ficha.ficha.modoDePreparo, key = { it.ordem }) { passo ->
                    Row(Modifier.padding(horizontal = Medidas.margem, vertical = 8.dp)) {
                        Text(
                            "${passo.ordem}.",
                            Modifier.padding(end = Medidas.espacoCurto),
                            style = MaterialTheme.typography.bodyMedium.copy(fontFamily = Monoespacada),
                            color = cores.tinta3
                        )
                        Column(Modifier.weight(1f)) {
                            Text(
                                passo.descricao,
                                style = MaterialTheme.typography.bodyMedium,
                                color = cores.tinta2
                            )
                            if (passo.pontoCritico) {
                                Text(
                                    "Ponto crítico de controle",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = cores.atencao
                                )
                            }
                        }
                    }
                }
                item { Regua(forte = true) }
            }

            // ── Rótulo ────────────────────────────────────────────────────
            item {
                RotuloMono("Informação nutricional", Modifier.padding(Medidas.margem, Medidas.espaco))
                Column(Modifier.padding(horizontal = Medidas.margem)) {
                    SeletorDeOpcoes(
                        opcoes = ModeloDeTabela.entries.toList(),
                        escolhida = modeloDaTabela,
                        rotulo = { it.rotulo },
                        aoEscolher = { modeloDaTabela = it }
                    )
                    Spacer(Modifier.height(Medidas.espaco))
                    Text(
                        tabela.cabecalhoDasPorcoes(),
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta2
                    )
                    Text(
                        tabela.cabecalhoDaPorcao(),
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta2
                    )
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    when (modeloDaTabela) {
                        ModeloDeTabela.VERTICAL -> {
                            CabecalhoDaTabela()
                            Regua()
                            tabela.linhas.forEach { linha ->
                                LinhaDaTabela(linha)
                            }
                        }
                        ModeloDeTabela.HORIZONTAL -> TabelaHorizontal(tabela.linhas)
                    }
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    Text(
                        tabela.notaDeRodape,
                        style = MaterialTheme.typography.labelSmall,
                        color = cores.tinta3
                    )
                    Text(
                        "Valores diários: ${tabela.valoresDiarios.versao}",
                        style = MaterialTheme.typography.labelSmall,
                        color = cores.tinta3
                    )
                }
            }

            // ── Declaração frontal ────────────────────────────────────────
            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(Modifier.padding(horizontal = Medidas.margem)) {
                    RotuloMono("Declaração frontal")
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    Text(
                        frontal.resumo(),
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta2
                    )
                    Spacer(Modifier.height(Medidas.espacoCurto))

                    if (frontal.temSelo) {
                        frontal.selos.forEach { selo ->
                            Box(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(bottom = 6.dp)
                                    .clip(RoundedCornerShape(Medidas.raio1))
                                    .background(cores.tinta)
                                    .padding(vertical = 10.dp),
                            ) {
                                Text(
                                    selo.texto,
                                    Modifier.fillMaxWidth(),
                                    style = MaterialTheme.typography.labelLarge.copy(
                                        fontWeight = FontWeight.Bold
                                    ),
                                    color = cores.papel,
                                    textAlign = TextAlign.Center
                                )
                            }
                        }
                    } else {
                        Text(
                            "Nenhum nutriente atinge o limiar da RDC 429/2020 nesta preparação.",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta3
                        )
                    }

                    frontal.quaseNoLimite().takeIf { it.isNotEmpty() }?.let { quase ->
                        Spacer(Modifier.height(Medidas.espacoCurto))
                        Text(
                            "Perto do limiar: ${quase.joinToString { it.texto.lowercase() }}. " +
                                "Uma alteração pequena na receita coloca o selo na embalagem.",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.atencao
                        )
                    }
                }
            }

            // ── Alergênicos ───────────────────────────────────────────────
            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(Modifier.padding(horizontal = Medidas.margem)) {
                    RotuloMono("Alergênicos")
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    alergenicos.linhas().forEach {
                        Text(
                            it,
                            style = MaterialTheme.typography.bodyMedium.copy(
                                fontFamily = Monoespacada,
                                fontWeight = FontWeight.Medium
                            ),
                            color = cores.tinta
                        )
                    }
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    Text(
                        "Declaração montada a partir dos insumos, conforme a RDC 26/2015. " +
                            "A conferência final é do responsável técnico.",
                        style = MaterialTheme.typography.labelSmall,
                        color = cores.tinta3
                    )
                }
                Spacer(Modifier.height(96.dp))
            }

            if (mostraCusto) {
                item {
                    Column(Modifier.padding(horizontal = Medidas.margem)) {
                        BotaoPrimario("Criar nova versão", aoTocar = aoCriarNovaVersao)
                    }
                    Spacer(Modifier.height(Medidas.espacoLongo))
                }
            }
        }
    }
}

@Composable
private fun LinhaDeTotal(rotulo: String, valor: String, destaque: Boolean = false) {
    val cores = LocalCores.current
    Row(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            rotulo,
            style = MaterialTheme.typography.bodyMedium,
            color = if (destaque) cores.tinta else cores.tinta2
        )
        Text(
            valor,
            style = MaterialTheme.typography.titleMedium.copy(fontFamily = Monoespacada),
            color = if (destaque) cores.acento else cores.tinta
        )
    }
}

@Composable
private fun CabecalhoDaTabela() {
    val cores = LocalCores.current
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
        Spacer(Modifier.weight(2.2f))
        Text(
            "100 g",
            Modifier.weight(1f),
            maxLines = 1,
            style = MaterialTheme.typography.labelSmall,
            color = cores.tinta3,
            textAlign = TextAlign.End
        )
        Text(
            "Porção",
            Modifier.weight(1f),
            maxLines = 1,
            style = MaterialTheme.typography.labelSmall,
            color = cores.tinta3,
            textAlign = TextAlign.End
        )
        Text(
            "%VD*",
            Modifier.weight(0.8f),
            maxLines = 1,
            style = MaterialTheme.typography.labelSmall,
            color = cores.tinta3,
            textAlign = TextAlign.End
        )
    }
}

@Composable
private fun LinhaDaTabela(linha: LinhaNutricional) {
    val cores = LocalCores.current
    Row(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 5.dp)
    ) {
        Text(
            (if (linha.recuada) "   " else "") + linha.nutriente,
            Modifier.weight(2.2f),
            style = MaterialTheme.typography.bodySmall.copy(
                fontWeight = if (linha.destaque) FontWeight.SemiBold else FontWeight.Normal
            ),
            color = if (linha.recuada) cores.tinta2 else cores.tinta
        )
        Text(
            linha.textoPor100(),
            Modifier.weight(1f),
            maxLines = 1,
            style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada),
            color = cores.tinta2,
            textAlign = TextAlign.End
        )
        Text(
            linha.textoPorPorcao(),
            Modifier.weight(1f),
            maxLines = 1,
            style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada),
            color = cores.tinta,
            textAlign = TextAlign.End
        )
        Text(
            linha.textoPercentual(),
            Modifier.weight(0.8f),
            maxLines = 1,
            style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada),
            color = cores.tinta3,
            textAlign = TextAlign.End
        )
    }
}

/**
 * Tabela nutricional no modelo horizontal.
 *
 * A IN 75/2020 admite o modelo linear para embalagem pequena, onde a grade de
 * quatro colunas não cabe. É a mesma informação em texto corrido, com os
 * nutrientes separados por ponto e vírgula — e é exatamente por caber em pouca
 * largura que ela existe.
 */
@Composable
private fun TabelaHorizontal(linhas: List<LinhaNutricional>) {
    val cores = LocalCores.current
    val texto = linhas.joinToString("; ") { linha ->
        buildString {
            append(linha.nutriente.lowercase())
            append(' ')
            append(linha.textoPorPorcao())
            linha.percentualDiario?.let { append(" (").append(it).append("% VD)") }
        }
    }
    Column {
        Regua()
        Spacer(Modifier.height(Medidas.espacoCurto))
        Text(
            texto.replaceFirstChar { it.uppercase() } + ".",
            style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada),
            color = cores.tinta
        )
        Spacer(Modifier.height(Medidas.espacoCurto))
        Text(
            "Valores por porção. O modelo horizontal é permitido em embalagem cuja " +
                "área de rotulagem não comporta a tabela em grade.",
            style = MaterialTheme.typography.labelSmall,
            color = cores.tinta3
        )
    }
}

/**
 * A ficha como a cozinha usa.
 *
 * Sem custo, com peso bruto e com ponto crítico em destaque. A folha impressa
 * fica na bancada, onde qualquer pessoa lê — preço de insumo não é informação de
 * quem cozinha, e peso líquido não é o que se separa do estoque.
 */
@Composable
private fun FolhaDaCozinha(folha: FolhaDeProducao) {
    val cores = LocalCores.current

    Column(Modifier.padding(horizontal = Medidas.margem)) {
        Text(
            folha.cabecalho(),
            style = MaterialTheme.typography.titleMedium,
            color = cores.tinta
        )
        folha.tempoDePreparoEmMinutos?.let {
            Text(
                "Tempo de preparo: ${it} min",
                style = MaterialTheme.typography.bodySmall,
                color = cores.tinta3
            )
        }

        Spacer(Modifier.height(Medidas.espacoLongo))
        RotuloMono("Separar do estoque")
        Spacer(Modifier.height(Medidas.espacoCurto))
        folha.itens.forEach { item ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(vertical = 7.dp)
            ) {
                Column(Modifier.weight(1f)) {
                    Text(
                        item.nome,
                        style = MaterialTheme.typography.bodyMedium,
                        color = cores.tinta,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    item.observacao?.let {
                        Text(
                            it,
                            style = MaterialTheme.typography.labelSmall,
                            color = cores.tinta3,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
                Spacer(Modifier.width(Medidas.espaco))
                Text(
                    item.rotuloDeQuantidade(),
                    maxLines = 2,
                    style = MaterialTheme.typography.bodyMedium.copy(fontFamily = Monoespacada),
                    color = if (item.temPerdaNaLimpeza) cores.atencao else cores.tinta,
                    textAlign = TextAlign.End
                )
            }
            Regua()
        }

        Spacer(Modifier.height(Medidas.espacoLongo))
        RotuloMono("Preparo")
        Spacer(Modifier.height(Medidas.espacoCurto))
        folha.passos.forEach { passo ->
            Row(Modifier.padding(vertical = 8.dp)) {
                Text(
                    "${passo.ordem}.",
                    Modifier.padding(end = Medidas.espacoCurto),
                    style = MaterialTheme.typography.bodyMedium.copy(fontFamily = Monoespacada),
                    color = cores.tinta3
                )
                Column(Modifier.weight(1f)) {
                    Text(
                        passo.descricao,
                        style = MaterialTheme.typography.bodyMedium,
                        color = cores.tinta
                    )
                    if (passo.pontoCritico) {
                        Spacer(Modifier.height(4.dp))
                        Selo("ponto crítico", TomDeSelo.ATENCAO)
                    }
                }
            }
        }

        if (folha.alergenicos.isNotEmpty()) {
            Spacer(Modifier.height(Medidas.espacoLongo))
            RotuloMono("Alergênicos na preparação")
            Spacer(Modifier.height(Medidas.espacoCurto))
            Text(
                folha.alergenicos.joinToString(", "),
                style = MaterialTheme.typography.bodyMedium,
                color = cores.tinta
            )
        }

        Spacer(Modifier.height(Medidas.espacoLongo))
        Text(
            "Folha de produção — sem custo de insumo, com peso bruto. " +
                "Para custo e fator de correção, volte para a ficha técnica.",
            style = MaterialTheme.typography.labelSmall,
            color = cores.tinta3
        )
        Spacer(Modifier.height(96.dp))
    }
}
