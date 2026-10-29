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
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.dados.MuralLocal
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.launch

/** A frase da tela para uma falha de rede ou recusa do servidor ao confirmar algo. */
internal fun mensagemDeConfirmacao(falha: Throwable, acao: String): String = when {
    falha is ApiSaniflow.FalhaComMensagem && falha.status == 401 -> "Sua sessão venceu neste aparelho. Entre de novo para $acao."
    falha is ApiSaniflow.FalhaComMensagem && !falha.mensagem.isNullOrBlank() -> falha.mensagem
    falha is ApiSaniflow.FalhaComMensagem -> "O servidor não respondeu agora. Tente de novo em instantes."
    else -> "Sem conexão. Para $acao é preciso internet; tente de novo quando o sinal voltar."
}

/**
 * Mural de avisos (item 11 de docs/plano-ondas-1-4.md).
 *
 * A consultoria publica no portal; aqui a equipe da cozinha e o cliente leem e
 * tocam "Li e entendi". Sem sinal, a tela mostra o último mural baixado; a
 * confirmação precisa de internet, porque é o servidor que grava a hora e
 * confere se o aviso não mudou. A gestão vê quantas pessoas já confirmaram.
 */
@Composable
fun TelaMural(aoVoltar: () -> Unit) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    var copia by remember { mutableStateOf<MuralLocal.Copia?>(null) }
    var aviso by remember { mutableStateOf<String?>(null) }
    var carregou by remember { mutableStateOf(false) }
    val enviando = remember { mutableStateMapOf<String, Boolean>() }
    val erros = remember { mutableStateMapOf<String, String>() }

    suspend fun atualizar() {
        val credencial = app.repositorioDeAcesso.credencial()
        if (credencial == null) { aviso = if (copia == null) "Entre com sua conta para ver o mural." else null; carregou = true; return }
        app.api.baixarMural(credencial)
            .onSuccess { copia = app.muralLocal.guardar(it); aviso = null }
            .onFailure { aviso = if (copia == null) "Sem conexão. O mural aparece depois da primeira vez com internet." else "Sem conexão: mostrando o último mural baixado. Para confirmar a leitura é preciso internet." }
        carregou = true
    }

    LaunchedEffect(Unit) { copia = app.muralLocal.ler(); atualizar() }

    fun confirmar(a: MuralLocal.Aviso) {
        val credencial = app.repositorioDeAcesso.credencial() ?: run { erros[a.id] = "Entre com sua conta para confirmar a leitura."; return }
        enviando[a.id] = true; erros.remove(a.id)
        escopo.launch {
            app.api.confirmarLeitura(credencial, a.id, a.versao)
                .onSuccess { leitura -> app.muralLocal.marcarLido(leitura)?.let { copia = it } }
                .onFailure { falha ->
                    erros[a.id] = mensagemDeConfirmacao(falha, "confirmar a leitura")
                    // Aviso alterado ou encerrado: traz a versão atual para a pessoa ler de novo.
                    if (falha is ApiSaniflow.FalhaComMensagem && falha.status in setOf(400, 409)) atualizar()
                }
            enviando.remove(a.id)
        }
    }

    MolduraDoFormulario(larguraMaxima = 900.dp) {
        CabecalhoDeTela("Mural", subtitulo = "Avisos da consultoria", aoVoltar = aoVoltar)
        val c = copia
        aviso?.let { Text(it, Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto), style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
        when {
            c == null && !carregou -> EstadoVazio("Carregando o mural", "Buscando os avisos da sua unidade.")
            c == null -> Unit
            MuralLocal.ordenados(c).isEmpty() -> EstadoVazio("Nenhum aviso em vigor",
                if (c.gestao) "Publique avisos no portal, em Mural. A equipe e os clientes confirmam a leitura aqui no app." else "Quando a consultoria publicar um aviso para a sua unidade, ele aparece aqui.")
            else -> LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(start = Medidas.margem, end = Medidas.margem, bottom = 96.dp)) {
                item {
                    val faltam = MuralLocal.naoLidos(c)
                    Text(listOfNotNull(
                        "Atualizado em ${c.atualizadaEm}",
                        if (!c.gestao && faltam > 0) (if (faltam == 1) "1 aviso para confirmar" else "$faltam avisos para confirmar") else null,
                        if (c.gestao) "Publique e encerre avisos no portal" else null
                    ).joinToString(" · "), style = MaterialTheme.typography.labelSmall, color = cores.tinta3)
                }
                items(MuralLocal.ordenados(c), key = { it.id }) { a ->
                    CartaoDoAviso(a, c.gestao, enviando[a.id] == true, erros[a.id]) { confirmar(a) }
                }
            }
        }
    }
}

@Composable
private fun CartaoDoAviso(a: MuralLocal.Aviso, gestao: Boolean, enviando: Boolean, erro: String?, aoConfirmar: () -> Unit) {
    val cores = LocalCores.current
    CartaoDoInicio {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(a.titulo, Modifier.weight(1f).semantics { heading() },
                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
            if (a.importante) Selo("Importante", TomDeSelo.ATENCAO)
        }
        Text(listOfNotNull(a.unidadeNome ?: "Todas as unidades", "publicado em ${MuralLocal.quando(a.publicadoEm)}",
            a.autorNome.ifBlank { null }?.let { "por $it" }, a.validoAte?.let { "válido até ${MuralLocal.dia(it)}" }).joinToString(" · "),
            style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        Text(a.texto, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
        if (gestao) {
            val lista = a.leitura.orEmpty()
            val lidos = lista.count { it.lidoEm != null }
            Text(if (lista.isEmpty()) "Ninguém recebe este aviso ainda." else "$lidos de ${lista.size} ${if (lista.size == 1) "pessoa confirmou" else "pessoas confirmaram"} a leitura",
                style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
            lista.filter { it.lidoEm == null }.takeIf { it.isNotEmpty() }?.let { faltam ->
                Text("Ainda não leram: " + faltam.joinToString(", ") { it.nome }, style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
        } else if (a.lidoEm != null) {
            Text("Você confirmou a leitura em ${MuralLocal.quando(a.lidoEm)}.", style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold), color = cores.ok)
        } else {
            BotaoPrimario("Li e entendi", emAndamento = enviando, aoTocar = aoConfirmar)
            Text("Confirmar precisa de internet. A consultoria vê quem já leu.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
        erro?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
    }
}
