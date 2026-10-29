package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.escala.PresencaNoTurno
import br.com.saniflow.dados.EscalaLocal
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.TextStyle
import java.util.Locale

/**
 * Minha escala (item 13 de docs/plano-ondas-1-4.md).
 *
 * Os turnos da pessoa, que a gestão monta no portal. No começo do turno ela
 * toca "Estou no turno" e o servidor grava a hora dele. Não é registro de ponto
 * (Portaria MTP 671/2021): não marca saída nem calcula horas. Sem sinal, a tela
 * mostra a última escala baixada; confirmar presença precisa de internet.
 */
@Composable
fun TelaMinhaEscala(aoVoltar: () -> Unit) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    var copia by remember { mutableStateOf<EscalaLocal.Copia?>(null) }
    var aviso by remember { mutableStateOf<String?>(null) }
    var carregou by remember { mutableStateOf(false) }
    val enviando = remember { mutableStateMapOf<String, Boolean>() }
    val erros = remember { mutableStateMapOf<String, String>() }

    suspend fun atualizar() {
        val credencial = app.repositorioDeAcesso.credencial()
        if (credencial == null) { aviso = if (copia == null) "Entre com sua conta para ver a sua escala." else null; carregou = true; return }
        app.api.baixarEscala(credencial)
            .onSuccess { copia = app.escalaLocal.guardar(it); aviso = null }
            .onFailure { aviso = if (copia == null) "Sem conexão. A escala aparece depois da primeira vez com internet." else "Sem conexão: mostrando a última escala baixada. Para confirmar presença é preciso internet." }
        carregou = true
    }

    LaunchedEffect(Unit) { copia = app.escalaLocal.ler(); atualizar() }

    fun confirmar(t: EscalaLocal.TurnoEscalado) {
        val credencial = app.repositorioDeAcesso.credencial() ?: run { erros[t.id] = "Entre com sua conta para confirmar presença."; return }
        enviando[t.id] = true; erros.remove(t.id)
        escopo.launch {
            app.api.confirmarPresenca(credencial, t.id)
                .onSuccess { p -> app.escalaLocal.marcarPresenca(p)?.let { copia = it } }
                .onFailure { falha -> erros[t.id] = mensagemDeConfirmacao(falha, "confirmar presença") }
            enviando.remove(t.id)
        }
    }

    MolduraDoFormulario(larguraMaxima = 900.dp) {
        CabecalhoDeTela("Minha escala", subtitulo = "Turnos e presença", aoVoltar = aoVoltar)
        val c = copia
        aviso?.let { Text(it, Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto), style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
        val hoje = LocalDate.now()
        when {
            c == null && !carregou -> EstadoVazio("Carregando a escala", "Buscando os seus turnos.")
            c == null -> Unit
            c.turnos.isEmpty() -> EstadoVazio("Nenhum turno nos próximos dias",
                "Quando a gestão montar a escala da sua unidade no portal, seus turnos aparecem aqui.")
            else -> LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(start = Medidas.margem, end = Medidas.margem, bottom = 96.dp)) {
                item { Text("Atualizada em ${c.atualizadaEm}", style = MaterialTheme.typography.labelSmall, color = cores.tinta3) }
                val proximos = c.turnos.filter { !it.dia.isBefore(hoje) }
                val passados = c.turnos.filter { it.dia.isBefore(hoje) }.reversed()
                if (proximos.isEmpty()) item { Text("Nenhum turno nos próximos dias.", style = MaterialTheme.typography.bodyMedium, color = cores.tinta2) }
                items(proximos, key = { it.id }) { t -> CartaoDoTurnoEscalado(t, enviando[t.id] == true, erros[t.id]) { confirmar(t) } }
                if (passados.isNotEmpty()) {
                    item { SecaoDoInicio("Últimos 7 dias") }
                    items(passados, key = { it.id }) { t -> CartaoDoTurnoEscalado(t, false, null) {} }
                }
                item {
                    Text("«Estou no turno» só confirma que você chegou, com a hora do servidor. Não é registro de ponto: não marca saída nem calcula horas.",
                        Modifier.padding(top = 6.dp), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                }
            }
        }
    }
}

private fun rotuloDoDia(dia: LocalDate, hoje: LocalDate): String = when (dia) {
    hoje -> "Hoje"
    hoje.plusDays(1) -> "Amanhã"
    else -> dia.dayOfWeek.getDisplayName(TextStyle.FULL, Locale.forLanguageTag("pt-BR")).replaceFirstChar { it.uppercase() }
}

@Composable
private fun CartaoDoTurnoEscalado(t: EscalaLocal.TurnoEscalado, enviando: Boolean, erro: String?, aoConfirmar: () -> Unit) {
    val cores = LocalCores.current
    val hoje = LocalDate.now()
    val situacao = EscalaLocal.situacao(t, LocalDateTime.now())
    CartaoDoInicio {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("${rotuloDoDia(t.dia, hoje)}, ${"%02d/%02d".format(t.dia.dayOfMonth, t.dia.monthValue)} · ${t.turnoDoNucleo.rotulo}", Modifier.weight(1f),
                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
            if (situacao != PresencaNoTurno.Situacao.PODE_CONFIRMAR) {
                Selo(PresencaNoTurno.frase(t.turnoDoNucleo, situacao, EscalaLocal.hora(t.presencaEm)), when (situacao) {
                    PresencaNoTurno.Situacao.CONFIRMADA -> TomDeSelo.OK
                    PresencaNoTurno.Situacao.JA_PASSOU -> TomDeSelo.ATENCAO
                    else -> TomDeSelo.NEUTRO
                })
            }
        }
        listOf(t.unidadeNome, t.funcao).filter { it.isNotBlank() }.takeIf { it.isNotEmpty() }?.let {
            Text(it.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
        if (situacao == PresencaNoTurno.Situacao.PODE_CONFIRMAR) {
            BotaoPrimario("Estou no turno", emAndamento = enviando, aoTocar = aoConfirmar)
            Text("Toque ao chegar. Confirmar precisa de internet.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
        erro?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
    }
}
