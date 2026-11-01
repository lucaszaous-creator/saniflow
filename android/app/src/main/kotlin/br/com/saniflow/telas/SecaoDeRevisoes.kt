package br.com.saniflow.telas

import br.com.saniflow.design.Monoespacada
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.formatarTemperatura
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.launch

/**
 * Ações corretivas e a decisão da gestão (onda 3, item 10).
 *
 * A medição com ação é imutável no servidor: a decisão vem à parte, de
 * `/v1/revisoes-de-acao`. A RT e a nutricionista aprovam ou devolvem aqui; a
 * equipe vê o estado e, quando devolvida, o motivo e o que fazer: uma nova
 * medição com a nova ação. Precisa de rede; sem ela, a seção diz isso.
 */
@Composable
internal fun SecaoDeRevisoes(app: SaniflowApp, leituras: List<MedicaoDeTemperatura>, gestao: Boolean) {
    val comAcao = leituras.filter { it.desvio && it.acaoCorretiva != null }
    if (comAcao.isEmpty()) return
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    var revisoes by remember { mutableStateOf<Map<String, ApiSaniflow.RevisaoJson>?>(null) }
    var aviso by remember { mutableStateOf<String?>(null) }
    var devolvendo by remember { mutableStateOf<MedicaoDeTemperatura?>(null) }
    var tentativa by remember { mutableStateOf(0) }

    LaunchedEffect(tentativa, comAcao.map { it.id }) {
        val credencial = app.repositorioDeAcesso.credencial() ?: return@LaunchedEffect
        app.api.lerRevisoes(credencial)
            .onSuccess { lista -> revisoes = lista.associateBy { it.registroId }; aviso = null }
            .onFailure { aviso = "Sem conexão: a decisão da gestão aparece quando houver internet." }
    }

    fun decidir(m: MedicaoDeTemperatura, decisao: String, motivo: String) {
        val credencial = app.repositorioDeAcesso.credencial() ?: return
        escopo.launch {
            app.api.revisarAcao(credencial, m.id.valor, revisoes?.get(m.id.valor)?.versao ?: 0, decisao, motivo)
                .onSuccess { r -> revisoes = (revisoes.orEmpty() + (r.registroId to r)); aviso = null }
                .onFailure { aviso = if (it is java.io.IOException) "Sem conexão. A decisão não foi registrada." else "Não foi possível registrar a decisão. Recarregue e tente de novo." }
        }
    }

    Column(Modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = Medidas.espaco), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(if (gestao) "Ações corretivas para aprovar" else "Ações corretivas registradas", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
        aviso?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
        comAcao.forEach { m ->
            val r = revisoes?.get(m.id.valor)
            CartaoDoInicio {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Column(Modifier.weight(1f)) {
                        // A leitura em mono, como em toda tela de temperatura.
                        Text(buildAnnotatedString {
                            append("${m.nomeDoEquipamento} · ")
                            withStyle(SpanStyle(fontFamily = Monoespacada)) { append(formatarTemperatura(m.leitura)) }
                        }, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                        Text("Ação: ${m.acaoCorretiva?.descricao}", style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                    }
                    when {
                        revisoes == null -> Unit
                        r == null -> Selo("Aguardando aprovação", TomDeSelo.ATENCAO)
                        r.decisao == "APROVADA" -> Selo("Aprovada", TomDeSelo.OK)
                        else -> Selo("Devolvida", TomDeSelo.CRITICO)
                    }
                }
                if (r?.decisao == "DEVOLVIDA") Text("${r.decididoPorNome}: ${r.motivo}. Registre uma nova medição com a nova ação.",
                    style = MaterialTheme.typography.bodySmall, color = cores.critico)
                if (r?.decisao == "APROVADA") Text("Aprovada por ${r.decididoPorNome}.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                if (gestao && revisoes != null && r == null) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    BotaoDaLinha("Aprovar", primario = true) { decidir(m, "APROVADA", "") }
                    BotaoDaLinha("Devolver") { devolvendo = m }
                }
            }
        }
    }

    devolvendo?.let { m ->
        var motivo by remember(m.id) { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { devolvendo = null },
            title = { Text("Devolver ação corretiva") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("A leitura e a ação ficam como estão. A equipe vê o motivo e registra uma nova medição com a nova ação.", style = MaterialTheme.typography.bodySmall)
                    OutlinedTextField(motivo, { if (it.length <= 300) motivo = it }, label = { Text("O que precisa ser feito?") }, minLines = 2)
                }
            },
            confirmButton = { TextButton(enabled = motivo.trim().length >= 3, onClick = { decidir(m, "DEVOLVIDA", motivo.trim()); devolvendo = null }) { Text("Devolver") } },
            dismissButton = { TextButton(onClick = { devolvendo = null }) { Text("Cancelar") } }
        )
    }
}
