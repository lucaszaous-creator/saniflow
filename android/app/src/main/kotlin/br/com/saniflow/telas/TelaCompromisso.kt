package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.SituacaoCompromisso
import br.com.saniflow.core.modelo.TipoCompromisso
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime

/**
 * Agendar ou reagendar um compromisso: os mesmos campos do portal.
 *
 * Reagendar muda data, horário, duração e responsável; a unidade fica, porque
 * mudar de unidade é outro compromisso.
 */
class ModeloDeCompromisso(private val app: SaniflowApp) : ViewModel() {
    data class Estado(
        val carregado: Boolean = false,
        val existente: Boolean = false,
        val unidades: List<Pair<String, String>> = emptyList(),
        val responsaveis: List<Pair<String, String>> = emptyList(),
        val unidadeId: String? = null,
        val profissionalId: String? = null,
        val descricao: String = "",
        val data: String = LocalDate.now().emTexto(),
        val hora: String = "09:00",
        val duracao: String = "90",
        val tipo: TipoCompromisso = TipoCompromisso.VISITA_TECNICA,
        val situacao: SituacaoCompromisso = SituacaoCompromisso.AGENDADA,
        val salvando: Boolean = false,
        val salvo: Boolean = false,
        val erro: String? = null
    )

    private val interno = MutableStateFlow(Estado())
    val estado = interno.asStateFlow()
    private var preparado: Id? = null
    private var preparadoNovo = false

    fun preparar(id: Id?) {
        if ((id == null && preparadoNovo) || (id != null && preparado == id)) return
        preparado = id; preparadoNovo = id == null
        viewModelScope.launch {
            val sessao = app.estadoDaSessao()
            val unidades = app.banco.cadastroDao().unidadesAgora().map { it.id to it.nome }
            val existente = id?.let { app.repositorioDeGestao.compromisso(it) }
            val unidade = existente?.unidadeId ?: sessao.unidadeAtual?.valor ?: unidades.firstOrNull()?.first
            interno.value = Estado(
                carregado = true,
                existente = existente != null,
                unidades = unidades,
                responsaveis = unidade?.let { responsaveis(it) }.orEmpty(),
                unidadeId = unidade,
                profissionalId = existente?.profissionalId ?: sessao.profissionalId?.valor,
                descricao = existente?.observacao.orEmpty(),
                data = existente?.quando?.toLocalDate()?.emTexto() ?: LocalDate.now().emTexto(),
                hora = existente?.quando?.toLocalTime()?.emTexto() ?: "09:00",
                duracao = existente?.duracaoEmMinutos?.toString() ?: "90",
                tipo = existente?.tipo?.let { runCatching { TipoCompromisso.valueOf(it) }.getOrNull() } ?: TipoCompromisso.VISITA_TECNICA,
                situacao = existente?.situacao?.let { runCatching { SituacaoCompromisso.valueOf(it) }.getOrNull() } ?: SituacaoCompromisso.AGENDADA
            )
        }
    }

    private suspend fun responsaveis(unidade: String) =
        app.repositorioDeGestao.responsaveisDaUnidade(Id(unidade)).map { it.first.valor to it.second }

    fun atualizar(transformar: (Estado) -> Estado) {
        if (!interno.value.salvando && !interno.value.salvo) interno.value = transformar(interno.value).copy(erro = null)
    }

    fun escolherUnidade(unidade: String) {
        atualizar { it.copy(unidadeId = unidade) }
        viewModelScope.launch {
            val lista = responsaveis(unidade)
            interno.value = interno.value.copy(responsaveis = lista,
                profissionalId = interno.value.profissionalId?.takeIf { atual -> lista.any { it.first == atual } })
        }
    }

    fun salvar(id: Id?) {
        val atual = interno.value
        if (atual.salvando || atual.salvo) return
        val data = lerData(atual.data)
        val hora = lerHora(atual.hora)
        val duracao = atual.duracao.trim().toIntOrNull()
        val erro = when {
            atual.unidadeId == null -> "Escolha a unidade."
            atual.profissionalId == null -> "Escolha o responsável."
            data == null -> "Informe a data como 28/10/2026."
            hora == null -> "Informe o horário como 09:30."
            duracao == null -> "Informe a duração em minutos."
            else -> null
        }
        if (erro != null) { interno.value = atual.copy(erro = erro); return }
        interno.value = atual.copy(salvando = true, erro = null)
        viewModelScope.launch {
            try {
                app.repositorioDeGestao.salvarCompromisso(
                    id = id,
                    unidadeId = Id(atual.unidadeId!!),
                    profissionalId = Id(atual.profissionalId!!),
                    quando = data!!.atTime(hora ?: LocalTime.of(9, 0)),
                    duracaoEmMinutos = duracao!!,
                    tipo = atual.tipo,
                    situacao = atual.situacao,
                    observacao = atual.descricao,
                    autoria = app.estadoDaSessao().autoria()
                )
                interno.value = interno.value.copy(salvo = true)
                TrabalhoDeSincronizacao.agora(app)
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (falha: Exception) {
                interno.value = interno.value.copy(erro = falha.message ?: "Não foi possível salvar o compromisso.")
            } finally {
                interno.value = interno.value.copy(salvando = false)
            }
        }
    }
}

@Composable
fun TelaCompromisso(compromissoId: Id?, aoSalvar: () -> Unit, aoVoltar: () -> Unit) {
    val modelo: ModeloDeCompromisso = lembrarModelo { ModeloDeCompromisso(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    LaunchedEffect(compromissoId) { modelo.preparar(compromissoId) }
    LaunchedEffect(estado.salvo) { if (estado.salvo) aoSalvar() }

    MolduraDoFormulario(larguraMaxima = 720.dp, modifier = Modifier.fillMaxSize().background(cores.papel2)
        .windowInsetsPadding(WindowInsets.safeDrawing)) { _ ->
        CabecalhoDeTela(
            titulo = if (compromissoId == null) "Novo compromisso" else "Reagendar compromisso",
            subtitulo = "Agenda da unidade",
            aoVoltar = aoVoltar
        )
        if (!estado.carregado) {
            EstadoVazio("Carregando", "Preparando a agenda.")
            return@MolduraDoFormulario
        }
        if (compromissoId != null && !estado.existente) {
            EstadoVazio("Compromisso indisponível", "Sincronize a agenda e tente novamente.")
            return@MolduraDoFormulario
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(Medidas.margem),
            verticalArrangement = Arrangement.spacedBy(Medidas.espaco)) {
            SecaoDeFormulario("Compromisso", icone = Icons.Outlined.CalendarMonth) {
                CampoDeFormulario(rotulo = "Descrição", valor = estado.descricao,
                    aoMudar = { valor -> modelo.atualizar { it.copy(descricao = valor) } }, dica = "Visita de acompanhamento")
                if (compromissoId == null) {
                    SeletorDeLista("Unidade", estado.unidades.firstOrNull { it.first == estado.unidadeId }, estado.unidades,
                        aoEscolher = modelo::escolherUnidade, textoVazio = "Escolha a unidade")
                } else {
                    Text("Unidade: ${estado.unidades.firstOrNull { it.first == estado.unidadeId }?.second.orEmpty()}",
                        style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                }
                SeletorDeLista("Responsável", estado.responsaveis.firstOrNull { it.first == estado.profissionalId }, estado.responsaveis,
                    aoEscolher = { valor -> modelo.atualizar { it.copy(profissionalId = valor) } }, textoVazio = "Escolha o responsável")
                Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                    CampoDeFormulario(rotulo = "Data", valor = estado.data, aoMudar = { valor -> modelo.atualizar { it.copy(data = valor) } },
                        modifier = Modifier.weight(1f), dica = "28/10/2026")
                    CampoDeFormulario(rotulo = "Horário", valor = estado.hora, aoMudar = { valor -> modelo.atualizar { it.copy(hora = valor) } },
                        modifier = Modifier.weight(1f), dica = "09:00")
                }
                CampoDeFormulario(rotulo = "Duração em minutos", valor = estado.duracao,
                    aoMudar = { valor -> modelo.atualizar { it.copy(duracao = valor) } }, dica = "90", teclado = KeyboardType.Number)
                Text("Tipo", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                SeletorDeOpcoes(TipoCompromisso.entries, estado.tipo, { it.rotulo }) { valor -> modelo.atualizar { it.copy(tipo = valor) } }
                Text("Situação", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                SeletorDeOpcoes(SituacaoCompromisso.entries, estado.situacao, { it.rotulo }) { valor -> modelo.atualizar { it.copy(situacao = valor) } }
            }
            Text("A situação é registrada pela equipe. Passar da data prevista não conclui o compromisso.",
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            estado.erro?.let { AvisoDeFormulario(it) }
        }
        Column(Modifier.align(Alignment.End).widthIn(max = 420.dp).fillMaxWidth().padding(Medidas.margem)) {
            BotaoPrimario(if (estado.salvando) "Salvando…" else "Salvar compromisso", habilitado = !estado.salvando && !estado.salvo,
                emAndamento = estado.salvando) { modelo.salvar(compromissoId) }
        }
    }
}
