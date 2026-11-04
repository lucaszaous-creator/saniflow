package br.com.saniflow.telas

import br.com.saniflow.design.Medidas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material.icons.outlined.Policy
import androidx.compose.material.icons.outlined.Assignment
import androidx.compose.material.icons.outlined.ReportProblem
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Checklist
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.FactCheck
import androidx.compose.material.icons.outlined.Gavel
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.PersonOutline
import androidx.compose.material.icons.outlined.RestaurantMenu
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Storefront
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.Thermostat
import androidx.compose.material.icons.outlined.TrendingDown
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.bopra.BuildConfig
import br.com.saniflow.SaniflowApp
import br.com.saniflow.dados.EnderecosDoSite
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.painel.BuscaLocal
import br.com.saniflow.core.painel.Pesquisavel
import br.com.saniflow.core.painel.TipoDeResultado
import br.com.saniflow.core.sync.FilaDeSaida
import br.com.saniflow.dados.repositorio.RepositorioDoPainel
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.PadraoVisual
import br.com.saniflow.sync.paraDominio
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate

/** Para onde cada linha da tela Mais leva. A navegação traduz em rota. */
enum class DestinoDeMais {
    PRODUCAO, VALIDADES, TEMPERATURAS, PLANO_DE_ACAO, DOCUMENTOS, PERDAS, EQUIPE,
    MODELOS, FICHAS, PRODUTOS, EQUIPAMENTOS, IMPRESSORAS, LEGISLACAO, FORNECEDORES, PLANO_APPCC, ALERGENOS, MANUAL_E_POPS, MURAL, TREINAMENTOS, RECOLHIMENTO, OCORRENCIAS, CONTA
}

/**
 * A tela Mais: busca local e os módulos agrupados por uso.
 *
 * O estado de cada módulo vem do banco local, como o Início. A busca só procura
 * depois de duas letras e de uma pausa curta na digitação: cada letra não
 * precisa de uma leitura nova da carteira.
 */
class ModeloDeMais(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val perfil: Perfil = Perfil.RESPONSAVEL_TECNICA,
        val emDemonstracao: Boolean = false,
        val nomeDaUnidade: String = "",
        val modulos: RepositorioDoPainel.EstadoDaTelaMais = RepositorioDoPainel.EstadoDaTelaMais(),
        val sincronizacao: String = "",
        val temPendencia: Boolean = false
    )

    private val termoInterno = MutableStateFlow("")
    val termo: StateFlow<String> = termoInterno.asStateFlow()
    private val gatilho = MutableStateFlow(0)

    @OptIn(ExperimentalCoroutinesApi::class)
    val estado: StateFlow<Estado> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            combine(aplicacao.banco.sincronizacaoDao().observarPendentes(), gatilho) { pendentes, _ -> pendentes }
                .mapLatest { pendentes ->
                    val fila = FilaDeSaida.estado(pendentes.map { it.paraDominio() }, sessao.ultimaSincronizacao)
                    val modulos = try {
                        aplicacao.repositorioDoPainel.estadoDaTelaMais(sessao.unidadeAtual, LocalDate.now())
                    } catch (cancelado: CancellationException) {
                        throw cancelado
                    } catch (_: Exception) {
                        RepositorioDoPainel.EstadoDaTelaMais()
                    }
                    Estado(
                        perfil = sessao.perfil,
                        emDemonstracao = sessao.emDemonstracao,
                        nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                        modulos = modulos,
                        sincronizacao = fila.rotulo(Instant.now()),
                        temPendencia = !fila.emDia
                    )
                }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    @OptIn(ExperimentalCoroutinesApi::class)
    val resultados: StateFlow<List<Pesquisavel>> = combine(termoInterno, aplicacao.sessao.estado) { termo, sessao -> termo to sessao }
        .mapLatest { (termo, sessao) ->
            if (BuscaLocal.normalizar(termo).length < BuscaLocal.MINIMO_DE_LETRAS) return@mapLatest emptyList<Pesquisavel>()
            delay(PAUSA_DA_DIGITACAO)
            try {
                BuscaLocal.buscar(
                    termo,
                    aplicacao.repositorioDoPainel.pesquisaveis(sessao.profissionalId, sessao.unidadeAtual, sessao.perfil.veCusto)
                )
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (_: Exception) {
                emptyList<Pesquisavel>()
            }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun buscar(texto: String) {
        termoInterno.value = texto
    }

    fun atualizar() {
        gatilho.value = gatilho.value + 1
    }

    /** Achar a unidade é o jeito de trocar para ela: a busca limpa e o Início abre nela. */
    fun escolherUnidade(id: Id, nome: String, depois: () -> Unit) {
        viewModelScope.launch {
            aplicacao.sessao.escolherUnidade(id, nome)
            termoInterno.value = ""
            depois()
        }
    }

    private companion object {
        const val PAUSA_DA_DIGITACAO = 200L
    }
}

private data class ModuloDeMais(
    val titulo: String,
    val estado: String?,
    val icone: ImageVector,
    val aoTocar: () -> Unit
)

@Composable
fun TelaMais(
    aoAbrir: (DestinoDeMais) -> Unit,
    aoAbrirLote: (Id) -> Unit,
    aoAbrirFicha: (Id) -> Unit,
    aoAbrirInicio: () -> Unit
) {
    val modelo: ModeloDeMais = lembrarModelo { ModeloDeMais(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val termo by modelo.termo.collectAsStateWithLifecycle()
    val resultados by modelo.resultados.collectAsStateWithLifecycle()
    var mostrandoPendencias by remember { mutableStateOf(false) }
    val abrirLink = LocalUriHandler.current
    val enderecos = remember { EnderecosDoSite(BuildConfig.PORTAL_BASE) }
    var falhaDoLink by remember { mutableStateOf<String?>(null) }
    fun abrir(url: String, semApp: String) {
        falhaDoLink = if (runCatching { abrirLink.openUri(url) }.isFailure) semApp else null
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { modelo.atualizar() }
    if (mostrandoPendencias) PendenciasDeSincronizacao { mostrandoPendencias = false }

    val campo = estado.perfil.conduzVisita
    val gestao = estado.perfil.veCusto
    val grupos = listOf(
        "Operação" to listOfNotNull(
            ModuloDeMais("Produção e lotes", "Etiquetar o que foi produzido", Icons.Outlined.Inventory2) { aoAbrir(DestinoDeMais.PRODUCAO) }.takeIf { campo },
            ModuloDeMais("Validades", null, Icons.Outlined.Schedule) { aoAbrir(DestinoDeMais.VALIDADES) }.takeIf { campo },
            ModuloDeMais("Temperaturas", null, Icons.Outlined.Thermostat) { aoAbrir(DestinoDeMais.TEMPERATURAS) }.takeIf { campo },
            ModuloDeMais("Plano de ação", estado.modulos.planoDeAcao, Icons.Outlined.Assignment) { aoAbrir(DestinoDeMais.PLANO_DE_ACAO) },
            ModuloDeMais("Documentos", estado.modulos.documentos, Icons.Outlined.Description) { aoAbrir(DestinoDeMais.DOCUMENTOS) },
            ModuloDeMais("Plano APPCC", "Perigos, PCC e controles da unidade", Icons.Outlined.FactCheck) { aoAbrir(DestinoDeMais.PLANO_APPCC) }.takeIf { gestao },
            ModuloDeMais("Alérgenos", "O que cada preparação contém", Icons.Outlined.RestaurantMenu) { aoAbrir(DestinoDeMais.ALERGENOS) },
            ModuloDeMais("Manual e POPs", "Manual de Boas Práticas e os 4 POPs", Icons.Outlined.Description) { aoAbrir(DestinoDeMais.MANUAL_E_POPS) }.takeIf { gestao },
            ModuloDeMais("Ocorrências", if (estado.perfil == Perfil.CLIENTE) "Reclamações e incidentes da unidade" else "Registrar reclamação, DTA ou falta de energia",
                Icons.Outlined.ReportProblem) { aoAbrir(DestinoDeMais.OCORRENCIAS) },
            ModuloDeMais("Relatório de perdas", "Baixas do período", Icons.Outlined.TrendingDown) { aoAbrir(DestinoDeMais.PERDAS) },
            ModuloDeMais("Recolhimento", "Do insumo aos lotes produzidos", Icons.Outlined.Inventory2) { aoAbrir(DestinoDeMais.RECOLHIMENTO) }.takeIf { gestao },
            ModuloDeMais("Equipe e carteira", "Pessoas e acessos", Icons.Outlined.Groups) { aoAbrir(DestinoDeMais.EQUIPE) },
            ModuloDeMais("Mural", "Avisos da consultoria", Icons.Outlined.Campaign) { aoAbrir(DestinoDeMais.MURAL) },
            ModuloDeMais("Treinamentos", "Cursos curtos com questionário", Icons.Outlined.School) { aoAbrir(DestinoDeMais.TREINAMENTOS) }.takeIf { estado.perfil != Perfil.CLIENTE }
        ),
        "Cadastros" to listOfNotNull(
            ModuloDeMais("Modelos de visita", estado.modulos.modelos, Icons.Outlined.Checklist) { aoAbrir(DestinoDeMais.MODELOS) }.takeIf { gestao },
            ModuloDeMais("Fichas técnicas", "Fichas e insumos", Icons.Outlined.RestaurantMenu) { aoAbrir(DestinoDeMais.FICHAS) }.takeIf { gestao },
            ModuloDeMais("Produtos", "Catálogo e regras de validade", Icons.Outlined.Storefront) { aoAbrir(DestinoDeMais.PRODUTOS) },
            ModuloDeMais("Equipamentos", estado.modulos.equipamentos, Icons.Outlined.Thermostat) { aoAbrir(DestinoDeMais.EQUIPAMENTOS) },
            ModuloDeMais("Impressoras", "Etiqueta direto na térmica, por Bluetooth ou Wi-Fi", Icons.Outlined.Print) { aoAbrir(DestinoDeMais.IMPRESSORAS) }
                .takeIf { estado.perfil != Perfil.CLIENTE }
        ),
        "Consulta" to listOf(
            ModuloDeMais("Legislação", "Normas e o que cada uma exige", Icons.Outlined.Gavel) { aoAbrir(DestinoDeMais.LEGISLACAO) },
            ModuloDeMais("Fornecedores", "Documentos e validade", Icons.Outlined.LocalShipping) { aoAbrir(DestinoDeMais.FORNECEDORES) }
        ),
        "Conta" to listOf(
            ModuloDeMais("Minha conta", if (estado.emDemonstracao) "Demonstração local" else estado.perfil.rotulo,
                Icons.Outlined.PersonOutline) { aoAbrir(DestinoDeMais.CONTA) },
            ModuloDeMais("Sincronização", estado.sincronizacao.ifBlank { null }, Icons.Outlined.Sync) { mostrandoPendencias = true }
        ),
        // O mesmo caminho do rodapé do portal: guias públicos, suporte e as páginas legais.
        "Ajuda" to listOfNotNull(
            ModuloDeMais("Guias de boas práticas", "RDC 216, temperaturas, validades e POPs", Icons.AutoMirrored.Outlined.MenuBook) {
                abrir(enderecos.guias, "Nenhum navegador disponível para abrir os guias. Acesse ${enderecos.guias}.")
            },
            enderecos.mailtoDeSuporte?.let { mailto ->
                ModuloDeMais("Falar com o suporte", enderecos.emailDeSuporte, Icons.Outlined.Email) {
                    abrir(mailto, "Nenhum app de e-mail neste aparelho. Escreva para ${enderecos.emailDeSuporte}.")
                }
            },
            ModuloDeMais("Privacidade e termos", "Como os dados da operação são tratados", Icons.Outlined.Policy) {
                abrir(enderecos.privacidade, "Nenhum navegador disponível. Acesse ${enderecos.privacidade}.")
            }
        )
    )

    AreaResponsiva(larguraMaxima = 840.dp) {
        CabecalhoDeTela(titulo = "Mais", subtitulo = "Todos os módulos da operação")
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            item { BuscaDaArea(termo, "Buscar lote, ficha, unidade ou pessoa", modelo::buscar) }
            if (BuscaLocal.normalizar(termo).length >= BuscaLocal.MINIMO_DE_LETRAS) {
                item {
                    GrupoDeMais(if (resultados.isEmpty()) "Nada encontrado" else "Resultados") {
                        if (resultados.isEmpty()) {
                            Text("Procure pelo código do lote, pelo nome da preparação, da unidade ou da pessoa.",
                                style = MaterialTheme.typography.bodySmall, color = LocalCores.current.tinta3)
                        }
                        resultados.forEachIndexed { indice, resultado ->
                            if (indice > 0) DivisorDeMais()
                            LinhaDeMais(
                                titulo = resultado.titulo,
                                estado = listOf(resultado.tipo.rotulo, resultado.detalhe).filter { it.isNotBlank() }.joinToString(" · "),
                                icone = when (resultado.tipo) {
                                    TipoDeResultado.LOTE -> Icons.Outlined.Inventory2
                                    TipoDeResultado.FICHA -> Icons.Outlined.RestaurantMenu
                                    TipoDeResultado.UNIDADE -> Icons.Outlined.Storefront
                                    TipoDeResultado.PESSOA -> Icons.Outlined.PersonOutline
                                }
                            ) {
                                when (resultado.tipo) {
                                    TipoDeResultado.LOTE -> aoAbrirLote(resultado.id)
                                    TipoDeResultado.FICHA -> aoAbrirFicha(resultado.id)
                                    TipoDeResultado.UNIDADE -> modelo.escolherUnidade(resultado.id, resultado.titulo, aoAbrirInicio)
                                    TipoDeResultado.PESSOA -> aoAbrir(DestinoDeMais.EQUIPE)
                                }
                            }
                        }
                    }
                }
            }
            falhaDoLink?.let { item { AvisoDeFormulario(it, modifier = Modifier.padding(horizontal = PadraoVisual.margem, vertical = 6.dp)) } }
            grupos.filter { it.second.isNotEmpty() }.forEach { (titulo, modulos) ->
                item {
                    GrupoDeMais(titulo) {
                        modulos.forEachIndexed { indice, modulo ->
                            if (indice > 0) DivisorDeMais()
                            LinhaDeMais(modulo.titulo, modulo.estado, modulo.icone, modulo.aoTocar)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GrupoDeMais(titulo: String, conteudo: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = PadraoVisual.margem, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SecaoDoInicio(titulo)
        CartaoDoInicio { conteudo() }
    }
}

@Composable
private fun DivisorDeMais() {
    Box(Modifier.fillMaxWidth().height(1.dp).background(LocalCores.current.linha2))
}

@Composable
private fun LinhaDeMais(titulo: String, estado: String?, icone: ImageVector, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio1)).clickable(role = Role.Button, onClick = aoTocar)
            .semantics(mergeDescendants = true) { contentDescription = listOfNotNull(titulo, estado).joinToString(", ") }
            .heightIn(min = 56.dp).padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        IconeDaLinha(icone, cores.acento, cores.acentoFundo)
        Column(Modifier.weight(1f)) {
            Text(titulo, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold, fontSize = 15.sp), color = cores.tinta,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
            estado?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = cores.tinta4, modifier = Modifier.size(18.dp))
    }
}
