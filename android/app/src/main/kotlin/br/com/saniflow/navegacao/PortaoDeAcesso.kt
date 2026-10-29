package br.com.saniflow.navegacao

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.key
import androidx.navigation.NavHostController
import androidx.navigation.compose.rememberNavController
import br.com.saniflow.SaniflowApp
import br.com.saniflow.telas.TelaEntrada
import br.com.saniflow.telas.TelaNovaSenha
import br.com.saniflow.telas.TelaPedirRecuperacao
import br.com.saniflow.telas.TelaEscolhaDeUnidade
import br.com.saniflow.telas.TelaPreparo
import br.com.saniflow.telas.TelaInicio
import br.com.saniflow.telas.TelaMinhaConta
import br.com.saniflow.core.modelo.Perfil
import androidx.compose.ui.platform.LocalContext
import androidx.activity.compose.BackHandler
import br.com.saniflow.telas.TelaTrocaDePessoa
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
fun PortaoDeAcesso(controlador: NavHostController? = null,
    rotaPendente: String? = null, aoConsumirRota: () -> Unit = {},
    tokenDeRecuperacao: String? = null, aoConsumirToken: () -> Unit = {}) {
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp

    val escopo = rememberCoroutineScope()
    val sessao by app.sessao.estado.collectAsState(initial = null)
    var escopoPronto by remember { mutableStateOf(false) }
    LaunchedEffect(app) {
        app.sessao.reconciliarEscopoDoBanco()
        escopoPronto = true
    }

    // Nulo é "ainda lendo o disco", e não "sem sessão". Mostrar a entrada aqui
    // faria a tela piscar em toda abertura de quem já entrou.
    val estado = sessao ?: return
    if (!escopoPronto) return
    // O acesso mantém seu escopo; apenas a pilha de telas pertence ao perfil ativo.
    val navegacao = controlador ?: key(estado.profissionalId?.valor, estado.emDemonstracao) {
        rememberNavController()
    }

    // A recuperação fica fora do grafo pelo mesmo motivo das outras portas. O link
    // do e-mail vale com ou sem sessão: trocar a senha encerra a sessão deste aparelho.
    var recuperandoComEmail by remember { mutableStateOf<String?>(null) }
    // "Continuar visita" no primeiro acesso: a rota espera a navegação principal subir.
    var rotaDaEscolha by remember { mutableStateOf<String?>(null) }
    // Item 9: no aparelho da cozinha, a porta de entrada é a troca de pessoa por
    // PIN; e-mail e senha continuam a um toque (gestão ou PIN bloqueado).
    val aparelhoDaCozinha by app.aparelhoDaCozinha.aparelho.collectAsState()
    val trocaPedida by app.aparelhoDaCozinha.trocaPedida.collectAsState()
    var entrarComSenha by remember { mutableStateOf(false) }
    LaunchedEffect(estado.autenticado) { if (estado.autenticado) entrarComSenha = false }
    BackHandler(enabled = aparelhoDaCozinha != null && !estado.autenticado && entrarComSenha) { entrarComSenha = false }
    when {
        tokenDeRecuperacao != null -> TelaNovaSenha(
            token = tokenDeRecuperacao,
            aoPedirOutroLink = { aoConsumirToken(); recuperandoComEmail = "" },
            aoConcluir = aoConsumirToken
        )
        !estado.autenticado && recuperandoComEmail != null -> TelaPedirRecuperacao(
            emailInicial = recuperandoComEmail.orEmpty(),
            aoVoltar = { recuperandoComEmail = null }
        )
        aparelhoDaCozinha != null && !estado.autenticado && !entrarComSenha ->
            TelaTrocaDePessoa(aoEntrarComSenha = { entrarComSenha = true }, aoCancelar = null)
        aparelhoDaCozinha != null && estado.autenticado && trocaPedida -> TelaTrocaDePessoa(
            aoEntrarComSenha = { entrarComSenha = true; escopo.launch { app.aparelhoDaCozinha.cancelarTroca(); app.repositorioDeAcesso.sair() } },
            aoCancelar = { app.aparelhoDaCozinha.cancelarTroca() })
        !estado.autenticado -> TelaEntrada(aoEntrar = { }, escopoDeAcesso = escopo,
            aoEsquecerSenha = { recuperandoComEmail = it })
        !estado.preparoConcluido ->
            TelaPreparo(aoConcluir = { escopo.launch { app.sessao.concluirPreparo() } })
        !estado.temUnidade -> TelaEscolhaDeUnidade(aoEscolher = { },
            aoContinuarVisita = { rotaDaEscolha = Rotas.checklist(it) })
        estado.perfil == Perfil.CLIENTE -> AreaDoCliente(app)
        else -> NavegacaoSaniflow(controlador = navegacao, rotaInicial = Rotas.INICIO,
            rotaPendente = rotaPendente ?: rotaDaEscolha,
            aoConsumirRota = { if (rotaPendente != null) aoConsumirRota() else rotaDaEscolha = null },
            perfil = estado.perfil)
    }
}

/** Cliente usa resumo, documentos e conta em modo de leitura; telas operacionais não entram no grafo. */
@Composable
private fun AreaDoCliente(app: SaniflowApp) {
    var mostraConta by remember { mutableStateOf(false) }
    var mostraDocumentos by remember { mutableStateOf(false) }
    var mostraFichas by remember { mutableStateOf(false) }
    var fichaSelecionada by remember { mutableStateOf<br.com.saniflow.core.modelo.Id?>(null) }
    var trocaUnidade by remember { mutableStateOf(false) }
    when {
        trocaUnidade -> TelaEscolhaDeUnidade(
            aoEscolher = { trocaUnidade = false },
            aoVoltar = { trocaUnidade = false }
        )
        mostraDocumentos -> br.com.saniflow.telas.TelaDocumentos(
            aoVoltar = { mostraDocumentos = false }
        )
        fichaSelecionada != null -> fichaSelecionada?.let { fichaId ->
            br.com.saniflow.telas.TelaFichaTecnica(
                fichaId = fichaId,
                aoCriarNovaVersao = {},
                aoVoltar = { fichaSelecionada = null }
            )
        }
        mostraFichas -> br.com.saniflow.telas.TelaFichas(
            aoAbrirFicha = { fichaId -> fichaSelecionada = fichaId },
            aoCriarFicha = {},
            aoGerenciarInsumos = {},
            aoVoltar = { mostraFichas = false }
        )
        mostraConta -> TelaMinhaConta(
            aoTrocarUnidade = { trocaUnidade = true },
            aoVoltar = { mostraConta = false }
        )
        else -> TelaInicio(
            acoes = br.com.saniflow.telas.AcoesDoInicio(
                aoAbrirConta = { mostraConta = true },
                aoTrocarUnidade = { trocaUnidade = true },
                aoAbrirFichas = { mostraFichas = true },
                aoAbrirDocumentos = { mostraDocumentos = true }
            ),
            somenteLeitura = true
        )
    }
}
