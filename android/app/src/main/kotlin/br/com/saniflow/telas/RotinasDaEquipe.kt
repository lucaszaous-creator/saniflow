package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Schedule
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.checklist.ModelosDeVisita
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.rotinas.OcorrenciaDaRotina
import br.com.saniflow.core.rotinas.SituacaoDaRotina
import br.com.saniflow.dados.RotinasLocal
import br.com.saniflow.dados.rede.baixarRotinas
import br.com.saniflow.design.LocalCores
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * Rotinas da equipe com cobrança (G18): o cartão do Início quando uma rotina
 * programada pela gestão passou da tolerância sem começar. Lê a cópia do
 * aparelho, soma as visitas abertas aqui e atualiza em segundo plano; recalcula
 * a cada minuto, porque a pendência nasce com o relógio, não com um registro.
 */
@Composable
internal fun lembrarRotinasPendentes(): List<OcorrenciaDaRotina> {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val unidade = sessao?.unidadeAtual?.valor
    var lista by remember(unidade) { mutableStateOf<List<OcorrenciaDaRotina>>(emptyList()) }
    LaunchedEffect(unidade) {
        if (unidade == null) return@LaunchedEffect
        val local = RotinasLocal(app) { app.sessao.escopoDoBanco }
        suspend fun calcular(dados: RotinasLocal.RotinasJson) {
            val visitas = runCatching { app.repositorioDeVisitas.daUnidade(Id(unidade)).first() }.getOrDefault(emptyList())
            lista = RotinasLocal.ocorrencias(dados, unidade, visitas.map { it.roteiroId.valor to it.iniciadaEm }, Instant.now())
                .filter { it.situacao == SituacaoDaRotina.ATRASADA }
        }
        local.ler()?.let { calcular(it.dados) }
        app.repositorioDeAcesso.credencial()?.let { credencial ->
            app.api.baixarRotinas(credencial).onSuccess { calcular(local.guardar(it).dados) }
        }
        while (true) {
            delay(60_000)
            local.ler()?.let { calcular(it.dados) }
        }
    }
    return lista
}

/**
 * Cartão compacto: a rotina atrasada e, para quem conduz visita, o botão que
 * abre a visita com o modelo da rotina (com check-in). A equipe da cozinha vê a
 * cobrança e quem inicia: visita é da responsável técnica ou da nutricionista.
 */
@Composable
internal fun CartaoDeRotinasPendentes(pendencias: List<OcorrenciaDaRotina>, aoAbrirVisita: (Id) -> Unit) {
    val cores = LocalCores.current
    val app = LocalContext.current.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val conduz = sessao?.perfil?.conduzVisita == true
    val escopo = rememberCoroutineScope()
    val antesDeIniciar = lembrarPedidoDeLocalizacao()
    var aviso by remember { mutableStateOf<String?>(null) }
    var abrindo by remember { mutableStateOf(false) }
    val primeira = pendencias.first()
    val titulo = if (pendencias.size == 1) primeira.titulo else "${pendencias.size} rotinas não iniciadas"
    val detalhe = if (pendencias.size == 1) primeira.detalhe else "${primeira.titulo} · ${primeira.detalhe}"
    val iniciar: () -> Unit = {
        if (!abrindo) antesDeIniciar {
            abrindo = true; aviso = null
            escopo.launch {
                try {
                    val todos = app.repositorioDeModelos.todosAgora()
                    val modelo = ModelosDeVisita.vigentes(todos).firstOrNull { it.id.valor.lowercase() in primeira.rotina.roteiroIds.map(String::lowercase) }
                    if (modelo == null) aviso = "O modelo desta rotina ainda não chegou a este aparelho. Sincronize e tente de novo."
                    else aoAbrirVisita(CheckInNoAparelho.abrirVisita(app, modelo).id)
                } catch (cancelado: kotlinx.coroutines.CancellationException) {
                    throw cancelado
                } catch (erro: Exception) {
                    aviso = erro.message ?: "Não foi possível iniciar a rotina. Tente de novo."
                } finally { abrindo = false }
            }
        }
    }
    CartaoDoInicio(descricao = "$titulo. $detalhe.") {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            IconeDaLinha(Icons.Outlined.Schedule, cores.critico, cores.criticoFundo)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(titulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                Text(detalhe, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                if (!conduz) Text("Quem inicia: a responsável técnica ou a nutricionista.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
            if (conduz) BotaoDaLinha(if (abrindo) "Abrindo…" else "Iniciar", primario = true, aoTocar = iniciar)
        }
        aviso?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
    }
}
