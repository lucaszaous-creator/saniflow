package br.com.saniflow.telas

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.animation.animateContentSize
import androidx.compose.ui.Alignment
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import br.com.saniflow.core.sync.MotivoDeRecusa
import br.com.saniflow.SaniflowApp
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.MarcaSaniflow
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.dados.repositorio.RevisaoDePendencias
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.launch
import java.util.Locale

@Composable
fun PendenciasDeSincronizacao(aoFechar: () -> Unit) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val cores = LocalCores.current
    val sessao by app.sessao.estado.collectAsStateWithLifecycle(initialValue = null)
    val banco = app.banco
    val fila by remember(banco) { banco.sincronizacaoDao().observarPendentes() }.collectAsStateWithLifecycle(initialValue = emptyList())
    val escopo = rememberCoroutineScope()
    var confirmar by remember { mutableStateOf<String?>(null) }
    var trabalhando by remember { mutableStateOf(false) }
    var erro by remember { mutableStateOf<String?>(null) }
    val minhas = fila.filter { it.autorId == sessao?.profissionalId?.valor }
    fun executar(id: String, arquivar: Boolean) {
        if (trabalhando) return
        trabalhando = true
        erro = null
        escopo.launch {
            try {
                val atual = app.estadoDaSessao()
                val credencial = requireNotNull(app.credencialDeSincronizacao()) { "Entre novamente para revisar as pendências." }
                val revisao = RevisaoDePendencias(app, banco, app.api, credencial, atual) {
                    val ativa = app.estadoDaSessao()
                    ativa.autenticado && !ativa.emDemonstracao && ativa.profissionalId == atual.profissionalId && app.banco === banco
                }
                if (arquivar) revisao.arquivarERecarregar(id) else revisao.tentarNovamente(id)
                TrabalhoDeSincronizacao.agora(app)
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (falha: Exception) { erro = falha.message ?: "Não foi possível concluir a revisão. A pendência continua no aparelho." }
            finally { trabalhando = false }
        }
    }
    AlertDialog(onDismissRequest = { if (!trabalhando) aoFechar() }, icon = { MarcaSaniflow(tamanho = 28.dp) },
        title = { Text("Sincronização") }, text = {
        Column(Modifier.animateContentSize(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            erro?.let { AvisoDeFormulario(it) }
            if (trabalhando) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                CircularProgressIndicator(Modifier.size(18.dp), color = cores.acento, strokeWidth = 2.dp)
                Text("Revisando seu registro…", style = MaterialTheme.typography.bodySmall)
            }
            if (minhas.isEmpty()) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(Icons.Outlined.CheckCircle, null, tint = cores.ok)
                Text("Nenhuma alteração aguardando envio.", style = MaterialTheme.typography.bodyMedium)
            }
            LazyColumn(Modifier.heightIn(max = 320.dp)) { items(minhas, key = { it.id }) { linha -> Column(Modifier.padding(vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(if (linha.ultimoErro == null) Icons.Outlined.Sync else Icons.Outlined.WarningAmber, null,
                        tint = if (linha.ultimoErro == null) cores.acento else cores.atencao, modifier = Modifier.size(18.dp))
                    Text(linha.entidade.lowercase(Locale.ROOT).replace('_', ' ').replaceFirstChar { it.titlecase(Locale.ROOT) },
                        style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                }
                Text(linha.ultimoErro?.let(MotivoDeRecusa::mensagem) ?: "Aguardando conexão para enviar.",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                TextButton(onClick = { executar(linha.id, false) }, enabled = !trabalhando) { Text("Tentar enviar novamente") }
                // Recusa por assinatura não é conflito: arquivar descartaria um registro que vale assim que o plano voltar.
                if ((linha.ultimoErro != null || linha.versaoBase == null) && !MotivoDeRecusa.ehDeAssinatura(linha.ultimoErro)) TextButton(onClick = { confirmar = linha.id }, enabled = !trabalhando && sessao?.emDemonstracao == false) {
                    Text("Arquivar e usar versão do servidor")
                }
                HorizontalDivider(color = cores.linha2)
            } } }
        }
    }, confirmButton = { TextButton(onClick = aoFechar, enabled = !trabalhando) { Text("Fechar") } })
    if (confirmar != null) AlertDialog(onDismissRequest = { confirmar = null }, title = { Text("Arquivar alteração?") },
        text = { Text("A alteração e as demais pendências deste registro ficarão arquivadas neste aparelho. O aplicativo carregará a versão atual do servidor.") },
        confirmButton = { TextButton(onClick = { val id = confirmar; confirmar = null; if (id != null) executar(id, true) }) { Text("Arquivar e carregar") } },
        dismissButton = { TextButton(onClick = { confirmar = null }) { Text("Manter minha alteração") } })
}
