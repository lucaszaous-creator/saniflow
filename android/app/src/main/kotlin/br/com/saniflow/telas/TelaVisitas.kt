package br.com.saniflow.telas
import androidx.compose.foundation.background
import androidx.compose.foundation.border

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.checklist.ComparativoDeVisitas
import br.com.saniflow.core.checklist.PontoDeConformidade
import br.com.saniflow.core.checklist.Tendencia
import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.SituacaoDaVisita
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.core.modelo.Roteiro
import androidx.compose.foundation.clickable
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.ZoneId

/**
 * Visitas da unidade.
 *
 * Uma visita em andamento sempre aparece no topo e continua exatamente onde
 * parou. Nada é perdido por fechar o aplicativo: cada resposta foi gravada no
 * momento em que foi dada.
 */
class ModeloDeVisitas(private val aplicacao: SaniflowApp) : ViewModel() {

    @OptIn(ExperimentalCoroutinesApi::class)
    val visitas: StateFlow<List<Visita>> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            sessao.unidadeAtual
                ?.let { aplicacao.repositorioDeVisitas.daUnidade(it) }
                ?: flowOf(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    private val abertura = MutableStateFlow<Id?>(null)
    val visitaAberta: StateFlow<Id?> = abertura.asStateFlow()

    /**
     * Comparativo das duas últimas visitas encerradas.
     *
     * Recalculado sempre que a lista muda, porque encerrar uma visita muda o
     * comparativo inteiro — inclusive o que era reincidência e deixou de ser.
     */
    private val comparativoInterno = MutableStateFlow<ComparativoDeVisitas?>(null)
    val comparativo: StateFlow<ComparativoDeVisitas?> = comparativoInterno.asStateFlow()

    private val serieInterna = MutableStateFlow<List<PontoDeConformidade>>(emptyList())
    val serie: StateFlow<List<PontoDeConformidade>> = serieInterna.asStateFlow()

    init {
        viewModelScope.launch {
            visitas.collect {
                val unidade = aplicacao.estadoDaSessao().unidadeAtual
                comparativoInterno.value = unidade
                    ?.let { id -> aplicacao.repositorioDeCadastro.comparativoDaUnidade(id) }
                serieInterna.value = unidade
                    ?.let { id -> aplicacao.repositorioDeCadastro.serieDeConformidade(id) }
                    .orEmpty()
            }
        }
    }

    private val abrindo = MutableStateFlow(false)
    val criando: StateFlow<Boolean> = abrindo.asStateFlow()
    private val falha = MutableStateFlow<String?>(null)
    val erro: StateFlow<String?> = falha.asStateFlow()

    /** Modelos publicados e não substituídos: os únicos que abrem visita. */
    val vigentes: StateFlow<List<Roteiro>> = aplicacao.repositorioDeModelos.vigentes()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    private val escolha = MutableStateFlow(false)
    val escolhendoModelo: StateFlow<Boolean> = escolha.asStateFlow()

    /**
     * Começa a visita. Com um modelo só, ele já é usado; com mais de um, a tela
     * pergunta qual. A RDC 216 do núcleo cobre o aparelho que ainda não
     * recebeu nenhum modelo.
     */
    fun iniciar() {
        if (abrindo.value || abertura.value != null) return
        val opcoes = vigentes.value
        when {
            opcoes.size > 1 -> escolha.value = true
            else -> abrirNovaVisita(opcoes.singleOrNull() ?: RoteiroRdc216.roteiro())
        }
    }

    fun cancelarEscolha() { escolha.value = false }

    fun abrirNovaVisita(modelo: Roteiro) {
        if (abrindo.value || abertura.value != null) return
        escolha.value = false
        abrindo.value = true
        falha.value = null
        viewModelScope.launch {
            try {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch
            // A visita guarda o id da versão exata: nota e relatório não mudam
            // quando o modelo ganha versão nova depois.
            val roteiro = aplicacao.repositorioDeVisitas.roteiro(modelo.id) ?: modelo

            val visita = aplicacao.repositorioDeVisitas.abrir(
                unidadeId = unidade,
                nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                roteiro = roteiro,
                autoria = sessao.autoria(),
                scoreAnterior = aplicacao.repositorioDeVisitas.scoreDaUltimaVisita(unidade, roteiro)
            )
            abertura.value = visita.id
            // Check-in com localização (G7): em segundo plano, sem segurar a abertura.
            CheckInNoAparelho.registrarEmSegundoPlano(aplicacao, visita.id)
                    } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                falha.value = erro.message ?: "Não foi possível iniciar a visita. Tente novamente."
            } finally { abrindo.value = false }
        }
    }

    fun limparAbertura() {
        abertura.value = null
    }
}

@Composable
fun TelaVisitas(aoAbrirVisita: (Id) -> Unit, aoGerenciarModelos: () -> Unit = {}) {
    val modelo: ModeloDeVisitas = lembrarModelo { ModeloDeVisitas(it) }
    val vigentes by modelo.vigentes.collectAsStateWithLifecycle()
    val escolhendo by modelo.escolhendoModelo.collectAsStateWithLifecycle()
    val app = androidx.compose.ui.platform.LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsStateWithLifecycle(initialValue = null)
    val gerencia = sessao?.perfil?.veCusto == true
    val visitas by modelo.visitas.collectAsStateWithLifecycle()
    val aberta by modelo.visitaAberta.collectAsStateWithLifecycle()
    val comparativo by modelo.comparativo.collectAsStateWithLifecycle()
    val serie by modelo.serie.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val criando by modelo.criando.collectAsStateWithLifecycle()
    val erro by modelo.erro.collectAsStateWithLifecycle()
    val antesDeIniciar = lembrarPedidoDeLocalizacao()
    var filtro by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf("Todas") }
    val emAndamento = visitas.count { it.situacao == SituacaoDaVisita.EM_ANDAMENTO || it.situacao == SituacaoDaVisita.RASCUNHO }
    val visiveis = visitas.filter { when (filtro) {
        "Em andamento" -> it.situacao == SituacaoDaVisita.EM_ANDAMENTO || it.situacao == SituacaoDaVisita.RASCUNHO
        "Encerradas" -> it.situacao != SituacaoDaVisita.EM_ANDAMENTO && it.situacao != SituacaoDaVisita.RASCUNHO
        else -> true
    } }.sortedWith(compareBy<Visita> {
        if (it.situacao == SituacaoDaVisita.EM_ANDAMENTO || it.situacao == SituacaoDaVisita.RASCUNHO) 0 else 1
    }.thenByDescending { it.iniciadaEm })

    androidx.compose.runtime.LaunchedEffect(aberta) {
        aberta?.let {
            modelo.limparAbertura()
            aoAbrirVisita(it)
        }
    }

    AreaResponsiva {
        val colunas = colunasDaArea()
        CabecalhoDeTela(
            titulo = "Visitas",
            subtitulo = "Roteiro preenchido offline, item a item"
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                IndicadoresDaArea(listOf(emAndamento.toString() to "Em andamento", (visitas.size - emAndamento).toString() to "Encerradas"))
                Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp)) {
                    BotaoPrimario("Iniciar visita técnica", habilitado = !criando, emAndamento = criando) { antesDeIniciar { modelo.iniciar() } }
                    erro?.let { AvisoDeFormulario(it, modifier = Modifier.padding(top = 8.dp)) }
                    if (gerencia) {
                        Spacer(Modifier.height(8.dp))
                        BotaoSecundario("Modelos de visita", aoTocar = aoGerenciarModelos)
                    }
                }
            }

            comparativo?.let { item { BlocoDeComparativo(it, serie) } }

            item {
                SecaoDaArea("Histórico de inspeções")
                ChipsDaArea(listOf("Todas", "Em andamento", "Encerradas"), filtro, { it }, { filtro = it })
            }

            if (visiveis.isEmpty()) {
                item {
                    EstadoDaArea(
                        titulo = "Nenhuma inspeção nesta seleção",
                        detalhe = "Inicie uma visita ou consulte outro filtro.", icone = IconeDaArea.VISITA
                    )
                }
            } else {
                registrosEmColunas(visiveis, colunas, key = { it.id.valor }) { visita ->
                    val quando = visita.iniciadaEm.atZone(ZoneId.systemDefault()).toLocalDate()
                    CartaoDeRegistro(
                        icone = IconeDaArea.VISITA,
                        titulo = if (visita.roteiroVersao > 1) "${visita.nomeDoRoteiro} · v${visita.roteiroVersao}" else visita.nomeDoRoteiro,
                        detalhe = "%02d/%02d/%04d · %d itens respondidos".format(
                            quando.dayOfMonth, quando.monthValue, quando.year, visita.respostas.size
                        ),
                        marcador = when (visita.situacao) {
                            SituacaoDaVisita.EM_ANDAMENTO, SituacaoDaVisita.RASCUNHO -> cores.atencao
                            else -> cores.ok
                        },
                        selo = {
                            Selo(
                                texto = visita.situacao.rotulo.lowercase(),
                                tom = when (visita.situacao) {
                                    SituacaoDaVisita.EM_ANDAMENTO, SituacaoDaVisita.RASCUNHO -> TomDeSelo.ATENCAO
                                    else -> TomDeSelo.OK
                                }
                            )
                        },
                        aoTocar = { aoAbrirVisita(visita.id) }
                    )
                }
                item { Spacer(Modifier.height(96.dp)) }
            }
        }
    }

    if (escolhendo) {
        EscolhaDeModelo(vigentes, aoEscolher = { modelo.abrirNovaVisita(it) }, aoCancelar = { modelo.cancelarEscolha() })
    }
}

/** Escolha do modelo ao iniciar a visita. Só aparece quando há mais de um vigente. */
@Composable
private fun EscolhaDeModelo(modelos: List<Roteiro>, aoEscolher: (Roteiro) -> Unit, aoCancelar: () -> Unit) {
    val cores = LocalCores.current
    androidx.compose.material3.AlertDialog(
        onDismissRequest = aoCancelar,
        title = { Text("Qual modelo usar?") },
        text = {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(modelos, key = { it.id.valor }) { roteiro ->
                    Column(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio2)).background(cores.papel2)
                            .clickable { aoEscolher(roteiro) }
                            .semantics { contentDescription = "Iniciar com ${roteiro.nome}" }
                            .padding(14.dp)
                    ) {
                        Text(roteiro.nome, style = MaterialTheme.typography.titleSmall, color = cores.tinta)
                        Text(
                            listOfNotNull(
                                "versão ${roteiro.versao}",
                                "${roteiro.itens.size} itens",
                                "do sistema".takeIf { roteiro.doSistema }
                            ).joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall, color = cores.tinta3
                        )
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { androidx.compose.material3.TextButton(onClick = aoCancelar) { Text("Cancelar") } }
    )
}

/**
 * Comparativo entre as duas últimas visitas.
 *
 * A linha que importa é a da reincidência: item não conforme em duas visitas
 * seguidas significa que houve apontamento, houve prazo, e nada mudou. É o pior
 * achado de uma inspeção e o que ninguém encontra folheando dois PDFs de
 * quarenta e oito itens.
 */
@Composable
private fun BlocoDeComparativo(comparativo: ComparativoDeVisitas, serie: List<PontoDeConformidade>) {
    val cores = LocalCores.current

    Column(Modifier.padding(Medidas.margem)
        .clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel)
        .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3)).padding(20.dp)) {
        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            Text("Evolução da conformidade", Modifier.weight(1f), style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
            Selo(
                texto = comparativo.tendencia.rotulo.lowercase(),
                tom = when (comparativo.tendencia) {
                    Tendencia.MELHOROU -> TomDeSelo.OK
                    Tendencia.PIOROU -> TomDeSelo.CRITICO
                    Tendencia.ESTAVEL -> TomDeSelo.NEUTRO
                    Tendencia.SEM_BASE -> TomDeSelo.INFO
                }
            )
        }

        Spacer(Modifier.height(Medidas.espacoCurto))
        Text(
            comparativo.resumo(),
            style = MaterialTheme.typography.titleMedium,
            color = when (comparativo.tendencia) {
                Tendencia.MELHOROU -> cores.ok
                Tendencia.PIOROU -> cores.critico
                else -> cores.tinta
            },
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
        )

        if (serie.size > 1) {
            Spacer(Modifier.height(Medidas.espaco))
            SerieDeConformidade(serie)
        }

        Spacer(Modifier.height(Medidas.espaco))
        Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoLongo)) {
            DetalheDaArea("Reincidentes", comparativo.reincidentes.size.toString(), Modifier.weight(1f))
            DetalheDaArea("Resolvidos", comparativo.resolvidos.size.toString(), Modifier.weight(1f))
            DetalheDaArea("Novos", comparativo.novos.size.toString(), Modifier.weight(1f))
        }

        if (comparativo.reincidentes.isNotEmpty()) {
            Spacer(Modifier.height(Medidas.espaco))
            Text(
                "Continua não conforme:",
                style = MaterialTheme.typography.bodySmall,
                color = cores.critico
            )
            comparativo.reincidentes.take(LIMITE_DE_REINCIDENTES).forEach { item ->
                Text(
                    "· ${item.bloco} — ${item.titulo}",
                    Modifier.padding(top = 4.dp),
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta2,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
            if (comparativo.reincidentes.size > LIMITE_DE_REINCIDENTES) {
                Text(
                    "e mais ${comparativo.reincidentes.size - LIMITE_DE_REINCIDENTES} no relatório da visita",
                    Modifier.padding(top = 4.dp),
                    style = MaterialTheme.typography.labelSmall,
                    color = cores.tinta3
                )
            }
        }

        comparativo.blocosQuePioraram.firstOrNull()?.let { bloco ->
            Spacer(Modifier.height(Medidas.espaco))
            Text(
                "Maior queda: ${bloco.rotulo()}",
                style = MaterialTheme.typography.bodySmall,
                color = cores.atencao,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

/** Cinco linhas cabem sem empurrar o histórico para fora da primeira dobra. */
private const val LIMITE_DE_REINCIDENTES = 5

/**
 * As últimas visitas encerradas, em barras.
 *
 * Seis pontos no máximo, porque é a série que cabe na largura de um celular sem
 * virar traço. A altura é proporcional ao score e nunca zero: uma barra ausente
 * pareceria visita sem registro, e não visita com score baixo.
 */
@Composable
private fun SerieDeConformidade(serie: List<PontoDeConformidade>) {
    val cores = LocalCores.current
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.Bottom
    ) {
        serie.forEach { ponto ->
            Column(
                Modifier.weight(1f),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(
                    "${ponto.percentual}%",
                    style = MaterialTheme.typography.labelSmall,
                    color = cores.tinta3,
                    maxLines = 1
                )
                Spacer(Modifier.height(4.dp))
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height((ALTURA_MINIMA + ponto.percentual * ALTURA_POR_PONTO).dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(
                            when (ponto.faixa) {
                                br.com.saniflow.core.checklist.FaixaDeConformidade.CRITICA -> cores.critico
                                br.com.saniflow.core.checklist.FaixaDeConformidade.ATENCAO -> cores.atencao
                                else -> cores.ok
                            }
                        )
                )
            }
        }
    }
}

/** Barra de 6dp no score zero até 56dp no score cheio. */
private const val ALTURA_MINIMA = 6
private const val ALTURA_POR_PONTO = 0.5
