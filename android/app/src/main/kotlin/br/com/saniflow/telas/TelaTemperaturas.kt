package br.com.saniflow.telas

import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.FaixaTemperatura
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.temperatura.AnaliseDeResfriamento
import br.com.saniflow.dados.repositorio.RepositorioDeTemperaturas
import br.com.saniflow.design.BarraDeTemperatura
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeTextoSimples
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.LinhaDeEquipamento
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.notificacao.ServicoDeResfriamento
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDateTime

/**
 * Temperaturas — rotina por turno, com faixa por equipamento.
 *
 * Cada linha diz três coisas: qual a faixa, qual foi a última leitura e se falta
 * medir neste turno. Um desvio abre a exigência de ação corretiva na mesma tela,
 * porque desvio registrado sem correção registrada é meio registro.
 */
class ModeloDeTemperaturas(private val aplicacao: SaniflowApp) : ViewModel() {
    private val falha = MutableStateFlow<String?>(null)
    val erro = falha.asStateFlow()
    private val gravando = mutableSetOf<Id>()
    private val medicoesEmGravacao = MutableStateFlow<Set<Id>>(emptySet())
    val salvandoMedicoes = medicoesEmGravacao.asStateFlow()
    private val acoesEmGravacao = MutableStateFlow<Set<Id>>(emptySet())
    val salvandoAcoes = acoesEmGravacao.asStateFlow()
    private val falhasDeMedicao = MutableStateFlow<Map<Id, String>>(emptyMap())
    val errosDeMedicao = falhasDeMedicao.asStateFlow()
    private val falhasDeAcao = MutableStateFlow<Map<Id, String>>(emptyMap())
    val errosDeAcao = falhasDeAcao.asStateFlow()
    private val iniciando = MutableStateFlow(false)
    val salvandoResfriamento = iniciando.asStateFlow()
    private val falhaDeInicio = MutableStateFlow<String?>(null)
    val erroDeResfriamento = falhaDeInicio.asStateFlow()


    @OptIn(ExperimentalCoroutinesApi::class)
    val linhas: StateFlow<List<RepositorioDeTemperaturas.LinhaDeEquipamento>> =
        aplicacao.sessao.estado
            .flatMapLatest { sessao ->
                sessao.unidadeAtual?.let { unidade ->
                    aplicacao.repositorioDeTemperaturas.painelDoTurno(
                        unidade,
                        Turno.de(LocalDateTime.now().hour)
                    )
                } ?: flowOf(emptyList())
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    @OptIn(ExperimentalCoroutinesApi::class)
    val resfriamentos: StateFlow<List<Resfriamento>> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            sessao.unidadeAtual
                ?.let { aplicacao.repositorioDeTemperaturas.resfriamentosAtivos(it) }
                ?: flowOf(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val turno: Turno get() = Turno.de(LocalDateTime.now().hour)

    /** Excluir medição lançada errada é só para gestores, como no servidor. */
    val podeExcluir: StateFlow<Boolean> = aplicacao.sessao.estado
        .map { it.autenticado && it.perfil in setOf(br.com.saniflow.core.modelo.Perfil.RESPONSAVEL_TECNICA, br.com.saniflow.core.modelo.Perfil.NUTRICIONISTA) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    fun excluirMedicao(medicaoId: Id) {
        if (medicaoId in acoesEmGravacao.value) return
        acoesEmGravacao.value += medicaoId
        viewModelScope.launch {
            try {
                aplicacao.repositorioDeGestao.excluirMedicao(medicaoId, aplicacao.estadoDaSessao().autoria())
                br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(aplicacao)
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                falhasDeAcao.value += medicaoId to (erro.message ?: "Não foi possível excluir a medição.")
            } finally {
                acoesEmGravacao.value -= medicaoId
            }
        }
    }

    fun registrar(equipamentoId: Id, leitura: Double, aoSalvar: () -> Unit = {}) {
        if (!gravando.add(equipamentoId)) return
        medicoesEmGravacao.value += equipamentoId
        falhasDeMedicao.value -= equipamentoId
        falha.value = null
        viewModelScope.launch {
            try {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: error("Escolha uma unidade antes de medir.")
            val equipamento = linhas.value.firstOrNull { it.equipamento.id == equipamentoId }
                ?.equipamento ?: error("Equipamento indisponível. Atualize os dados e tente novamente.")

            aplicacao.repositorioDeTemperaturas.registrarMedicao(
                unidadeId = unidade,
                equipamento = equipamento,
                leitura = leitura,
                autoria = sessao.autoria()
            )
            aoSalvar()
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                falhasDeMedicao.value += equipamentoId to (erro.message ?: "Não foi possível salvar a medição. Tente novamente.")
            } finally {
                gravando.remove(equipamentoId)
                medicoesEmGravacao.value -= equipamentoId
            }
        }
    }

    fun registrarAcaoCorretiva(medicaoId: Id, descricao: String, aoSalvar: () -> Unit = {}) {
        if (medicaoId in acoesEmGravacao.value) return
        acoesEmGravacao.value += medicaoId
        falhasDeAcao.value -= medicaoId
        viewModelScope.launch {
            try {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: error("Escolha uma unidade antes de registrar a correção.")
            aplicacao.repositorioDeTemperaturas.registrarAcaoCorretiva(
                medicaoId = medicaoId,
                unidadeId = unidade,
                descricao = descricao,
                autoria = sessao.autoria()
            )
            aoSalvar()
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                falhasDeAcao.value += medicaoId to (erro.message ?: "Não foi possível registrar a ação corretiva.")
            } finally {
                acoesEmGravacao.value -= medicaoId
            }
        }
    }

    fun iniciarResfriamento(nomeDoProduto: String, temperaturaInicial: Double,
        temperaturaAlvo: Double, limiteEmHoras: Int, aoIniciar: (Id) -> Unit) {
        if (iniciando.value) return
        iniciando.value = true
        falhaDeInicio.value = null
        viewModelScope.launch {
            try {
            require(nomeDoProduto.isNotBlank()) { "Informe o nome da preparação." }
            require(temperaturaInicial.isFinite() && temperaturaInicial in -100.0..300.0) {
                "Informe uma temperatura entre −100 e 300 °C."
            }
            require(temperaturaAlvo.isFinite() && temperaturaAlvo in -100.0..300.0) { "Informe uma meta entre −100 e 300 °C." }
            require(limiteEmHoras > 0) { "Informe um prazo em horas maior que zero." }
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: error("Escolha uma unidade antes de iniciar o resfriamento.")
            val resfriamento = aplicacao.repositorioDeTemperaturas.iniciarResfriamento(
                unidadeId = unidade,
                loteId = null,
                nomeDoProduto = nomeDoProduto.trim(),
                codigoDoLote = null,
                temperaturaInicial = temperaturaInicial,
                temperaturaAlvo = temperaturaAlvo,
                limiteEmHoras = limiteEmHoras,
                autoria = sessao.autoria()
            )
            aoIniciar(resfriamento.id)
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                falhaDeInicio.value = erro.message ?: "Não foi possível iniciar o resfriamento. Tente novamente."
            } finally {
                iniciando.value = false
            }
        }
    }
}

@Composable
fun TelaTemperaturas(aoAbrirResfriamento: (Id) -> Unit, aoGerenciarEquipamentos: () -> Unit = {}, aoVoltar: (() -> Unit)? = null) {
    val modelo: ModeloDeTemperaturas = lembrarModelo { ModeloDeTemperaturas(it) }
    val podeExcluir by modelo.podeExcluir.collectAsStateWithLifecycle()
    var excluindo by remember { mutableStateOf<Id?>(null) }
    excluindo?.let { medicaoId ->
        ConfirmacaoDeExclusao(
            titulo = "Excluir medição?",
            texto = "Use para leitura lançada por engano. A medição sai da lista e a exclusão fica registrada na trilha.",
            aoConfirmar = { excluindo = null; modelo.excluirMedicao(medicaoId) },
            aoCancelar = { excluindo = null }
        )
    }
    val linhas by modelo.linhas.collectAsStateWithLifecycle()
    val erro by modelo.erro.collectAsStateWithLifecycle()
    val salvandoMedicoes by modelo.salvandoMedicoes.collectAsStateWithLifecycle()
    val salvandoAcoes by modelo.salvandoAcoes.collectAsStateWithLifecycle()
    val errosDeMedicao by modelo.errosDeMedicao.collectAsStateWithLifecycle()
    val errosDeAcao by modelo.errosDeAcao.collectAsStateWithLifecycle()
    val salvandoResfriamento by modelo.salvandoResfriamento.collectAsStateWithLifecycle()
    val erroDeResfriamento by modelo.erroDeResfriamento.collectAsStateWithLifecycle()
    val resfriamentos by modelo.resfriamentos.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val contexto = androidx.compose.ui.platform.LocalContext.current

    var medindo by remember { mutableStateOf<Id?>(null) }
    var leitura by remember { mutableStateOf("") }
    var corrigindo by remember { mutableStateOf<Id?>(null) }
    var correcao by remember { mutableStateOf("") }
    var mostrandoInicio by rememberSaveable { mutableStateOf(false) }
    var nomeDaPreparacao by rememberSaveable { mutableStateOf("") }
    var temperaturaInicial by rememberSaveable { mutableStateOf("") }
    var temperaturaAlvo by rememberSaveable { mutableStateOf("4") }
    var prazoEmHoras by rememberSaveable { mutableStateOf("6") }
    var validandoInicio by rememberSaveable { mutableStateOf(false) }

    if (mostrandoInicio) {
        val temperatura = temperaturaInicial.paraTemperatura()
        val temperaturaValida = temperatura?.let { it.isFinite() && it in -100.0..300.0 } == true
        val alvo = temperaturaAlvo.paraTemperatura()
        val alvoValido = alvo?.let { it.isFinite() && it in -100.0..300.0 } == true
        val prazo = prazoEmHoras.trim().toIntOrNull()
        val prazoValido = prazo != null && prazo > 0
        AlertDialog(onDismissRequest = { if (!salvandoResfriamento) mostrandoInicio = false },
            title = { Text("Iniciar resfriamento") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    CampoDeFormulario("Preparação", nomeDaPreparacao, { nomeDaPreparacao = it },
                        dica = "Nome do alimento ou da preparação", habilitado = !salvandoResfriamento,
                        erro = if (validandoInicio && nomeDaPreparacao.isBlank()) "Informe o nome da preparação." else null)
                    CampoDeFormulario("Temperatura inicial (°C)", temperaturaInicial, { temperaturaInicial = it },
                        dica = "Valor medido no início", teclado = KeyboardType.Decimal, habilitado = !salvandoResfriamento,
                        erro = if (validandoInicio && !temperaturaValida) "Informe uma temperatura entre −100 e 300 °C." else null)
                    CampoDeFormulario("Temperatura alvo (°C)", temperaturaAlvo, { temperaturaAlvo = it },
                        teclado = KeyboardType.Decimal, habilitado = !salvandoResfriamento,
                        erro = if (validandoInicio && !alvoValido) "Informe uma meta entre −100 e 300 °C." else null)
                    CampoDeFormulario("Prazo de acompanhamento (horas)", prazoEmHoras, { prazoEmHoras = it },
                        teclado = KeyboardType.Number, habilitado = !salvandoResfriamento,
                        erro = if (validandoInicio && !prazoValido) "Informe um número de horas maior que zero." else null)
                    Text("Meça o alimento antes de iniciar e confira a meta e o prazo do procedimento da unidade.",
                        style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    erroDeResfriamento?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
                }
            },
            confirmButton = { TextButton(enabled = !salvandoResfriamento, onClick = {
                validandoInicio = true
                if (nomeDaPreparacao.isNotBlank() && temperaturaValida && alvoValido && prazoValido) {
                    modelo.iniciarResfriamento(nomeDaPreparacao, requireNotNull(temperatura), requireNotNull(alvo), requireNotNull(prazo)) { id ->
                        mostrandoInicio = false
                        nomeDaPreparacao = ""
                        temperaturaInicial = ""
                        temperaturaAlvo = "4"
                        prazoEmHoras = "6"
                        validandoInicio = false
                        runCatching { ServicoDeResfriamento.iniciar(contexto) }.onFailure {
                            android.widget.Toast.makeText(contexto,
                                "Resfriamento salvo. O acompanhamento em segundo plano não pôde iniciar.",
                                android.widget.Toast.LENGTH_LONG).show()
                        }
                        aoAbrirResfriamento(id)
                    }
                }
            }) { Text(if (salvandoResfriamento) "Iniciando…" else "Iniciar acompanhamento") } },
            dismissButton = { TextButton(enabled = !salvandoResfriamento, onClick = { mostrandoInicio = false }) { Text("Cancelar") } })
    }

    val desvios = linhas.count { it.exigeAcaoCorretiva }
    var filtro by remember { mutableStateOf("Todos") }

    /*
     * A ordem é a da urgência, e não a do cadastro.
     *
     * Quem abre a tela quer saber o que está fora da faixa e o que falta medir
     * neste turno; ordem de cadastro põe isso no meio de uma lista de doze
     * equipamentos em dia. Desvio primeiro, pendente depois, o resto por nome.
     */
    val porUrgencia = remember(linhas) {
        linhas.sortedWith(
            // O tipo é o do repositório; o `LinhaDeEquipamento` importado de
            // `design` é a peça que desenha a linha, e não o dado dela.
            compareByDescending<RepositorioDeTemperaturas.LinhaDeEquipamento> { it.exigeAcaoCorretiva }
                .thenByDescending { it.pendenteNoTurno }
                .thenBy { it.equipamento.nome }
        )
    }

    AreaResponsiva {
        val colunas = colunasDaArea()
        CabecalhoDeTela(
            titulo = "Temperaturas",
            subtitulo = "Turno da ${modelo.turno.rotulo.lowercase()}",
            aoVoltar = aoVoltar,
            acessorio = {
                if (desvios > 0) Selo(if (desvios == 1) "1 desvio" else "$desvios desvios", TomDeSelo.CRITICO)
                else if (linhas.isNotEmpty() && linhas.none { it.pendenteNoTurno }) Selo("em dia", TomDeSelo.OK)
            }
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                IndicadoresDaArea(listOf(linhas.count { it.pendenteNoTurno }.toString() to "A medir no turno", desvios.toString() to "Ações pendentes"))
                ChipsDaArea(listOf("Todos", "Pendentes", "Desvios"), filtro, { it }, { filtro = it })
            }
            item {
                SecaoDeRevisoes(contexto.applicationContext as br.com.saniflow.SaniflowApp, linhas.mapNotNull { it.ultimaLeitura }, podeExcluir)
            }
            erro?.let { mensagem ->
                item { AvisoDeFormulario(mensagem, modifier = Modifier.padding(Medidas.margem)) }
            }
            if (resfriamentos.isNotEmpty()) {
                item {
                    SecaoDaArea("Resfriamentos em andamento")
                }
                registrosEmColunas(resfriamentos, colunas, key = { it.id.valor }, agruparNoCompacto = false) { resfriamento ->
                    val estado = AnaliseDeResfriamento.estado(resfriamento, Instant.now())
                    Row(
                        Modifier
                            .fillMaxWidth()
                            // Resfriamento é processo, não desvio. Em branco, no
                            // meio das linhas brancas dos equipamentos, a pessoa
                            // o procurava duas vezes.
                            .background(cores.infoFundo)
                            .clickable(role = Role.Button, onClickLabel = "Abrir o resfriamento") { aoAbrirResfriamento(resfriamento.id) }
                            .padding(Medidas.margem, 12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                resfriamento.nomeDoProduto,
                                style = MaterialTheme.typography.titleMedium,
                                color = cores.tinta
                            )
                            Text(
                                "${formatarTemperatura(estado.temperaturaAtual)} · alvo " +
                                    "${formatarTemperatura(estado.temperaturaAlvo)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = cores.tinta3
                            )
                        }
                        Text(
                            estado.rotuloDoRestante(),
                            style = MaterialTheme.typography.headlineSmall.copy(fontFamily = Monoespacada),
                            color = if (estado.situacao == AnaliseDeResfriamento.Situacao.ESTOURADO) {
                                cores.critico
                            } else {
                                cores.acento
                            }
                        )
                    }
                    Regua()
                }
            }

            item {
                SecaoDaArea("Equipamentos", detalhe = "Toque no equipamento para registrar a leitura",
                    acao = "Gerenciar" to aoGerenciarEquipamentos)
            }

            if (porUrgencia.none { when (filtro) { "Pendentes" -> it.pendenteNoTurno; "Desvios" -> it.desvio; else -> true } }) item {
                EstadoDaArea("Nenhum equipamento nesta seleção", if (linhas.isEmpty()) "Equipamentos cadastrados na unidade aparecem aqui." else "Consulte os outros filtros para registrar uma medição.", icone = IconeDaArea.TEMPERATURA)
            }

            registrosEmColunas(porUrgencia.filter { when (filtro) { "Pendentes" -> it.pendenteNoTurno; "Desvios" -> it.desvio; else -> true } }, colunas, key = { it.equipamento.id.valor }) { linha ->
                Column {
                    // Três colunas alinhadas, sem selo: o estado sai pela barra
                    // lateral e pelo fundo tonal, o que libera a direita para a
                    // leitura em mono — a coluna que a cozinha varre na vertical.
                    CartaoDeRegistro(
                        titulo = linha.equipamento.nome,
                        detalhe = "Faixa ${linha.equipamento.faixa.rotulo()}" +
                            (linha.ultimaLeitura?.let { " · lido às " + it.autoria.em.atZone(java.time.ZoneId.systemDefault()).format(java.time.format.DateTimeFormatter.ofPattern("HH:mm")) } ?: " · sem leitura no turno"),
                        icone = IconeDaArea.TEMPERATURA,
                        marcador = when {
                            linha.desvio -> cores.critico
                            linha.pendenteNoTurno -> cores.atencao
                            else -> cores.acento
                        },
                        // O selo diz o estado em palavras, não só pela cor.
                        selo = { Selo(linha.ultimaLeitura?.let { formatarTemperatura(it.leitura) } ?: "A medir", when {
                            linha.desvio -> TomDeSelo.CRITICO
                            linha.pendenteNoTurno -> TomDeSelo.ATENCAO
                            else -> TomDeSelo.OK
                        }, Modifier.semantics {
                            contentDescription = linha.ultimaLeitura?.let { ultima ->
                                "Última leitura ${formatarTemperatura(ultima.leitura)}, " + when {
                                    linha.desvio -> "fora da faixa"
                                    linha.pendenteNoTurno -> "medição do turno pendente"
                                    else -> "na faixa"
                                }
                            } ?: "Sem leitura no turno, a medir"
                        }) },
                        aoTocar = if (salvandoMedicoes.isNotEmpty() || salvandoAcoes.isNotEmpty()) null else ({
                            medindo = if (medindo == linha.equipamento.id) null else linha.equipamento.id
                            leitura = ""
                        }),
                        // Sem leitura não há onde marcar na faixa: o selo "A medir" já diz isso.
                        rodape = if (linha.ultimaLeitura == null) null else ({
                            val (fracao, tom) = barraDaLeitura(linha.equipamento.faixa, linha.ultimaLeitura?.leitura)
                            BarraDeTemperatura(fracao, tom, Modifier.padding(top = 4.dp))
                        })
                    )

                    if (medindo == linha.equipamento.id) {
                        Column(Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco)) {
                            CampoNumerico(
                                valor = leitura,
                                aoMudar = { leitura = it },
                                dica = "Leitura em °C",
                                habilitado = linha.equipamento.id !in salvandoMedicoes
                            )
                            errosDeMedicao[linha.equipamento.id]?.let { AvisoDeFormulario(it) }
                            val ultima = linha.ultimaLeitura
                            if (podeExcluir && ultima != null) {
                                TextButton(onClick = { excluindo = ultima.id }, enabled = ultima.id !in salvandoAcoes) {
                                    Text("Excluir a última leitura (${formatarTemperatura(ultima.leitura)})", color = cores.critico)
                                }
                                errosDeAcao[ultima.id]?.let { AvisoDeFormulario(it) }
                            }
                            Spacer(Modifier.height(Medidas.espacoCurto))
                            BotaoPrimario(
                                texto = "Registrar medição",
                                habilitado = leitura.paraTemperatura() != null && linha.equipamento.id !in salvandoMedicoes,
                                emAndamento = linha.equipamento.id in salvandoMedicoes
                            ) {
                                leitura.paraTemperatura()?.let {
                                    modelo.registrar(linha.equipamento.id, it) {
                                        if (medindo == linha.equipamento.id) { medindo = null; leitura = "" }
                                    }
                                }
                            }
                        }
                    }

                    if (linha.exigeAcaoCorretiva) {
                        val medicao = linha.ultimaLeitura!!
                        Column(
                            Modifier
                                .padding(horizontal = Medidas.margem)
                                .padding(bottom = Medidas.espaco)
                        ) {
                            Box(
                                Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(Medidas.raio2))
                                    .background(cores.criticoFundo)
                                    .border(1.dp, cores.criticoBorda, RoundedCornerShape(Medidas.raio2))
                                    .padding(horizontal = 16.dp, vertical = 14.dp)
                            ) {
                                Text(
                                    "Desvio de ${formatarTemperatura(
                                        linha.equipamento.faixa.desvioEmGraus(medicao.leitura), 1
                                    )} fora da faixa. Registre a ação corretiva.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = cores.critico
                                )
                            }
                            Spacer(Modifier.height(Medidas.espacoCurto))
                            if (corrigindo == medicao.id) {
                                CampoDeTextoSimples(
                                    valor = correcao,
                                    aoMudar = { if (medicao.id !in salvandoAcoes) correcao = it },
                                    dica = "O que foi feito diante do desvio",
                                    linhas = 2
                                )
                                errosDeAcao[medicao.id]?.let { AvisoDeFormulario(it) }
                                Spacer(Modifier.height(Medidas.espacoCurto))
                                BotaoPrimario(
                                    texto = "Salvar ação corretiva",
                                    habilitado = correcao.isNotBlank() && medicao.id !in salvandoAcoes,
                                    emAndamento = medicao.id in salvandoAcoes
                                ) {
                                    modelo.registrarAcaoCorretiva(medicao.id, correcao) {
                                        if (corrigindo == medicao.id) { corrigindo = null; correcao = "" }
                                    }
                                }
                            } else {
                                BotaoSecundario("Registrar ação corretiva", habilitado = salvandoAcoes.isEmpty() && salvandoMedicoes.isEmpty()) {
                                    corrigindo = medicao.id
                                }
                            }
                        }
                    }
                }
                Regua()
            }

            // Resfriamento é outro fluxo: seção própria, com a explicação junto do botão
            // que ela explica. Equipamentos virou o link "Gerenciar" da seção acima.
            item {
                SecaoDaArea("Resfriamento", detalhe = "O cronômetro continua contando com a tela apagada e aparece na notificação.")
                BotaoSecundario("Iniciar resfriamento", Modifier.padding(horizontal = Medidas.margem), habilitado = !salvandoResfriamento) {
                    validandoInicio = false
                    mostrandoInicio = true
                }
                Spacer(Modifier.height(96.dp))
            }
        }
    }
}

/**
 * Onde a última leitura cai na escala do equipamento, para a barra colorida.
 *
 * Escala: a faixa inteira quando há mínimo e máximo; dez graus abaixo do máximo
 * (geladeira, freezer); vinte acima do mínimo (balcão quente). Fora da faixa a
 * barra enche em `coral`; a 15% de um limite, `ambar`; no resto, `acento`. Sem
 * leitura, a fração é nula e a barra sai listrada — "Sem leitura" já está no
 * detalhe da linha.
 */
private fun barraDaLeitura(faixa: FaixaTemperatura, leitura: Double?): Pair<Float?, TomDeSelo> {
    if (leitura == null) return null to TomDeSelo.NEUTRO
    val minimo = faixa.minimo
    val maximo = faixa.maximo
    val de: Double
    val ate: Double
    when {
        minimo != null && maximo != null -> { de = minimo; ate = maximo }
        maximo != null -> { de = maximo - 10.0; ate = maximo }
        else -> { de = minimo ?: 0.0; ate = de + 20.0 }
    }
    val amplitude = (ate - de).coerceAtLeast(0.1)
    if (!faixa.contem(leitura)) return 1f to TomDeSelo.CRITICO
    val fracao = ((leitura - de) / amplitude).toFloat().coerceIn(0.04f, 1f)
    val distancia = listOfNotNull(minimo?.let { leitura - it }, maximo?.let { it - leitura }).minOrNull() ?: amplitude
    return fracao to if (distancia <= amplitude * 0.15) TomDeSelo.ATENCAO else TomDeSelo.OK
}

/** Aceita vírgula e o sinal de menos tipográfico que o teclado brasileiro produz. */
internal fun String.paraTemperatura(): Double? =
    trim().replace(',', '.').replace('−', '-').toDoubleOrNull()

@Composable
internal fun CampoNumerico(
    valor: String,
    aoMudar: (String) -> Unit,
    dica: String,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true
) {
    CampoDeFormulario(
        rotulo = dica,
        valor = valor,
        aoMudar = aoMudar,
        modifier = modifier,
        dica = dica,
        teclado = KeyboardType.Decimal,
        acaoDoTeclado = ImeAction.Done,
        habilitado = habilitado
    )
}
