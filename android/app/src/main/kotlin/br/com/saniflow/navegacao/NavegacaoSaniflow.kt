package br.com.saniflow.navegacao

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import br.com.bopra.R
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.MarcaSaniflow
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
import br.com.saniflow.telas.TelaEscolhaDeUnidade
import br.com.saniflow.telas.TelaInicio
import br.com.saniflow.telas.TelaMinhaConta
import br.com.saniflow.telas.TelaProduto
import br.com.saniflow.telas.TelaProdutos
import br.com.saniflow.telas.TelaNovoLote
import br.com.saniflow.telas.TelaRastreio
import br.com.saniflow.telas.TelaResfriamento
import br.com.saniflow.telas.TelaTemperaturas
import br.com.saniflow.telas.TelaValidades
import br.com.saniflow.telas.TelaVisitas
import br.com.saniflow.telas.AcaoDoModelo
import br.com.saniflow.telas.ModoDoEditorDeModelo
import br.com.saniflow.telas.TelaCompromisso
import br.com.saniflow.telas.TelaEditorDeModelo
import br.com.saniflow.telas.TelaEquipamento
import br.com.saniflow.telas.TelaEquipamentos
import br.com.saniflow.telas.TelaModeloDeVisita
import br.com.saniflow.telas.TelaModelosDeVisita
import br.com.saniflow.telas.TelaNovoDocumento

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
    rotaInicial: String = Rotas.INICIO,
    rotaPendente: String? = null,
    aoConsumirRota: () -> Unit = {}
) {
    val entrada by controlador.currentBackStackEntryAsState()
    val rotaAtual = entrada?.destination?.route
    val mostraAbas = rotaAtual in Rotas.abas.map { it.rota }

    BoxWithConstraints(Modifier.fillMaxSize().background(LocalCores.current.papel2)) {
    val amplo = maxWidth >= 840.dp
    Row(Modifier.fillMaxSize()) {
        if (amplo && mostraAbas) NavegacaoLateral(rotaAtual,
            aoTrocar = { controlador.trocarAba(it) },
            aoAbrir = { controlador.navigate(it) { launchSingleTop = true } })
    Column(Modifier.weight(1f).fillMaxSize().windowInsetsPadding(WindowInsets.navigationBars)) {
        Box(Modifier.weight(1f)) {
            NavHost(
                navController = controlador,
                startDestination = rotaInicial,
                modifier = Modifier.fillMaxSize(),
                enterTransition = { fadeIn(tween(260)) + slideInHorizontally(tween(260)) { it / 12 } },
                exitTransition = { fadeOut(tween(120)) },
                popEnterTransition = { fadeIn(tween(220)) },
                popExitTransition = { fadeOut(tween(120)) + slideOutHorizontally(tween(120)) { it / 20 } }
            ) {
                composable(Rotas.INICIO) {
                    TelaInicio(
                        aoAbrirValidades = { controlador.trocarAba(Rotas.VALIDADES) },
                        aoAbrirTemperaturas = { controlador.trocarAba(Rotas.TEMPERATURAS) },
                        aoRegistrarLote = { controlador.trocarAba(Rotas.NOVO_LOTE) },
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

                composable(Rotas.NOVO_LOTE) {
                    TelaNovoLote(
                        aoAbrirLote = { controlador.navigate(Rotas.rastreio(it)) },
                        aoAbrirProdutos = { controlador.navigate(Rotas.PRODUTOS) }
                    )
                }

                composable(Rotas.VALIDADES) {
                    TelaValidades(
                        aoAbrirLote = { controlador.navigate(Rotas.rastreio(it)) },
                        aoRegistrarLote = { controlador.trocarAba(Rotas.NOVO_LOTE) }
                    )
                }

                composable(Rotas.TEMPERATURAS) {
                    TelaTemperaturas(
                        aoAbrirResfriamento = { controlador.navigate(Rotas.resfriamento(it)) },
                        aoGerenciarEquipamentos = { controlador.navigate(Rotas.EQUIPAMENTOS) }
                    )
                }

                composable(Rotas.VISITAS) {
                    TelaVisitas(
                        aoAbrirVisita = { controlador.navigate(Rotas.checklist(it)) },
                        aoGerenciarModelos = { controlador.navigate(Rotas.MODELOS) }
                    )
                }

                composable(Rotas.AGENDA) {
                    TelaAgenda(
                        aoAbrirUnidade = { controlador.trocarAba(Rotas.VISITAS) }, // Agenda já confirmou e selecionou a unidade.
                        aoVoltar = { controlador.popBackStack() },
                        aoNovoCompromisso = { controlador.navigate(Rotas.compromisso(null)) },
                        aoReagendar = { controlador.navigate(Rotas.compromisso(it)) }
                    )
                }

                composable(
                    Rotas.COMPROMISSO,
                    arguments = listOf(navArgument(Rotas.ARG_COMPROMISSO) { type = NavType.StringType })
                ) { entrada ->
                    TelaCompromisso(
                        compromissoId = Rotas.idOpcional(entrada.arguments?.getString(Rotas.ARG_COMPROMISSO)),
                        aoSalvar = { controlador.popBackStack() },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.MODELOS) {
                    TelaModelosDeVisita(
                        aoAbrirModelo = { controlador.navigate(Rotas.modelo(it)) },
                        aoNovoModelo = { controlador.navigate(Rotas.editorDeModelo(ModoDoEditorDeModelo.NOVO.rota, null)) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.MODELO,
                    arguments = listOf(navArgument(Rotas.ARG_ROTEIRO) { type = NavType.StringType })
                ) { entrada ->
                    TelaModeloDeVisita(
                        roteiroId = entrada.id(Rotas.ARG_ROTEIRO),
                        aoEditar = { acao, id ->
                            val modo = when (acao) {
                                AcaoDoModelo.EDITAR_RASCUNHO -> ModoDoEditorDeModelo.RASCUNHO
                                AcaoDoModelo.NOVA_VERSAO -> ModoDoEditorDeModelo.NOVA_VERSAO
                                AcaoDoModelo.DUPLICAR -> ModoDoEditorDeModelo.DUPLICAR
                            }
                            controlador.navigate(Rotas.editorDeModelo(modo.rota, id))
                        },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.EDITOR_DE_MODELO,
                    arguments = listOf(
                        navArgument(Rotas.ARG_MODO) { type = NavType.StringType },
                        navArgument(Rotas.ARG_ROTEIRO) { type = NavType.StringType }
                    )
                ) { entrada ->
                    TelaEditorDeModelo(
                        modo = ModoDoEditorDeModelo.deRota(entrada.arguments?.getString(Rotas.ARG_MODO)),
                        origemId = Rotas.idOpcional(entrada.arguments?.getString(Rotas.ARG_ROTEIRO)),
                        // Depois de salvar, volta para a lista: o modelo pode ter ganhado id novo.
                        aoSalvar = { controlador.popBackStack(Rotas.MODELOS, inclusive = false) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.EQUIPAMENTOS) {
                    TelaEquipamentos(
                        aoAbrir = { controlador.navigate(Rotas.equipamento(it)) },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(
                    Rotas.EQUIPAMENTO,
                    arguments = listOf(navArgument(Rotas.ARG_EQUIPAMENTO) { type = NavType.StringType })
                ) { entrada ->
                    TelaEquipamento(
                        equipamentoId = Rotas.idOpcional(entrada.arguments?.getString(Rotas.ARG_EQUIPAMENTO)),
                        aoSalvar = { controlador.popBackStack() },
                        aoVoltar = { controlador.popBackStack() }
                    )
                }

                composable(Rotas.NOVO_DOCUMENTO) {
                    TelaNovoDocumento(
                        aoSalvar = { controlador.popBackStack() },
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
                        aoVoltar = { controlador.popBackStack() },
                        aoContinuarVisita = { visita ->
                            controlador.popBackStack()
                            controlador.navigate(Rotas.checklist(visita)) { launchSingleTop = true }
                        }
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

                composable(Rotas.DOCUMENTOS) {
                    TelaDocumentos(
                        aoVoltar = { controlador.popBackStack() },
                        aoNovoDocumento = { controlador.navigate(Rotas.NOVO_DOCUMENTO) }
                    )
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

        if (mostraAbas && !amplo) BarraDeAbas(rotaAtual) { controlador.trocarAba(it) }
    }
    }
    }
    LaunchedEffect(rotaPendente) {
        rotaPendente?.let {
            controlador.navigate(Rotas.rotaOperacional(it)) { launchSingleTop = true }
            aoConsumirRota()
        }
    }
}

@Composable
private fun NavegacaoLateral(rotaAtual: String?, aoTrocar: (String) -> Unit, aoAbrir: (String) -> Unit) {
    val cores = LocalCores.current
    val fundo = cores.papel
    val suave = cores.tinta3
    Column(Modifier.width(220.dp).fillMaxSize().background(fundo)
        .windowInsetsPadding(WindowInsets.statusBars).windowInsetsPadding(WindowInsets.navigationBars)
        .verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.padding(bottom = 28.dp, top = 12.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            MarcaSaniflow(tamanho = 32.dp, mostrarNome = true)
        }
        Text("OPERAÇÃO", style = MaterialTheme.typography.labelSmall, color = suave,
            modifier = Modifier.padding(bottom = 8.dp))
        Rotas.abas.forEach { aba ->
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                .background(if (aba.rota == rotaAtual) cores.acentoFundo else Color.Transparent)
                .selectable(selected = aba.rota == rotaAtual, onClick = { aoTrocar(aba.rota) })
                .semantics { contentDescription = aba.titulo }.padding(14.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(painterResource(iconeDaAba(aba.rota)), null, Modifier.size(20.dp),
                    tint = if (aba.rota == rotaAtual) cores.acento else suave)
                Text(aba.titulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium),
                    color = if (aba.rota == rotaAtual) cores.acento else suave)
            }
        }
        Text("GESTÃO", style = MaterialTheme.typography.labelSmall, color = suave,
            modifier = Modifier.padding(top = 22.dp, bottom = 8.dp))
        listOf(Rotas.PRODUTOS to "Produtos", Rotas.FICHAS to "Fichas técnicas", Rotas.MODELOS to "Modelos de visita",
            Rotas.DOCUMENTOS to "Documentos", Rotas.EQUIPE to "Equipe e carteira").forEach { (rota, titulo) ->
            Text(titulo, style = MaterialTheme.typography.bodyMedium, color = suave,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                    .clickable(onClick = { aoAbrir(rota) }).padding(14.dp))
        }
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
    Box(Modifier.fillMaxWidth().background(cores.papel2)
        .windowInsetsPadding(WindowInsets.navigationBars).padding(horizontal = 12.dp, vertical = 8.dp)) {
        NavigationBar(modifier = Modifier.fillMaxWidth().shadow(5.dp, RoundedCornerShape(24.dp))
            .clip(RoundedCornerShape(24.dp)).height(68.dp),
            containerColor = cores.papel, tonalElevation = 0.dp,
            windowInsets = WindowInsets(0, 0, 0, 0)) {
            Rotas.abas.forEach { aba ->
                NavigationBarItem(selected = aba.rota == rotaAtual, onClick = { aoTrocar(aba.rota) },
                    modifier = Modifier.semantics { contentDescription = aba.titulo },
                    icon = { Icon(painterResource(iconeDaAba(aba.rota)), contentDescription = null, modifier = Modifier.size(21.dp)) },
                    label = { Text(if (aba.rota == Rotas.TEMPERATURAS) "Temp." else aba.titulo, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.bodySmall.copy(fontSize = 10.sp, fontWeight = FontWeight.Medium)) },
                    colors = NavigationBarItemDefaults.colors(selectedIconColor = cores.acento,
                        selectedTextColor = cores.acento, indicatorColor = cores.acentoFundo,
                        unselectedIconColor = cores.tinta3, unselectedTextColor = cores.tinta3))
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
    Rotas.NOVO_LOTE -> R.drawable.ic_aba_etiquetar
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
