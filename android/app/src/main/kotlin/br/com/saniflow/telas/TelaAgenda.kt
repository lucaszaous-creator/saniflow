package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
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
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Compromisso
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.dados.local.JsonDoAplicativo
import br.com.saniflow.core.modelo.SituacaoCompromisso
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import java.time.LocalDate
import androidx.compose.foundation.layout.widthIn
import br.com.saniflow.design.BotaoPrimario
import java.time.YearMonth

/**
 * Agenda — o roteiro do dia por profissional e por unidade.
 *
 * O calendário marca os dias que têm compromisso e o dia de hoje. Abaixo dele, a
 * lista do dia escolhido. É a tela que a nutricionista abre no carro, antes de
 * entrar no estabelecimento.
 */
class ModeloDeAgenda(private val aplicacao: SaniflowApp) : ViewModel() {

    private val aviso = MutableStateFlow<String?>(null)
    val mensagem = aviso.asStateFlow()
    private val gravando = MutableStateFlow(false)
    val salvando = gravando.asStateFlow()
    val podeEditar = aplicacao.sessao.estado.map { it.autenticado && !it.perfil.somenteLeitura && !it.emDemonstracao }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    /** Excluir compromisso lançado por engano é só para gestores, como no servidor. */
    val podeExcluir = aplicacao.sessao.estado.map { it.autenticado && it.perfil in setOf(Perfil.RESPONSAVEL_TECNICA, Perfil.NUTRICIONISTA) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    fun excluir(compromisso: Compromisso) {
        if (gravando.value) return
        gravando.value = true
        viewModelScope.launch {
            try {
                aplicacao.repositorioDeGestao.excluirCompromisso(compromisso.id, aplicacao.estadoDaSessao().autoria())
                aviso.value = "Compromisso excluído. A exclusão sobe na próxima sincronização."
                TrabalhoDeSincronizacao.agora(aplicacao)
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (erro: Exception) {
                aviso.value = erro.message ?: "Não foi possível excluir o compromisso."
            } finally {
                gravando.value = false
            }
        }
    }

    fun abrirUnidade(compromisso: Compromisso, aoAbrir: () -> Unit) {
        if (gravando.value) return
        gravando.value = true
        aviso.value = "Abrindo a unidade do compromisso…"
        viewModelScope.launch {
            try {
                val sessao = aplicacao.estadoDaSessao()
                check(sessao.autenticado && !sessao.perfil.somenteLeitura && sessao.profissionalId == compromisso.profissionalId) {
                    "Este compromisso não está disponível para sua conta."
                }
                val banco = aplicacao.banco
                val unidade = requireNotNull(aplicacao.repositorioDeCadastro.unidade(compromisso.unidadeId)) {
                    "A unidade está indisponível. Atualize a carteira e tente novamente."
                }
                check(unidade.ativa) { "Esta unidade está inativa." }
                val pessoa = requireNotNull(banco.cadastroDao().profissional(compromisso.profissionalId.valor)) {
                    "Atualize os acessos da conta antes de abrir a unidade."
                }
                check(pessoa.ativo && unidade.id.valor in pessoa.unidades) { "Sua conta não possui acesso a esta unidade." }
                if (sessao.perfil !in setOf(Perfil.RESPONSAVEL_TECNICA, Perfil.NUTRICIONISTA)) {
                    val modulos = runCatching {
                        JsonDoAplicativo.decodeFromString<Map<String, List<String>>>(pessoa.modulosPorUnidade)
                    }.getOrDefault(emptyMap())
                    check(modulos[unidade.id.valor]?.contains("visitas") == true) {
                        "O módulo de visitas não está liberado para sua conta nesta unidade."
                    }
                }
                val atual = aplicacao.estadoDaSessao()
                check(atual.profissionalId == sessao.profissionalId && atual.perfil == sessao.perfil && aplicacao.banco === banco) {
                    "A sessão mudou. Abra o compromisso novamente."
                }
                aplicacao.sessao.escolherUnidade(unidade.id, unidade.nome)
                aviso.value = null
                aoAbrir()
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (falha: Exception) {
                aviso.value = falha.message ?: "Não foi possível abrir a unidade. Tente novamente."
            } finally {
                gravando.value = false
            }
        }
    }

    fun atualizar(compromisso: Compromisso, situacao: SituacaoCompromisso) {
        if (gravando.value) return
        gravando.value = true
        viewModelScope.launch {
            try {
                val sessao = aplicacao.estadoDaSessao()
                aplicacao.repositorioDeCadastro.atualizarCompromisso(compromisso.id, situacao, sessao.autoria())
                aviso.value = "Situação salva no aparelho. O envio será feito quando houver conexão."
                TrabalhoDeSincronizacao.agora(aplicacao)
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (erro: Exception) {
                aviso.value = erro.message ?: "Não foi possível salvar a situação. Tente novamente."
            } finally {
                gravando.value = false
            }
        }
    }

    private val diaEscolhido = MutableStateFlow(LocalDate.now())
    val dia: StateFlow<LocalDate> = diaEscolhido.asStateFlow()

    @OptIn(ExperimentalCoroutinesApi::class)
    private val doMes: StateFlow<List<Compromisso>> = combine(
        aplicacao.sessao.estado,
        diaEscolhido
    ) { sessao, dia -> sessao.profissionalId to dia }
        .flatMapLatest { (profissional, dia) ->
            profissional
                ?.let { aplicacao.repositorioDeCadastro.agendaDoMes(it, dia) }
                ?: flowOf(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    data class Estado(
        val mes: YearMonth = YearMonth.now(),
        val dia: LocalDate = LocalDate.now(),
        val diasComCompromisso: Set<Int> = emptySet(),
        val doDia: List<Compromisso> = emptyList()
    )

    val estado: StateFlow<Estado> = combine(doMes, diaEscolhido) { compromissos, dia ->
        Estado(
            mes = YearMonth.from(dia),
            dia = dia,
            diasComCompromisso = compromissos.map { it.quando.dayOfMonth }.toSet(),
            doDia = compromissos
                .filter { it.quando.toLocalDate() == dia }
                .sortedBy { it.quando }
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    fun escolher(dia: LocalDate) { diaEscolhido.value = dia }
    fun mesAnterior() { diaEscolhido.value = diaEscolhido.value.minusMonths(1).withDayOfMonth(1) }
    fun mesSeguinte() { diaEscolhido.value = diaEscolhido.value.plusMonths(1).withDayOfMonth(1) }
}

private val MESES = listOf(
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
)

@Composable
fun TelaAgenda(
    aoAbrirUnidade: () -> Unit,
    aoVoltar: (() -> Unit)? = null,
    aoNovoCompromisso: () -> Unit = {},
    aoReagendar: (br.com.saniflow.core.modelo.Id) -> Unit = {}
) {
    val modelo: ModeloDeAgenda = lembrarModelo { ModeloDeAgenda(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val mensagem by modelo.mensagem.collectAsStateWithLifecycle()
    val salvando by modelo.salvando.collectAsStateWithLifecycle()
    val podeEditar by modelo.podeEditar.collectAsStateWithLifecycle()
    val podeExcluir by modelo.podeExcluir.collectAsStateWithLifecycle()
    var selecionado by remember { mutableStateOf<Compromisso?>(null) }
    var excluindo by remember { mutableStateOf<Compromisso?>(null) }

    excluindo?.let { compromisso ->
        ConfirmacaoDeExclusao(
            titulo = "Excluir compromisso?",
            texto = "Use para compromisso lançado por engano. Ele sai da agenda e a exclusão fica registrada na trilha.",
            aoConfirmar = { excluindo = null; modelo.excluir(compromisso) },
            aoCancelar = { excluindo = null }
        )
    }
    val cores = LocalCores.current
    val hoje = LocalDate.now()

    selecionado?.let { compromisso ->
        AlertDialog(onDismissRequest = { selecionado = null },
            title = { Text("Atualizar compromisso") },
            text = { Column {
                Text(compromisso.observacao ?: compromisso.tipo.rotulo)
                Text("Situação atual: ${compromisso.situacao.rotulo}")
                SituacaoCompromisso.entries.filter { it != compromisso.situacao }.forEach { situacao ->
                    TextButton(enabled = !salvando, onClick = {
                        modelo.atualizar(compromisso, situacao)
                        selecionado = null
                    }) { Text(situacao.rotulo) }
                }
                TextButton(enabled = !salvando, onClick = { selecionado = null; aoReagendar(compromisso.id) }) {
                    Text("Reagendar data, duração ou responsável")
                }
                if (podeExcluir) TextButton(enabled = !salvando, onClick = { selecionado = null; excluindo = compromisso }) {
                    Text("Excluir compromisso", color = cores.critico)
                }
            } },
            confirmButton = { TextButton(onClick = { selecionado = null }) { Text("Voltar") } })
    }

    AreaResponsiva {
        val colunas = colunasDaArea()
        CabecalhoDeTela(
            titulo = "Agenda",
            subtitulo = "${MESES[estado.mes.monthValue - 1]} ${estado.mes.year}",
            aoVoltar = aoVoltar
        )

        LazyColumn(Modifier.fillMaxSize()) {
            mensagem?.let { texto -> item { Text(texto, Modifier.padding(Medidas.margem), style = MaterialTheme.typography.bodyMedium) } }
            if (podeEditar) item {
                Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(horizontal = Medidas.margem, vertical = 8.dp)) {
                    BotaoPrimario("Novo compromisso", habilitado = !salvando, aoTocar = aoNovoCompromisso)
                }
            }
            item {
                DuasColunasDaArea(mostrarApoioNoCompacto = false, principal = {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    TextButton(onClick = modelo::mesAnterior) { Text("‹ Anterior") }
                    TextButton(onClick = modelo::mesSeguinte) { Text("Próximo ›") }
                }

                BlocoDaArea(espacoInterno = 6.dp) { Calendario(
                    mes = estado.mes,
                    diaEscolhido = estado.dia,
                    hoje = hoje,
                    diasComCompromisso = estado.diasComCompromisso,
                    aoEscolher = modelo::escolher
                ) }

                }, apoio = {
                    SecaoDaArea("Resumo do dia", detalhe = "%02d/%02d/%04d".format(estado.dia.dayOfMonth, estado.dia.monthValue, estado.dia.year))
                    IndicadoresDaArea(listOf(estado.doDia.size.toString() to "Atendimentos", estado.doDia.count { it.situacao == SituacaoCompromisso.CONCLUIDA }.toString() to "Concluídos"))
                    TextButton(onClick = { modelo.escolher(hoje) }, modifier = Modifier.padding(horizontal = 20.dp)) { Text("Voltar para hoje") }
                })
                SecaoDaArea(
                    "%02d/%02d · %d compromisso(s)".format(
                        estado.dia.dayOfMonth, estado.dia.monthValue, estado.doDia.size
                    ),
                    Modifier.padding(Medidas.margem, Medidas.espaco)
                )
            }

            if (estado.doDia.isEmpty()) {
                item {
                    EstadoDaArea(
                        titulo = "Nenhum compromisso neste dia",
                        detalhe = "Os atendimentos atribuídos a você aparecem aqui."
                    )
                }
            } else {
                registrosEmColunas(estado.doDia, colunas, key = { it.id.valor }) { compromisso ->
                    CartaoDeRegistro(
                        icone = IconeDaArea.AGENDA,
                        titulo = "%02d:%02d · %s".format(
                            compromisso.quando.hour,
                            compromisso.quando.minute,
                            compromisso.tipo.rotulo
                        ),
                        detalhe = compromisso.observacao,
                        marcador = when (compromisso.situacao) {
                            SituacaoCompromisso.CONCLUIDA -> cores.ok
                            SituacaoCompromisso.CANCELADA -> cores.tinta4
                            else -> cores.acento
                        },
                        selo = {
                            Selo(
                                texto = compromisso.situacao.rotulo.lowercase(),
                                tom = when (compromisso.situacao) {
                                    SituacaoCompromisso.CONCLUIDA -> TomDeSelo.OK
                                    SituacaoCompromisso.CANCELADA -> TomDeSelo.NEUTRO
                                    else -> TomDeSelo.INFO
                                }
                            )
                        },
                        aoTocar = if (salvando) null else ({ modelo.abrirUnidade(compromisso, aoAbrirUnidade) })
                    )
                    if (podeEditar) {
                        TextButton(enabled = !salvando, onClick = { selecionado = compromisso },
                            modifier = Modifier.padding(horizontal = Medidas.margem)) { Text("Atualizar ou reagendar") }
                    }
                    Regua()
                }
                item { Spacer(Modifier.height(96.dp)) }
            }
        }
    }
}

@Composable
private fun Calendario(
    mes: YearMonth,
    diaEscolhido: LocalDate,
    hoje: LocalDate,
    diasComCompromisso: Set<Int>,
    aoEscolher: (LocalDate) -> Unit
) {
    val cores = LocalCores.current
    val primeiroDia = mes.atDay(1)
    // Domingo abre a semana, como no calendário brasileiro.
    val deslocamento = primeiroDia.dayOfWeek.value % 7
    val totalDeCelulas = deslocamento + mes.lengthOfMonth()
    val semanas = (totalDeCelulas + 6) / 7

    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth()) {
            listOf("D", "S", "T", "Q", "Q", "S", "S").forEach { letra ->
                Text(
                    letra,
                    Modifier.weight(1f),
                    style = MaterialTheme.typography.labelSmall,
                    color = cores.tinta3,
                    textAlign = TextAlign.Center
                )
            }
        }
        Spacer(Modifier.height(4.dp))

        repeat(semanas) { semana ->
            Row(Modifier.fillMaxWidth()) {
                repeat(7) { coluna ->
                    val numero = semana * 7 + coluna - deslocamento + 1
                    if (numero in 1..mes.lengthOfMonth()) {
                        val data = mes.atDay(numero)
                        DiaDoCalendario(
                            numero = numero,
                            escolhido = data == diaEscolhido,
                            hoje = data == hoje,
                            temCompromisso = numero in diasComCompromisso,
                            modifier = Modifier.weight(1f)
                        ) { aoEscolher(data) }
                    } else {
                        Box(Modifier.weight(1f).aspectRatio(1f))
                    }
                }
            }
        }
        Spacer(Modifier.height(Medidas.espaco))
    }
}

@Composable
private fun DiaDoCalendario(
    numero: Int,
    escolhido: Boolean,
    hoje: Boolean,
    temCompromisso: Boolean,
    modifier: Modifier = Modifier,
    aoTocar: () -> Unit
) {
    val cores = LocalCores.current
    Box(
        modifier
            .aspectRatio(1f)
            .padding(2.dp)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(if (escolhido) cores.acento else androidx.compose.ui.graphics.Color.Transparent)
            .clickable(onClick = aoTocar),
        contentAlignment = Alignment.Center
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                numero.toString(),
                style = MaterialTheme.typography.bodyMedium,
                color = when {
                    escolhido -> androidx.compose.ui.graphics.Color.White
                    hoje -> cores.acento
                    else -> cores.tinta2
                }
            )
            if (temCompromisso) {
                Box(
                    Modifier
                        .height(3.dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(if (escolhido) androidx.compose.ui.graphics.Color.White else cores.acento)
                        .fillMaxWidth(0.35f)
                )
            }
        }
    }
}
