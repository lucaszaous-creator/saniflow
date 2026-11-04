package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.draw.clip
import androidx.compose.ui.Alignment
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Modulo
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.modelo.Profissional
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn

/**
 * Equipe e carteira.
 *
 * O site promete "nutricionistas, permissões por unidade e portal para o próprio
 * estabelecimento consultar os relatórios". Esta tela mostra quem é quem e o que
 * cada perfil alcança — e é de leitura, de propósito: mudar permissão de outra
 * pessoa a partir de um celular na cozinha, sem trilha nem confirmação, é como
 * uma conta de estagiário acaba assinando relatório técnico.
 *
 * A permissão continua sendo escrita no painel, com registro. Aqui ela é
 * conferida, que é o que quem está em campo precisa fazer.
 */
class ModeloDeEquipe(aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val profissionais: List<Profissional> = emptyList(),
        val unidades: List<Unidade> = emptyList()
    ) {
        fun nomeDaUnidade(id: br.com.saniflow.core.modelo.Id): String =
            unidades.firstOrNull { it.id == id }?.nome ?: "unidade fora da carteira"
    }

    val estado: StateFlow<Estado> = combine(
        aplicacao.repositorioDeCadastro.profissionais(),
        aplicacao.repositorioDeCadastro.unidades()
    ) { profissionais, unidades ->
        Estado(
            profissionais = profissionais.sortedWith(
                compareByDescending<Profissional> { it.ativo }.thenBy { it.nome }
            ),
            unidades = unidades
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())
}

@Composable
fun TelaEquipe(aoVoltar: () -> Unit) {
    val modelo: ModeloDeEquipe = lembrarModelo { ModeloDeEquipe(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()

    val ativos = estado.profissionais.count { it.ativo }
    var filtro by remember { mutableStateOf("Ativos") }
    val visiveis = estado.profissionais.filter { when (filtro) { "Ativos" -> it.ativo; "Inativos" -> !it.ativo; else -> true } }

    AreaResponsiva {
        val colunas = colunasDaArea()
        CabecalhoDeTela(
            titulo = "Equipe e carteira",
            subtitulo = "Perfis, permissões por unidade e portal do cliente",
            aoVoltar = aoVoltar
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                IndicadoresDaArea(listOf(ativos.toString() to "Pessoas ativas", estado.unidades.count { it.ativa }.toString() to "Unidades"))
                ChipsDaArea(listOf("Ativos", "Todos", "Inativos"), filtro, { it }, { filtro = it })
                SecaoDaArea("Profissionais da carteira")
            }
            if (visiveis.isEmpty()) {
                item {
                    EstadoDaArea(
                        titulo = "Carteira ainda não sincronizada",
                        detalhe = "As pessoas da equipe chegam com a primeira sincronização depois da entrada."
                    )
                }
            } else {
                registrosEmColunas(visiveis, colunas, key = { it.id.valor }, agruparNoCompacto = false) { pessoa ->
                    CartaoDePessoa(pessoa, estado)
                }
                item { Spacer(Modifier.height(96.dp)) }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CartaoDePessoa(pessoa: Profissional, estado: ModeloDeEquipe.Estado) {
    val cores = LocalCores.current

    BlocoDaArea {
        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            // Iniciais em quadro arredondado de 40dp, como a carteira do mockup.
            Box(Modifier.padding(end = 12.dp).size(40.dp).clip(RoundedCornerShape(Medidas.raio1))
                .background(if (pessoa.ativo) cores.acentoFundo else cores.papel3), contentAlignment = Alignment.Center) {
                Text(pessoa.nome.split(' ').filter { it.isNotBlank() }.take(2).joinToString("") { it.take(1) }.uppercase(),
                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Bold),
                    color = if (pessoa.ativo) cores.acento else cores.tinta3)
            }
            Column(Modifier.weight(1f)) {
                Text(
                    pessoa.nome,
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                    color = if (pessoa.ativo) cores.tinta else cores.tinta3,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    listOfNotNull(pessoa.email, pessoa.registroProfissional).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                // O selo do perfil vai embaixo: ao lado, ele espremia o nome em
                // duas linhas cortadas e o e-mail em reticências.
                Spacer(Modifier.height(6.dp))
                Selo(
                    texto = if (pessoa.ativo) pessoa.perfil.rotulo.lowercase() else "inativa",
                    tom = when {
                        !pessoa.ativo -> TomDeSelo.NEUTRO
                        pessoa.perfil == Perfil.RESPONSAVEL_TECNICA -> TomDeSelo.OK
                        pessoa.perfil == Perfil.CLIENTE -> TomDeSelo.INFO
                        else -> TomDeSelo.NEUTRO
                    }
                )
            }
        }

        Spacer(Modifier.height(Medidas.espaco))
        Text("Unidades", style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta3)
        Spacer(Modifier.height(4.dp))
        Text(
            alcanceDe(pessoa, estado),
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta2,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis
        )

        Spacer(Modifier.height(Medidas.espaco))
        Text("Módulos liberados", style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta3)
        Spacer(Modifier.height(6.dp))
        // FlowRow porque são até nove selos: em linha única eles sairiam da tela
        // no aparelho estreito, e cortar o nome de um módulo esconde justamente
        // a informação que a tela existe para dar.
        val liberados = Modulo.entries.filter { pessoa.podeUsar(it) }
        if (liberados.isEmpty()) Text("Nenhum módulo liberado para esta pessoa.", style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            liberados.forEach { modulo ->
                Selo(
                    texto = when (modulo) {
                        Modulo.ETIQUETAGEM -> "Catálogo"
                        Modulo.VALIDADES -> "Produção e validades"
                        else -> modulo.rotulo
                    },
                    tom = TomDeSelo.NEUTRO
                )
            }
        }

        if (pessoa.perfil.somenteLeitura) {
            Spacer(Modifier.height(Medidas.espacoCurto))
            Text(
                "Portal do cliente: consulta relatórios da própria unidade e não registra nada.",
                style = MaterialTheme.typography.bodySmall,
                color = cores.tinta3
            )
        }
    }
}

/** `Carteira inteira` ou `Vila Nova, Centro e mais 2`. */
private fun alcanceDe(pessoa: Profissional, estado: ModeloDeEquipe.Estado): String {
    if (pessoa.perfil == Perfil.RESPONSAVEL_TECNICA) {
        return "Todas as unidades da carteira"
    }
    if (pessoa.unidades.isEmpty()) return "Nenhuma unidade atribuída."

    val nomes = pessoa.unidades.map(estado::nomeDaUnidade).sorted()
    return when {
        nomes.size <= LIMITE_DE_NOMES -> nomes.joinToString(", ")
        else -> nomes.take(LIMITE_DE_NOMES).joinToString(", ") +
            " e mais ${nomes.size - LIMITE_DE_NOMES}"
    }
}

/** Três nomes cabem em duas linhas no aparelho mais estreito que o produto atende. */
private const val LIMITE_DE_NOMES = 3
