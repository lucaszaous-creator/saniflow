package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.clip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.relatorio.AcaoPendente
import br.com.saniflow.core.relatorio.HorizonteDaAcao
import br.com.saniflow.core.relatorio.ResumoDaUnidade
import br.com.saniflow.core.relatorio.SituacaoDaUnidade
import br.com.saniflow.core.relatorio.TipoDeAcao
import br.com.saniflow.dados.Sessao
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.Contador
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.FaixaDeContadores
import br.com.saniflow.design.FaixaDeSincronizacao
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.core.sync.FilaDeSaida
import br.com.saniflow.sync.paraDominio
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDateTime

/**
 * Tela inicial — resumo da unidade e fila de ações.
 *
 * Não é um painel de indicadores: é uma lista do que fazer agora. Os quatro
 * números existem para dizer se está tudo em ordem; abaixo deles vem o trabalho,
 * ordenado por urgência. Quem abre o aplicativo às sete da manhã com o celular na
 * mão precisa saber em dois segundos se pode começar a produção.
 */
class ModeloDeInicio(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val carregando: Boolean = true,
        val nomeDaUnidade: String = "",
        val resumo: ResumoDaUnidade? = null,
        val sincronizacao: String = "",
        val temPendencia: Boolean = false
    )

    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()

    val sessao: StateFlow<Sessao.Estado?> = aplicacao.sessao.estado
        .map { it }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    init {
        viewModelScope.launch {
            combine(
                aplicacao.sessao.estado,
                aplicacao.banco.sincronizacaoDao().observarPendentes()
            ) { sessao, pendentes -> sessao to pendentes }
                .collect { (sessao, pendentes) ->
                    val unidade = sessao.unidadeAtual
                    val estadoDaFila = FilaDeSaida.estado(
                        pendentes.map { it.paraDominio() },
                        sessao.ultimaSincronizacao
                    )

                    interno.value = Estado(
                        carregando = false,
                        nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                        resumo = unidade?.let {
                            aplicacao.repositorioDeCadastro.resumoDaUnidade(
                                unidadeId = it,
                                nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                                agora = LocalDateTime.now()
                            )
                        },
                        sincronizacao = estadoDaFila.rotulo(Instant.now()),
                        temPendencia = !estadoDaFila.emDia
                    )
                }
        }
    }

    fun atualizar() {
        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch
            interno.value = interno.value.copy(
                resumo = aplicacao.repositorioDeCadastro.resumoDaUnidade(
                    unidade, sessao.nomeDaUnidadeAtual, LocalDateTime.now()
                )
            )
        }
    }
}

@Composable
fun TelaInicio(
    aoAbrirValidades: () -> Unit,
    aoAbrirTemperaturas: () -> Unit,
    aoRegistrarLote: () -> Unit,
    aoAbrirAgenda: () -> Unit,
    aoAbrirFichas: () -> Unit,
    aoAbrirProdutos: () -> Unit,
    aoAbrirDocumentos: () -> Unit,
    aoAbrirEquipe: () -> Unit,
    aoAbrirPerdas: () -> Unit,
    aoAbrirPlanoDeAcao: () -> Unit,
    aoAbrirConta: () -> Unit,
    aoTrocarUnidade: () -> Unit,
    aoAbrirLote: (Id) -> Unit,
    somenteLeitura: Boolean = false
) {
    val modelo: ModeloDeInicio = lembrarModelo { ModeloDeInicio(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    var mostrandoPendencias by remember { mutableStateOf(false) }
    if (mostrandoPendencias) PendenciasDeSincronizacao { mostrandoPendencias = false }

    Column(Modifier.fillMaxSize()) {
        FaixaDeUnidade(nome = estado.nomeDaUnidade, aoTrocar = aoTrocarUnidade)
        CabecalhoDeTela(
            titulo = estado.nomeDaUnidade.ifBlank { "Saniflow" },
            // A frase vem do núcleo, e não da tela: `SituacaoDaUnidade.rotulo` já
            // dizia exatamente isto, e o iOS já o lia. Repetir os três textos
            // aqui era o que fazia `conferir-espelho.py` não ter o que comparar.
            subtitulo = estado.resumo?.situacao()?.rotulo,
            acessorio = {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    estado.resumo?.let { resumo ->
                        Selo(
                            texto = resumo.situacao().selo,
                            tom = when (resumo.situacao()) {
                                SituacaoDaUnidade.NO_PRAZO -> TomDeSelo.OK
                                SituacaoDaUnidade.ATENCAO -> TomDeSelo.ATENCAO
                                SituacaoDaUnidade.ATENCAO_IMEDIATA -> TomDeSelo.CRITICO
                            }
                        )
                    }
                    BotaoDeConta(aoAbrirConta)
                }
            }
        )

        if (estado.temPendencia) FaixaDeSincronizacao(estado.sincronizacao)
        BotaoSecundario("Ver pendências de sincronização", aoTocar = { mostrandoPendencias = true })

        val resumo = estado.resumo
        if (resumo == null) {
            EstadoVazio(
                titulo = if (estado.carregando) "Carregando" else "Nenhuma unidade selecionada",
                detalhe = if (estado.carregando) {
                    "Lendo os registros gravados no aparelho."
                } else {
                    "Escolha a unidade em que você está trabalhando para começar."
                }
            )
            return@Column
        }

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                // Os quatro números em faixa única, no lugar de dois pares de
                // cartões: 96dp a menos antes da primeira linha de trabalho, e a
                // tela existe para mostrar trabalho, não indicador.
                FaixaDeContadores(
                    listOf(
                        Contador(
                            "Lotes", resumo.lotesAtivos.toString(),
                            aoTocar = aoAbrirValidades.takeUnless { somenteLeitura }
                        ),
                        Contador(
                            "Críticas",
                            resumo.criticas.toString(),
                            cor = if (resumo.criticas > 0) cores.critico else null,
                            aoTocar = aoAbrirValidades.takeUnless { somenteLeitura }
                        ),
                        Contador("Checklist", resumo.conformidade?.let { "$it%" } ?: "—"),
                        Contador(
                            "Câmaras",
                            resumo.equipamentosAtivos.toString(),
                            aoTocar = aoAbrirTemperaturas.takeUnless { somenteLeitura }
                        )
                    )
                )
                Regua(forte = true)
            }

            if (somenteLeitura) {
                item {
                    EstadoVazio(
                        titulo = "Acesso somente para leitura",
                        detalhe = "Consulte os indicadores, fichas técnicas e documentos da sua unidade. As operações de campo ficam disponíveis para a equipe autorizada.",
                        acao = {
                            Column(verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                                BotaoPrimario("Fichas técnicas", aoTocar = aoAbrirFichas)
                                BotaoSecundario("Pasta documental e dossiê", aoTocar = aoAbrirDocumentos)
                            }
                        }
                    )
                }
            } else if (resumo.acoes.none { it.tipo != TipoDeAcao.IMPRIMIR }) {
                item {
                    RotuloMono(
                        "Próximas ações",
                        Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco)
                    )
                    EstadoVazio(
                        titulo = "Nada pendente agora",
                        detalhe = "Nenhum produto vencendo, nenhuma medição em atraso e nenhum plano de ação vencido.",
                        acao = {
                            BotaoPrimario("Registrar produção", aoTocar = aoRegistrarLote)
                        }
                    )
                }
            } else {
                // A fila é cortada por horizonte: quem abre o aplicativo precisa
                // saber na primeira linha se algo exige levantar agora, sem ler
                // as dez pendências até o fim.
                HorizonteDaAcao.entries.forEach { horizonte ->
                    val doGrupo = resumo.acoes.filter { it.horizonte == horizonte && it.tipo != TipoDeAcao.IMPRIMIR }
                    if (doGrupo.isEmpty()) return@forEach

                    item(key = "horizonte-${horizonte.name}") {
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .padding(
                                    horizontal = Medidas.margem,
                                    vertical = Medidas.espaco
                                ),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            RotuloMono(horizonte.rotulo)
                            RotuloMono(doGrupo.size.toString())
                        }
                    }

                    items(doGrupo, key = { it.referencia.valor + it.tipo.name }) { acao ->
                        LinhaDeAcao(acao) {
                            when (acao.tipo) {
                                TipoDeAcao.DESCARTAR -> aoAbrirLote(acao.referencia)
                                TipoDeAcao.MEDIR, TipoDeAcao.ACAO_CORRETIVA -> aoAbrirTemperaturas()
                                TipoDeAcao.IMPRIMIR -> aoRegistrarLote()
                                TipoDeAcao.PLANO_DE_ACAO -> aoAbrirPlanoDeAcao()
                                TipoDeAcao.VISITA -> aoAbrirAgenda()
                                TipoDeAcao.DOCUMENTO -> aoAbrirDocumentos()
                            }
                        }
                        Regua()
                    }
                }
            }

            if (!somenteLeitura) {
                item {
                    Spacer(Modifier.height(Medidas.espacoLongo))
                    Column(Modifier.padding(horizontal = Medidas.margem)) {
                        BotaoPrimario("Registrar lote", aoTocar = aoRegistrarLote)
                    }
                    Spacer(Modifier.height(Medidas.espacoLongo))
                    Regua(forte = true)
                    RotuloMono(
                        "Módulos",
                        Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco)
                    )
                }

                /*
                 * Lista e não fileira de botões: são seis destinos, e o site anuncia
                 * nove módulos. Botões lado a lado só cabem em pares — no sétimo a
                 * coluna vira uma escada de blocos verdes, e no aparelho estreito o
                 * rótulo mais longo é cortado no meio da palavra.
                 */
                items(MODULOS, key = { it.rotulo }) { modulo ->
                    LinhaDeLista(
                        titulo = modulo.rotulo,
                        detalhe = modulo.detalhe,
                        aoTocar = {
                            when (modulo.destino) {
                                Destino.AGENDA -> aoAbrirAgenda()
                                Destino.FICHAS -> aoAbrirFichas()
                                Destino.PRODUTOS -> aoAbrirProdutos()
                                Destino.DOCUMENTOS -> aoAbrirDocumentos()
                                Destino.EQUIPE -> aoAbrirEquipe()
                                Destino.PERDAS -> aoAbrirPerdas()
                                Destino.PLANO_DE_ACAO -> aoAbrirPlanoDeAcao()
                            }
                        }
                    )
                    Regua()
                }
            }

            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Text(
                    "Sincronização: ${estado.sincronizacao}",
                    Modifier.padding(horizontal = Medidas.margem),
                    style = MaterialTheme.typography.labelSmall,
                    color = cores.tinta3
                )
                Spacer(Modifier.height(96.dp))
            }
        }
    }
}

@Composable
private fun LinhaDeAcao(acao: AcaoPendente, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    LinhaDeLista(
        titulo = acao.titulo,
        detalhe = acao.detalhe,
        marcador = if (acao.urgente) cores.critico else cores.atencao,
        // O prazo em mono no lugar do selo do tipo: é o número que decide se a
        // pessoa levanta agora. O tipo continua legível pela cor do marcador.
        selo = acao.prazo?.let { prazo ->
            {
                Text(
                    prazo,
                    style = MaterialTheme.typography.titleMedium.copy(fontFamily = Monoespacada),
                    color = if (acao.urgente) cores.critico else cores.tinta2,
                    maxLines = 1
                )
            }
        },
        aoTocar = aoTocar
    )
}

@Composable
private fun BotaoDeConta(aoTocar: () -> Unit) {
    val cores = LocalCores.current
    Box(
        Modifier
            .size(width = 54.dp, height = Medidas.alvoDeToque)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.papel)
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
            .clickable(role = Role.Button, onClick = aoTocar)
            .semantics { contentDescription = "Minha conta" },
        contentAlignment = Alignment.Center
    ) {
        Text("Conta", style = MaterialTheme.typography.labelMedium, color = cores.acento)
    }
}

/** Para onde cada linha da lista de módulos leva. */
private enum class Destino { AGENDA, FICHAS, PRODUTOS, DOCUMENTOS, EQUIPE, PERDAS, PLANO_DE_ACAO }

private class LinhaDeModulo(val rotulo: String, val detalhe: String, val destino: Destino)

/**
 * Os módulos que não têm aba própria.
 *
 * A ordem é a de uso na rotina da consultoria, não a do site: agenda e fichas
 * abrem todo dia; equipe, quase nunca.
 */
private val MODULOS = listOf(
    LinhaDeModulo("Agenda e roteiro", "Visitas contratuais e reinspeções", Destino.AGENDA),
    LinhaDeModulo("Fichas técnicas", "Custo por porção, rótulo e folha de produção", Destino.FICHAS),
    LinhaDeModulo("Produtos", "Catálogo e regras de validade da unidade", Destino.PRODUTOS),
    LinhaDeModulo("Documentos", "POP, laudos e alvará, com dossiê de inspeção", Destino.DOCUMENTOS),
    LinhaDeModulo("Relatório de perdas", "Descarte do período, com custo estimado", Destino.PERDAS),
    LinhaDeModulo("Ações corretivas", "Responsável, prazo, execução e verificação de eficácia", Destino.PLANO_DE_ACAO),
    LinhaDeModulo("Equipe e carteira", "Perfis, permissões e portal do cliente", Destino.EQUIPE)
)
