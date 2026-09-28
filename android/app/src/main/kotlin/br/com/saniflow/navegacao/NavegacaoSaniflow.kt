package br.com.saniflow.navegacao

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import br.com.saniflow.R
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Regua
import br.com.saniflow.telas.TelaAgenda
import br.com.saniflow.telas.TelaApontamento
import br.com.saniflow.telas.TelaChecklist
import br.com.saniflow.telas.TelaDocumentos
import br.com.saniflow.telas.TelaEncerramento
import br.com.saniflow.telas.TelaEquipe
import br.com.saniflow.telas.TelaPerdas
import br.com.saniflow.telas.TelaPlanoDeAcao
import br.com.saniflow.telas.TelaFichaTecnica
import br.com.saniflow.telas.TelaFichas
import br.com.saniflow.telas.TelaInsumo
import br.com.saniflow.telas.TelaInsumos
import br.com.saniflow.telas.TelaNovaFicha
import br.com.saniflow.telas.TelaFilaDeImpressao
import br.com.saniflow.telas.TelaImpressoras
import br.com.saniflow.telas.TelaEscolhaDeUnidade
import br.com.saniflow.telas.TelaInicio
import br.com.saniflow.telas.TelaMinhaConta
import br.com.saniflow.telas.TelaProduto
import br.com.saniflow.telas.TelaProdutos
import br.com.saniflow.telas.TelaNovaEtiqueta
import br.com.saniflow.telas.TelaRastreio
import br.com.saniflow.telas.TelaResfriamento
import br.com.saniflow.telas.TelaTemperaturas
import br.com.saniflow.telas.TelaValidades
import br.com.saniflow.telas.TelaVisitas

/**
 * Navegação do aplicativo.
 *
 * Cinco abas embaixo e o resto empilhado sobre elas. A barra some nas telas de
 * trabalho longo — checklist, item do roteiro, encerramento — porque nelas trocar
 * de aba por engano custa contexto e, no encerramento, custa o documento.
 */
@Composable
fun NavegacaoSaniflow(
    controlador: NavHostController = rememberNavController(),
    rotaInicial: String = Rotas.INICIO
) {
    val entrada by controlador.currentBackStackEntryAsState()
    val rotaAtual = entrada?.destination?.route
    /*
     * A prévia da etiqueta é um passo empilhado dentro da aba «Etiquetar», e no
     * mockup toda tela empilhada some com a barra. Ela não é rota própria porque
     * o rascunho inteiro mora no modelo da tela de nova etiqueta, então é a
     * própria tela que avisa quando abre.
     */
    var previaAberta by remember { mutableStateOf(false) }
    val mostraAbas = rotaAtual in Rotas.abas.map { it.rota } && !previaAberta

    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f)) {
            NavHost(
                navController = controlador,
                startDestination = rotaInicial,
                modifier = Modifier.fillMaxSize()
            ) {
                composable(Rotas.INICIO) {
                    TelaInicio(
                        aoAbrirValidades = { controlador.trocarAba(Rotas.VALIDADES) },
                        aoAbrirTemperaturas = { controlador.trocarAba(Rotas.TEMPERATURAS) },
                        aoEtiquetar = { controlador.trocarAba(Rotas.NOVA_ETIQUETA) },
                        aoAbrirAgenda = { controlador.navigate(Rotas.AGENDA) },
                        aoAbrirFichas = { controlador.navigate(Rotas.FICHAS) },
                        aoAbrirProdutos = { controlador.navigate(Rotas.PRODUTOS) },
                        aoAbrirDocumentos = { controlador.navigate(Rotas.DOCUMENTOS) },
                        aoAbrirEquipe = { controlador.navigate(Rotas.EQUIPE) },
                        aoAbrirPerdas = { controlador.navigate(Rotas.PERDAS) },
                        aoAbrirPlanoDeAcao = { controlador.navigate(Rotas.PLANO_DE_ACAO) },
                        aoAbrirConta = { controlador.navigate(Rotas.MINHA_CONTA) },
                        aoTrocarUnidade = { controlador.navigate(Rotas.ESCOLHA_DE_UNIDADE) },
                        aoAbrirLote = { controlador.navigate(Rotas.rastreio(it)) }
                    )
                }

                composable(Rotas.NOVA_ETIQUETA) {
                    TelaNovaEtiqueta(
                        aoAbrirFila = { controlador.navigate(Rotas.filaDeImpressao(it)) },
                        aoConfigurarImpressora = { controlador.navigate(Rotas.IMPRESSORAS) },
                        aoMudarPrevia = { previaAberta = it }
                    )
                }

                composable(Rotas.VALIDADES) {
                    TelaValidades(aoAbrirLote = { controlador.navigate(Rotas.rastreio(it)) })
                }

                composable(Rotas.TEMPERATURAS) {
                    TelaTemperaturas(
                        aoAbrirResfriamento = { controlador.navigate(Rotas.resfriamento(it)) }
                    )
                }

                composable(Rotas.VISITAS) {
                    TelaVisitas(aoAbrirVisita = { controlador.navigate(Rotas.checklist(it)) })
                }

                composable(Rotas.AGENDA) {
                    TelaAgenda(
                        aoAbrirUnidade = { controlador.trocarAba(Rotas.VISITAS) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.FICHAS) {
                    TelaFichas(
                        aoAbrirFicha = { controlador.navigate(Rotas.ficha(it)) },
                        aoCriarFicha = { controlador.navigate(Rotas.NOVA_FICHA) },
                        aoGerenciarInsumos = { controlador.navigate(Rotas.INSUMOS) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.NOVA_FICHA) {
                    TelaNovaFicha(
                        aoSalvar = { controlador.popBackStack() },
                        aoGerenciarInsumos = { controlador.navigate(Rotas.INSUMOS) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.NOVA_VERSAO_FICHA,
                    arguments = listOf(navArgument(Rotas.ARG_FICHA) { type = NavType.StringType })
                ) { entrada ->
                    TelaNovaFicha(
                        fichaOrigemId = entrada.id(Rotas.ARG_FICHA),
                        aoSalvar = { controlador.popBackStack() },
                        aoGerenciarInsumos = { controlador.navigate(Rotas.INSUMOS) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.INSUMOS) {
                    TelaInsumos(
                        aoNovo = { controlador.navigate(Rotas.NOVO_INSUMO) },
                        aoEditar = { controlador.navigate(Rotas.editarInsumo(it)) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.ESCOLHA_DE_UNIDADE) {
                    TelaEscolhaDeUnidade(
                        aoEscolher = { controlador.popBackStack() },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.PRODUTOS) {
                    TelaProdutos(
                        aoNovo = { controlador.navigate(Rotas.NOVO_PRODUTO) },
                        aoEditar = { controlador.navigate(Rotas.editarProduto(it)) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.NOVO_PRODUTO) {
                    TelaProduto(
                        produtoId = null,
                        aoSalvar = { controlador.popBackStack() },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.NOVO_INSUMO) {
                    TelaInsumo(
                        insumoId = null,
                        aoSalvar = { controlador.popBackStack() },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.EDITAR_PRODUTO,
                    arguments = listOf(navArgument(Rotas.ARG_PRODUTO) { type = NavType.StringType })
                ) { entrada ->
                    TelaProduto(
                        produtoId = entrada.id(Rotas.ARG_PRODUTO),
                        aoSalvar = { controlador.popBackStack() },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.IMPRESSORAS) {
                    TelaImpressoras(aoVoltar = { controlador.popBackStack() })
                }

                composable(Rotas.DOCUMENTOS) {
                    TelaDocumentos(aoVoltar = { controlador.popBackStack() })
                }

                composable(Rotas.EQUIPE) {
                    TelaEquipe(aoVoltar = { controlador.popBackStack() })
                }

                composable(Rotas.PERDAS) {
                    TelaPerdas(aoVoltar = { controlador.popBackStack() })
                }

                composable(Rotas.PLANO_DE_ACAO) {
                    TelaPlanoDeAcao(aoVoltar = { controlador.popBackStack() })
                }

                composable(Rotas.MINHA_CONTA) {
                    TelaMinhaConta(
                        aoTrocarUnidade = { controlador.navigate(Rotas.ESCOLHA_DE_UNIDADE) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.EDITAR_INSUMO,
                    arguments = listOf(navArgument(Rotas.ARG_INSUMO) { type = NavType.StringType })
                ) { entrada ->
                    TelaInsumo(
                        insumoId = entrada.id(Rotas.ARG_INSUMO),
                        aoSalvar = { controlador.popBackStack() },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.FILA_DE_IMPRESSAO,
                    arguments = listOf(navArgument(Rotas.ARG_TRABALHO) { type = NavType.StringType })
                ) { entrada ->
                    TelaFilaDeImpressao(
                        trabalhoId = entrada.id(Rotas.ARG_TRABALHO),
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.RASTREIO,
                    arguments = listOf(navArgument(Rotas.ARG_LOTE) { type = NavType.StringType })
                ) { entrada ->
                    TelaRastreio(
                        loteId = entrada.id(Rotas.ARG_LOTE),
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.CHECKLIST,
                    arguments = listOf(navArgument(Rotas.ARG_VISITA) { type = NavType.StringType })
                ) { entrada ->
                    val visita = entrada.id(Rotas.ARG_VISITA)
                    TelaChecklist(
                        visitaId = visita,
                        aoAbrirItem = { controlador.navigate(Rotas.itemDoRoteiro(visita, it)) },
                        aoEncerrar = { controlador.navigate(Rotas.encerramento(visita)) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.ITEM_DO_ROTEIRO,
                    arguments = listOf(
                        navArgument(Rotas.ARG_VISITA) { type = NavType.StringType },
                        navArgument(Rotas.ARG_ITEM) { type = NavType.StringType }
                    )
                ) { entrada ->
                    val visita = entrada.id(Rotas.ARG_VISITA)
                    val item = entrada.id(Rotas.ARG_ITEM)
                    TelaItemComNavegacao(controlador, visita, item)
                }

                composable(
                    Rotas.APONTAMENTO,
                    arguments = listOf(
                        navArgument(Rotas.ARG_VISITA) { type = NavType.StringType },
                        navArgument(Rotas.ARG_ITEM) { type = NavType.StringType }
                    )
                ) { entrada ->
                    TelaApontamento(
                        visitaId = entrada.id(Rotas.ARG_VISITA),
                        itemId = Rotas.itemDeApontamento(
                            entrada.arguments?.getString(Rotas.ARG_ITEM)
                        ),
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.ENCERRAMENTO,
                    arguments = listOf(navArgument(Rotas.ARG_VISITA) { type = NavType.StringType })
                ) { entrada ->
                    TelaEncerramento(
                        visitaId = entrada.id(Rotas.ARG_VISITA),
                        aoConcluir = {
                            controlador.popBackStack(Rotas.VISITAS, inclusive = false)
                        },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.FICHA,
                    arguments = listOf(navArgument(Rotas.ARG_FICHA) { type = NavType.StringType })
                ) { entrada ->
                    TelaFichaTecnica(
                        fichaId = entrada.id(Rotas.ARG_FICHA),
                        aoCriarNovaVersao = {
                            controlador.navigate(Rotas.novaVersaoDaFicha(entrada.id(Rotas.ARG_FICHA)))
                        },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.RESFRIAMENTO,
                    arguments = listOf(navArgument(Rotas.ARG_RESFRIAMENTO) { type = NavType.StringType })
                ) { entrada ->
                    TelaResfriamento(
                        resfriamentoId = entrada.id(Rotas.ARG_RESFRIAMENTO),
                        aoVoltar = { controlador.popBackStack() }
                    )
                }
            }
        }

        if (mostraAbas) BarraDeAbas(rotaAtual) { controlador.trocarAba(it) }
    }
}

/**
 * A tela de item precisa navegar para si mesma no "próximo item".
 *
 * O destino anterior é retirado da pilha para que voltar leve ao checklist, e não
 * refaça o caminho item por item de trás para frente.
 */
@Composable
private fun TelaItemComNavegacao(controlador: NavHostController, visita: Id, item: Id) {
    br.com.saniflow.telas.TelaItemDoRoteiro(
        visitaId = visita,
        itemId = item,
        aoAbrirApontamento = { controlador.navigate(Rotas.apontamento(visita, it)) },
        aoIrParaItem = { proximo ->
            controlador.navigate(Rotas.itemDoRoteiro(visita, proximo)) {
                popUpTo(Rotas.itemDoRoteiro(visita, item)) { inclusive = true }
            }
        },
        aoVoltar = { controlador.popBackStack() }
    )
}

/**
 * Barra de abas.
 *
 * Ganhou ícone: com cinco rótulos e um deles de doze letras («Temperaturas»), a
 * barra só de texto vira cinco blocos iguais que se leem um a um. O ícone é lido
 * antes do texto e é o que permite trocar de aba sem parar para ler — o mesmo
 * motivo pelo qual o iOS já usava SF Symbols aqui.
 *
 * O rótulo continua: ícone sozinho, num produto que a pessoa usa três vezes por
 * semana e não todo dia, obriga a decorar o que cada desenho quer dizer.
 *
 * A altura sobe de 64dp para 72dp para caber ícone de 22dp mais rótulo sem
 * apertar nenhum dos dois. O alvo de toque continua acima dos 48dp do sistema.
 */
@Composable
private fun BarraDeAbas(rotaAtual: String?, aoTrocar: (String) -> Unit) {
    val cores = LocalCores.current
    Column {
        Regua(forte = true)
        Row(
            Modifier
                .fillMaxWidth()
                .background(cores.papel)
                .windowInsetsPadding(WindowInsets.navigationBars)
                .height(72.dp)
        ) {
            Rotas.abas.forEach { aba ->
                val ativa = aba.rota == rotaAtual
                val cor = if (ativa) cores.acento else cores.tinta3
                Column(
                    Modifier
                        .weight(1f)
                        .fillMaxSize()
                        .selectable(selected = ativa, onClick = { aoTrocar(aba.rota) }),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Icon(
                        painter = painterResource(iconeDaAba(aba.rota)),
                        // O rótulo embaixo já nomeia a aba; repetir no ícone faz
                        // o leitor de tela dizer «Início, Início».
                        contentDescription = null,
                        tint = cor,
                        modifier = Modifier.size(22.dp)
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        aba.titulo,
                        style = MaterialTheme.typography.bodySmall,
                        color = cor,
                        textAlign = TextAlign.Center,
                        maxLines = 1
                    )
                }
            }
        }
    }
}

/**
 * Ícone por rota, e não por posição.
 *
 * Casar por índice quebraria em silêncio no dia em que uma aba entrasse no meio
 * da lista: a barra continuaria desenhando cinco ícones, todos errados.
 */
private fun iconeDaAba(rota: String): Int = when (rota) {
    Rotas.INICIO -> R.drawable.ic_aba_inicio
    Rotas.NOVA_ETIQUETA -> R.drawable.ic_aba_etiquetar
    Rotas.VALIDADES -> R.drawable.ic_aba_validades
    Rotas.TEMPERATURAS -> R.drawable.ic_aba_temperaturas
    else -> R.drawable.ic_aba_visitas
}

/**
 * Troca de aba sem empilhar.
 *
 * `launchSingleTop` mais `popUpTo` na raiz mantêm a pilha rasa: voltar do topo
 * sai do aplicativo em vez de percorrer o histórico de abas.
 */
private fun NavHostController.trocarAba(rota: String) {
    navigate(rota) {
        popUpTo(graph.startDestinationId) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}

private fun androidx.navigation.NavBackStackEntry.id(chave: String): Id =
    Id(arguments?.getString(chave).orEmpty())
