package br.com.saniflow.navegacao

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.navigation.NavHostController
import androidx.navigation.compose.rememberNavController
import br.com.saniflow.SaniflowApp
import br.com.saniflow.telas.TelaEntrada
import br.com.saniflow.telas.TelaEscolhaDeUnidade
import br.com.saniflow.telas.TelaPreparo
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.launch

/**
 * O que aparece antes das abas.
 *
 * Três portas, nesta ordem: quem está usando, o que o aparelho pode fazer, e em
 * qual cozinha. Nenhuma delas é pulável, e nenhuma delas é uma rota do grafo
 * principal — se fossem, o botão de voltar do sistema levaria de volta à tela de
 * entrada com a sessão já aberta, que é o tipo de estado que ninguém sabe
 * descrever no suporte.
 *
 * O preparo aparece uma vez por instalação. Recusar a permissão não o traz de
 * volta a cada abertura: insistir a cada vez é como um aplicativo ensina a
 * pessoa a tocar em "negar" sem ler.
 */
@Composable
fun PortaoDeAcesso(controlador: NavHostController = rememberNavController()) {
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp

    val escopo = rememberCoroutineScope()
    val sessao by app.sessao.estado.collectAsState(initial = null)

    // Nulo é "ainda lendo o disco", e não "sem sessão". Mostrar a entrada aqui
    // faria a tela piscar em toda abertura de quem já entrou.
    val estado = sessao ?: return

    when {
        !estado.autenticado -> TelaEntrada(aoEntrar = { })
        !estado.preparoConcluido ->
            TelaPreparo(aoConcluir = { escopo.launch { app.sessao.concluirPreparo() } })
        !estado.temUnidade -> TelaEscolhaDeUnidade(aoEscolher = { })
        else -> NavegacaoSaniflow(controlador = controlador, rotaInicial = Rotas.INICIO)
    }
}
