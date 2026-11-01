package br.com.saniflow.telas

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Thermostat
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch

/**
 * Equipamentos da unidade: geladeiras, freezers e câmaras que recebem medição.
 *
 * Mesmas regras do cadastro do portal. Equipamento inativo deixa de pedir
 * medição, mas as leituras já registradas continuam no histórico.
 */
@Composable
fun TelaEquipamentos(aoAbrir: (Id?) -> Unit, aoVoltar: () -> Unit, aoAbrirManutencao: (Id) -> Unit = {}) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val unidade = sessao?.unidadeAtual
    val equipamentos by remember(unidade) {
        unidade?.let { app.repositorioDeGestao.equipamentos(it) } ?: flowOf(emptyList())
    }.collectAsState(initial = emptyList())
    val podeGerir = sessao?.perfil?.veCusto == true
    val cores = LocalCores.current

    AreaResponsiva {
        CabecalhoDeTela(titulo = "Equipamentos", subtitulo = sessao?.nomeDaUnidadeAtual, aoVoltar = aoVoltar)
        LazyColumn(Modifier.fillMaxSize()) {
            if (podeGerir) item {
                Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp)) {
                    BotaoPrimario("Cadastrar equipamento") { aoAbrir(null) }
                }
            }
            if (equipamentos.isEmpty()) item {
                EstadoDaArea("Nenhum equipamento", "Cadastre geladeiras, freezers e câmaras para registrar temperaturas.", icone = IconeDaArea.TEMPERATURA)
            }
            items(equipamentos, key = { it.id.valor }) { equipamento ->
                CartaoDeRegistro(
                    icone = IconeDaArea.TEMPERATURA,
                    titulo = equipamento.nome,
                    detalhe = "${equipamento.faixa.minimo ?: "—"} a ${equipamento.faixa.maximo ?: "—"} °C · " +
                        equipamento.turnosObrigatorios.sortedBy { it.ordinal }.joinToString(", ") { it.rotulo },
                    marcador = if (equipamento.ativo) cores.ok else cores.tinta4,
                    selo = { Selo(if (equipamento.ativo) "ativo" else "inativo", if (equipamento.ativo) TomDeSelo.OK else TomDeSelo.NEUTRO) },
                    // Toque abre manutenção, chamados e calibração (G9); a gestão edita o cadastro de lá.
                    aoTocar = { aoAbrirManutencao(equipamento.id) }
                )
            }
            item { Spacer(Modifier.height(96.dp)) }
        }
    }
}

class ModeloDeEquipamento(private val app: SaniflowApp) : ViewModel() {
    data class Estado(
        val carregado: Boolean = false,
        val nome: String = "",
        val minimo: String = "",
        val maximo: String = "",
        val turnos: Set<Turno> = setOf(Turno.MANHA, Turno.TARDE),
        val ativo: Boolean = true,
        val salvando: Boolean = false,
        val salvo: Boolean = false,
        val erro: String? = null
    )

    private val interno = MutableStateFlow(Estado())
    val estado = interno.asStateFlow()
    private var preparado = false

    fun preparar(id: Id?) {
        if (preparado) return
        preparado = true
        viewModelScope.launch {
            val existente = id?.let { app.repositorioDeGestao.equipamento(it) }
            fun texto(v: Double?) = v?.let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString().replace('.', ',') }.orEmpty()
            interno.value = if (existente == null) Estado(carregado = true) else Estado(
                carregado = true, nome = existente.nome, minimo = texto(existente.faixa.minimo), maximo = texto(existente.faixa.maximo),
                turnos = existente.turnosObrigatorios, ativo = existente.ativo
            )
        }
    }

    fun atualizar(transformar: (Estado) -> Estado) {
        if (!interno.value.salvando && !interno.value.salvo) interno.value = transformar(interno.value).copy(erro = null)
    }

    fun salvar(id: Id?) {
        val atual = interno.value
        if (atual.salvando || atual.salvo) return
        val minimo = atual.minimo.trim().replace(',', '.').toDoubleOrNull()
        val maximo = atual.maximo.trim().replace(',', '.').toDoubleOrNull()
        if (minimo == null || maximo == null) {
            interno.value = atual.copy(erro = "Informe o mínimo e o máximo da faixa, em °C.")
            return
        }
        interno.value = atual.copy(salvando = true)
        viewModelScope.launch {
            try {
                val sessao = app.estadoDaSessao()
                val unidade = requireNotNull(sessao.unidadeAtual) { "Escolha a unidade antes de cadastrar o equipamento." }
                app.repositorioDeGestao.salvarEquipamento(id, unidade, atual.nome, minimo, maximo, atual.turnos, atual.ativo, sessao.autoria())
                interno.value = interno.value.copy(salvo = true)
                TrabalhoDeSincronizacao.agora(app)
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (falha: Exception) {
                interno.value = interno.value.copy(erro = falha.message ?: "Não foi possível salvar o equipamento.")
            } finally {
                interno.value = interno.value.copy(salvando = false)
            }
        }
    }
}

@Composable
fun TelaEquipamento(equipamentoId: Id?, aoSalvar: () -> Unit, aoVoltar: () -> Unit) {
    val modelo: ModeloDeEquipamento = lembrarModelo { ModeloDeEquipamento(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    LaunchedEffect(equipamentoId) { modelo.preparar(equipamentoId) }
    LaunchedEffect(estado.salvo) { if (estado.salvo) aoSalvar() }

    MolduraDoFormulario(larguraMaxima = 720.dp, modifier = Modifier.fillMaxSize().background(cores.papel2)
        .windowInsetsPadding(WindowInsets.safeDrawing)) { _ ->
        CabecalhoDeTela(titulo = if (equipamentoId == null) "Cadastrar equipamento" else "Editar equipamento",
            subtitulo = "Faixa e turnos de medição", aoVoltar = aoVoltar)
        if (!estado.carregado) {
            EstadoVazio("Carregando", "Preparando o cadastro.")
            return@MolduraDoFormulario
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(Medidas.margem),
            verticalArrangement = Arrangement.spacedBy(Medidas.espaco)) {
            SecaoDeFormulario("Equipamento", icone = Icons.Outlined.Thermostat) {
                CampoDeFormulario(rotulo = "Nome", valor = estado.nome, aoMudar = { valor -> modelo.atualizar { it.copy(nome = valor) } },
                    dica = "Câmara fria 01")
                Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                    CampoDeFormulario(rotulo = "Mínimo (°C)", valor = estado.minimo, aoMudar = { valor -> modelo.atualizar { it.copy(minimo = valor) } },
                        modifier = Modifier.weight(1f), dica = "0", teclado = KeyboardType.Text)
                    CampoDeFormulario(rotulo = "Máximo (°C)", valor = estado.maximo, aoMudar = { valor -> modelo.atualizar { it.copy(maximo = valor) } },
                        modifier = Modifier.weight(1f), dica = "5", teclado = KeyboardType.Text)
                }
                Text("Turnos obrigatórios", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
                Turno.entries.forEach { turno ->
                    LinhaDeChave(turno.rotulo, turno in estado.turnos) { ligado ->
                        modelo.atualizar { it.copy(turnos = if (ligado) it.turnos + turno else it.turnos - turno) }
                    }
                }
                LinhaDeChave("Ativo", estado.ativo, apoio = "Inativo deixa de receber novas medições; o histórico fica.") { ligado ->
                    modelo.atualizar { it.copy(ativo = ligado) }
                }
            }
            Text("Alterações valem para novas medições; os resultados já registrados permanecem no histórico.",
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            estado.erro?.let { AvisoDeFormulario(it) }
        }
        Column(Modifier.align(Alignment.End).widthIn(max = 420.dp).fillMaxWidth().padding(Medidas.margem)) {
            BotaoPrimario(if (estado.salvando) "Salvando…" else "Salvar equipamento", habilitado = !estado.salvando && !estado.salvo,
                emAndamento = estado.salvando) { modelo.salvar(equipamentoId) }
        }
    }
}
