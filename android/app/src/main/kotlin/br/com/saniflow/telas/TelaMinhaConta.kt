package br.com.saniflow.telas

import androidx.compose.foundation.layout.Box
import androidx.compose.animation.AnimatedVisibility

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.Alignment
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Icon
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.PersonOutline
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Identidade, unidade ativa e encerramento seguro da sessão neste aparelho. */
@Composable
fun TelaMinhaConta(
    aoTrocarUnidade: () -> Unit,
    aoVoltar: () -> Unit
) {
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    val sessao by app.sessao.estado.collectAsStateWithLifecycle(initialValue = null)
    val escopo = rememberCoroutineScope()
    val cores = LocalCores.current
    var confirmarSaida by remember { mutableStateOf(false) }

    MolduraDoFormulario(larguraMaxima = 900.dp) { amplo ->
        CabecalhoDeTela(
            titulo = "Minha conta",
            subtitulo = "Acesso e dados neste aparelho",
            aoVoltar = aoVoltar
        )

        if (sessao == null) {
            EstadoVazio("Carregando conta", "Lendo a sessão salva no aparelho.")
            return@MolduraDoFormulario
        }

        val atual = requireNotNull(sessao)
        LazyVerticalGrid(columns = GridCells.Fixed(if (amplo) 2 else 1), modifier = Modifier.fillMaxSize()) {
            item(span = { GridItemSpan(maxLineSpan) }) {
                Row(Modifier.padding(Medidas.margem).clip(RoundedCornerShape(Medidas.raio3)).background(cores.acentoFundo).padding(18.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    // Ícone em quadro `acento`, como o cabeçalho de janela do padrão.
                    Box(Modifier.size(48.dp).clip(RoundedCornerShape(Medidas.raio2)).background(cores.acento), contentAlignment = Alignment.Center) {
                        Icon(Icons.Outlined.PersonOutline, contentDescription = null,
                            tint = if (cores.escuro) cores.papel else androidx.compose.ui.graphics.Color.White, modifier = Modifier.size(26.dp))
                    }
                    Column(Modifier.weight(1f)) {
                    Text(
                        atual.nome.ifBlank { "Usuário Bopra" },
                        style = MaterialTheme.typography.headlineSmall,
                        color = cores.tinta
                    )
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    Selo(
                        texto = if (atual.emDemonstracao) "Demonstração local" else atual.perfil.rotulo,
                        tom = if (atual.emDemonstracao) TomDeSelo.INFO else TomDeSelo.OK
                    )
                    }
                }
            }

            item {
                Column {
                Text("Seu acesso", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco), style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                LinhaDeLista("Perfil", atual.perfil.rotulo)
                atual.registroProfissional?.takeIf(String::isNotBlank)?.let {
                    LinhaDeLista("Registro profissional", it)
                }
                Regua(Modifier.padding(horizontal = Medidas.margem))
                }
            }

            item {
                Column {
                Text("Unidade ativa", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco), style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                LinhaDeLista(
                    titulo = atual.nomeDaUnidadeAtual.ifBlank { "Nenhuma unidade selecionada" },
                    detalhe = "Os registros e consultas usam esta unidade."
                )
                BotaoSecundario(
                    texto = "Trocar estabelecimento",
                    modifier = Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
                    aoTocar = aoTrocarUnidade
                )
                Regua(Modifier.padding(horizontal = Medidas.margem), forte = true)
                }
            }

            item(span = { GridItemSpan(maxLineSpan) }) {
                Column {
                Text("Dados e sincronização", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco), style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                val sincronizacao = when {
                    atual.emDemonstracao -> "Demonstração: dados ilustrativos ficam neste aparelho e não são enviados."
                    atual.ultimaSincronizacao != null -> "Última sincronização registrada no aparelho: ${atual.ultimaSincronizacao.rotuloLocal()}"
                    else -> "Nenhuma sincronização registrada neste aparelho."
                }
                LinhaDeLista(
                    titulo = if (atual.emDemonstracao) "Somente local" else "Estado da conta",
                    detalhe = sincronizacao
                )
                if (!atual.emDemonstracao) {
                    AnimatedVisibility(atual.falhaDeSincronizacao != null) {
                        AvisoDeFormulario(atual.falhaDeSincronizacao.orEmpty(), modifier = Modifier.padding(Medidas.margem))
                    }
                    BotaoSecundario(
                        texto = "Tentar sincronizar agora",
                        modifier = Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto),
                        aoTocar = {
                            br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(contexto)
                            android.widget.Toast.makeText(contexto, "Tentativa solicitada. O envio aguarda conexão disponível.", android.widget.Toast.LENGTH_LONG).show()
                        }
                    )
                }
                if (atual.emDemonstracao) {
                    Text(
                        "Ao sair, as alterações e registros locais continuam salvos; a demonstração não usa uma conta de produção.",
                        modifier = Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto),
                        style = androidx.compose.material3.MaterialTheme.typography.bodySmall,
                        color = cores.tinta3
                    )
                }
                Regua(Modifier.padding(horizontal = Medidas.margem), forte = true)
                }
            }

            if (!atual.emDemonstracao && atual.perfil.conduzVisita) {
                item(span = { GridItemSpan(maxLineSpan) }) { SecaoDeAvisos(app) }
            }
            // Exportação CSV da unidade ativa (SecaoDeExportacao.kt); na demonstração sai com os dados de exemplo.
            if (atual.perfil.conduzVisita) {
                item(span = { GridItemSpan(maxLineSpan) }) { SecaoDeExportacao(app, atual) }
            }
            // Aparelho da cozinha e PIN por pessoa (item 9, AparelhoDaCozinha.kt).
            if (!atual.emDemonstracao && mostraSecaoDoAparelho(atual.perfil)) {
                item(span = { GridItemSpan(maxLineSpan) }) { SecaoDoAparelhoDaCozinha(app, atual) }
            }
            if (!atual.emDemonstracao && mostraSecaoDoPin(atual.perfil)) {
                item(span = { GridItemSpan(maxLineSpan) }) { SecaoDoPinDaCozinha(app) }
            }

            item(span = { GridItemSpan(maxLineSpan) }) {
                Column {
                Spacer(Modifier.height(Medidas.espacoLongo))
                BotaoSecundario(
                    texto = "Sair da conta",
                    modifier = Modifier.padding(horizontal = Medidas.margem),
                    aoTocar = { confirmarSaida = true }
                )
                Spacer(Modifier.height(96.dp))
                }
            }
        }
    }

    if (confirmarSaida) {
        AlertDialog(
            onDismissRequest = { confirmarSaida = false },
            title = { Text("Sair desta conta?") },
            text = {
                Text("Os registros locais e as alterações que ainda não sincronizaram permanecem neste aparelho.")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        confirmarSaida = false
                        escopo.launch { app.repositorioDeAcesso.sair() }
                    }
                ) { Text("Sair") }
            },
            dismissButton = {
                TextButton(onClick = { confirmarSaida = false }) { Text("Continuar usando") }
            }
        )
    }
}

/**
 * Avisos por e-mail: as mesmas três escolhas do portal, gravadas no servidor.
 * Precisa de rede; sem ela a tela diz isso e a escolha anterior continua valendo.
 */
@Composable
private fun SecaoDeAvisos(app: SaniflowApp) {
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    var avisos by remember { mutableStateOf<ApiSaniflow.AvisosJson?>(null) }
    var falha by remember { mutableStateOf<String?>(null) }
    var salvando by remember { mutableStateOf(false) }
    var tentativa by remember { mutableStateOf(0) }

    LaunchedEffect(tentativa) {
        val credencial = app.repositorioDeAcesso.credencial()
        if (credencial == null) { falha = "Entre novamente para ver seus avisos."; return@LaunchedEffect }
        app.api.lerAvisos(credencial)
            .onSuccess { avisos = it; falha = null }
            .onFailure { falha = motivoDosAvisos(it, "Seus avisos continuam como estavam.") }
    }

    fun mudar(novo: ApiSaniflow.AvisosJson) {
        val anterior = avisos ?: return
        val credencial = app.repositorioDeAcesso.credencial() ?: return
        avisos = novo; salvando = true
        escopo.launch {
            app.api.salvarAvisos(credencial, novo)
                .onSuccess { avisos = it; falha = null }
                .onFailure { avisos = anterior; falha = motivoDosAvisos(it, "A escolha não mudou.") }
            salvando = false
        }
    }

    Column {
        Text("Avisos por e-mail", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco), style = MaterialTheme.typography.titleLarge, color = cores.tinta)
        Text(
            "Escolha o que chega no seu e-mail. Vale para o portal também.",
            modifier = Modifier.padding(horizontal = Medidas.margem),
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta3
        )
        val atuais = avisos
        when {
            atuais != null -> Column(Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco), verticalArrangement = Arrangement.spacedBy(Medidas.espaco)) {
                LinhaDeChave("Temperatura fora da faixa", atuais.temperatura, !salvando,
                    "Na hora, quando uma leitura sai da faixa sem ação corretiva.") { mudar(atuais.copy(temperatura = it)) }
                LinhaDeChave("Validades do dia", atuais.validades, !salvando,
                    "Todo dia às 7h, quando há lote vencido ou vencendo até amanhã.") { mudar(atuais.copy(validades = it)) }
                LinhaDeChave("Resumo da semana", atuais.semanal, !salvando,
                    "Segunda às 7h: visitas, não conformidades, temperaturas e onde agir primeiro.") { mudar(atuais.copy(semanal = it)) }
            }
            falha == null -> Text("Carregando seus avisos…", Modifier.padding(Medidas.margem), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
        falha?.let {
            AvisoDeFormulario(it, modifier = Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto))
            if (avisos == null) BotaoSecundario(texto = "Tentar de novo", modifier = Modifier.padding(horizontal = Medidas.margem), aoTocar = { falha = null; tentativa++ })
        }
        Regua(Modifier.padding(horizontal = Medidas.margem), forte = true)
    }
}

private fun motivoDosAvisos(erro: Throwable, consequencia: String): String = when {
    erro is java.io.IOException -> "Sem conexão com o servidor. $consequencia"
    (erro as? ApiSaniflow.FalhaDeAvisos)?.status == 401 -> "Sua sessão neste aparelho venceu. Saia e entre de novo para mudar os avisos."
    else -> "O servidor não respondeu agora. $consequencia Tente de novo em instantes."
}

private fun Instant.rotuloLocal(): String =
    DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm", Locale.forLanguageTag("pt-BR"))
        .withZone(ZoneId.systemDefault())
        .format(this)
