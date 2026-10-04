package br.com.saniflow.telas

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import br.com.saniflow.SaniflowApp
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.ResumoDeArea
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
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

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Minha conta",
            subtitulo = "Acesso e dados neste aparelho",
            aoVoltar = aoVoltar
        )

        if (sessao == null) {
            EstadoVazio("Carregando conta", "Lendo a sessão salva no aparelho.")
            return@Column
        }

        val atual = requireNotNull(sessao)
        LazyColumn(Modifier.fillMaxSize()) {
            item { ResumoDeArea("Seu espaço de trabalho", "Confira o perfil, altere a unidade ativa e acompanhe a sincronização neste aparelho.") }
            item {
                Column(Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoLongo)) {
                    Text(
                        atual.nome.ifBlank { "Usuário Saniflow" },
                        style = androidx.compose.material3.MaterialTheme.typography.headlineSmall,
                        color = cores.tinta
                    )
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    Selo(
                        texto = if (atual.emDemonstracao) "Demonstração local" else atual.perfil.rotulo,
                        tom = if (atual.emDemonstracao) TomDeSelo.INFO else TomDeSelo.OK
                    )
                }
                Regua(forte = true)
            }

            item {
                RotuloMono("Seu acesso", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco))
                LinhaDeLista("Perfil", atual.perfil.rotulo)
                atual.registroProfissional?.takeIf(String::isNotBlank)?.let {
                    LinhaDeLista("Registro profissional", it)
                }
                Regua()
            }

            item {
                RotuloMono("Unidade ativa", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco))
                LinhaDeLista(
                    titulo = atual.nomeDaUnidadeAtual.ifBlank { "Nenhuma unidade selecionada" },
                    detalhe = "Os registros e consultas usam esta unidade."
                )
                BotaoSecundario(
                    texto = "Trocar estabelecimento",
                    modifier = Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
                    aoTocar = aoTrocarUnidade
                )
                Regua(forte = true)
            }

            item {
                RotuloMono("Dados e sincronização", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco))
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
                    atual.falhaDeSincronizacao?.let { mensagem ->
                        Text(mensagem, modifier = Modifier.padding(Medidas.margem), color = cores.critico)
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
                Regua(forte = true)
            }

            item {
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

private fun Instant.rotuloLocal(): String =
    DateTimeFormatter.ofPattern("dd/MM/yyyy 'às' HH:mm", Locale.forLanguageTag("pt-BR"))
        .withZone(ZoneId.systemDefault())
        .format(this)
