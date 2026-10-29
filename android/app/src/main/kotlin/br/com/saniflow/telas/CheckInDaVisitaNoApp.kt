package br.com.saniflow.telas

import android.Manifest
import android.content.Context
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.Visita
import java.time.Instant

/**
 * Check-in e check-out da visita com localização (G7).
 *
 * O ponto é gravado quando a visita começa (aqui) e quando é encerrada
 * (TelaEncerramento). É informativo: sem permissão, sem sinal ou com o GPS
 * demorando, a visita abre e encerra do mesmo jeito. A localização é pedida uma
 * vez, com o motivo dito antes do pedido do sistema; quem negar pode liberar
 * depois nas configurações do aparelho.
 */
object CheckInNoAparelho {

    private const val PREFERENCIAS = "checkin_da_visita"
    private const val JA_PERGUNTOU = "localizacao_perguntada"

    internal fun jaPerguntou(contexto: Context): Boolean =
        contexto.getSharedPreferences(PREFERENCIAS, Context.MODE_PRIVATE).getBoolean(JA_PERGUNTOU, false)

    internal fun marcarPergunta(contexto: Context) {
        contexto.getSharedPreferences(PREFERENCIAS, Context.MODE_PRIVATE).edit().putBoolean(JA_PERGUNTOU, true).apply()
    }

    /**
     * Abre a visita e, em segundo plano, busca o ponto e grava o check-in. A
     * abertura não espera o GPS: dentro de uma câmara fria ele pode levar segundos.
     */
    suspend fun abrirVisita(app: SaniflowApp, roteiro: Roteiro): Visita {
        val sessao = app.estadoDaSessao()
        val unidade = requireNotNull(sessao.unidadeAtual) { "Escolha uma unidade antes de iniciar a visita." }
        // A visita guarda o id da versão exata: nota e relatório não mudam quando o modelo ganha versão nova.
        val exato = app.repositorioDeVisitas.roteiro(roteiro.id) ?: roteiro
        val visita = app.repositorioDeVisitas.abrir(
            unidadeId = unidade,
            nomeDaUnidade = sessao.nomeDaUnidadeAtual,
            roteiro = exato,
            autoria = sessao.autoria(),
            scoreAnterior = app.repositorioDeVisitas.scoreDaUltimaVisita(unidade, exato)
        )
        registrarEmSegundoPlano(app, visita.id)
        return visita
    }

    fun registrarEmSegundoPlano(app: SaniflowApp, visitaId: Id) {
        if (!app.captura.temPermissaoDeLocalizacao()) return
        app.emSegundoPlano {
            val ponto = app.captura.coordenadaAtual() ?: return@emSegundoPlano
            val sessao = app.estadoDaSessao()
            app.repositorioDeVisitas.registrarCheckIn(visitaId, ponto, Instant.now(), sessao.autoria(onde = ponto))
        }
    }
}

/**
 * Devolve uma função que roda `continuar` depois de, na primeira vez, explicar e
 * pedir a localização. A resposta não muda nada no que vem depois: a visita
 * começa de qualquer jeito.
 */
@Composable
internal fun lembrarPedidoDeLocalizacao(): (continuar: () -> Unit) -> Unit {
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    var pendente by remember { mutableStateOf<(() -> Unit)?>(null) }
    val pedir = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val seguir = pendente; pendente = null; seguir?.invoke()
    }
    var explicar by remember { mutableStateOf(false) }
    if (explicar) {
        AlertDialog(
            onDismissRequest = { explicar = false; CheckInNoAparelho.marcarPergunta(contexto); val s = pendente; pendente = null; s?.invoke() },
            title = { Text("Registrar o local do check-in?") },
            text = {
                Text(
                    "O Bopra grava onde a visita começa e onde termina, para comprovar a presença na unidade. " +
                        "Não acompanha você durante a visita. Se preferir não permitir, a visita abre do mesmo jeito.",
                    style = MaterialTheme.typography.bodyMedium
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    explicar = false; CheckInNoAparelho.marcarPergunta(contexto)
                    pedir.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                }) { Text("Permitir localização") }
            },
            dismissButton = {
                TextButton(onClick = { explicar = false; CheckInNoAparelho.marcarPergunta(contexto); val s = pendente; pendente = null; s?.invoke() }) { Text("Agora não") }
            }
        )
    }
    return { continuar ->
        if (app.captura.temPermissaoDeLocalizacao() || CheckInNoAparelho.jaPerguntou(contexto)) continuar()
        else { pendente = continuar; explicar = true }
    }
}
