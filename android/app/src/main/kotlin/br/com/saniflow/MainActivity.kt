package br.com.saniflow

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.lifecycleScope
import androidx.navigation.compose.rememberNavController
import br.com.saniflow.captura.Qr
import br.com.saniflow.dados.Semente
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.TemaSaniflow
import br.com.saniflow.navegacao.NavegacaoSaniflow
import br.com.saniflow.navegacao.Rotas
import kotlinx.coroutines.launch

/**
 * Única atividade do aplicativo.
 *
 * Três origens externas podem abrir uma tela específica: a notificação de
 * validade, a leitura do QR da etiqueta pela câmera do sistema e o atalho do
 * relatório. Todas passam por aqui e são convertidas em rota antes de o Compose
 * assumir.
 */
class MainActivity : ComponentActivity() {

    private val pedirNotificacoes = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { /* Recusar não impede o uso: o alerta continua visível dentro do aplicativo. */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        entrarComPerfilDeDemonstracao()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pedirNotificacoes.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        setContent {
            TemaSaniflow {
                val cores = LocalCores.current
                val controlador = rememberNavController()
                var rotaPendente by remember { mutableStateOf(rotaDe(intent)) }

                LaunchedEffect(rotaPendente) {
                    rotaPendente?.let {
                        controlador.navigate(it)
                        rotaPendente = null
                    }
                }

                Box(
                    Modifier
                        .fillMaxSize()
                        .background(cores.papel)
                ) {
                    NavegacaoSaniflow(controlador = controlador, rotaInicial = Rotas.INICIO)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }

    /**
     * Converte a intenção externa em rota.
     *
     * O QR da etiqueta é uma URL `https://app.saniflow.com.br/l/<id>`: funciona no
     * navegador de quem não tem o aplicativo e abre direto no rastreio de quem
     * tem. Uma única forma de código, dois públicos.
     */
    private fun rotaDe(intent: Intent?): String? {
        intent?.getStringExtra(EXTRA_ROTA)?.let { return it }

        val dados = intent?.data ?: return null
        return Qr.loteDe(dados.toString())?.let { Rotas.rastreio(it) }
    }

    /**
     * Entrada de demonstração.
     *
     * O produto ainda não tem autenticação de produção. Até que tenha, o
     * aplicativo entra com o perfil semeado, para que a implantação assistida e a
     * revisão das lojas consigam percorrer as telas. Substituir isto é trocar o
     * corpo deste método — nada acima dele depende de como a sessão foi criada.
     */
    private fun entrarComPerfilDeDemonstracao() {
        val aplicacao = application as SaniflowApp
        lifecycleScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            if (sessao.autenticado && sessao.temUnidade) return@launch

            aplicacao.sessao.entrar(
                profissionalId = Semente.PROFISSIONAL,
                nome = "Ana Paula Ribeiro",
                registroProfissional = "CRN-3 12345",
                perfil = br.com.saniflow.core.modelo.Perfil.RESPONSAVEL_TECNICA
            )
            aplicacao.sessao.escolherUnidade(Semente.UNIDADE, "Vila Nova")
        }
    }

    companion object {
        const val EXTRA_ROTA = "br.com.saniflow.ROTA"
    }
}
