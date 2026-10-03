package br.com.saniflow.telas

import androidx.compose.foundation.layout.Column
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
import br.com.saniflow.SaniflowApp
import br.com.saniflow.dados.repositorio.RevisaoDePendencias
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.launch
import java.util.Locale

@Composable
fun PendenciasDeSincronizacao(aoFechar: () -> Unit) {
    val app = LocalContext.current.applicationContext as SaniflowApp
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
            } catch (falha: Exception) { erro = falha.message ?: "Não foi possível concluir a revisão. A pendência continua no aparelho." }
            finally { trabalhando = false }
        }
    }
    AlertDialog(onDismissRequest = { if (!trabalhando) aoFechar() }, title = { Text("Sincronização") }, text = {
        Column {
            erro?.let { Text(it) }
            if (minhas.isEmpty()) Text("Nenhuma alteração aguardando envio.")
            LazyColumn { items(minhas, key = { it.id }) { linha -> Column(Modifier.padding(vertical = 8.dp)) {
                Text(linha.entidade.lowercase(Locale.ROOT).replace('_', ' '))
                Text(linha.ultimoErro ?: "Aguardando conexão para enviar.")
                TextButton(onClick = { executar(linha.id, false) }, enabled = !trabalhando) { Text("Tentar enviar novamente") }
                if (linha.ultimoErro != null || linha.versaoBase == null) TextButton(onClick = { confirmar = linha.id }, enabled = !trabalhando && sessao?.emDemonstracao == false) {
                    Text("Arquivar e usar versão do servidor")
                }
            } } }
        }
    }, confirmButton = { TextButton(onClick = aoFechar, enabled = !trabalhando) { Text("Fechar") } })
    if (confirmar != null) AlertDialog(onDismissRequest = { confirmar = null }, title = { Text("Arquivar alteração?") },
        text = { Text("A alteração e as demais pendências deste registro ficarão arquivadas neste aparelho. O aplicativo carregará a versão atual do servidor.") },
        confirmButton = { TextButton(onClick = { val id = confirmar; confirmar = null; if (id != null) executar(id, true) }) { Text("Arquivar e carregar") } },
        dismissButton = { TextButton(onClick = { confirmar = null }) { Text("Manter minha alteração") } })
}
