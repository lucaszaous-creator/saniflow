package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.cadastro.CarteiraDeUnidades
import br.com.saniflow.core.cadastro.SituacaoDaUnidade
import br.com.saniflow.core.modelo.Id
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import java.time.LocalDate

/**
 * A carteira como a escolha de unidade mostra: cada cozinha com o que pede agora,
 * na ordem por risco da carteira do Início. Tudo vem do banco local, então
 * funciona sem rede.
 */
@OptIn(ExperimentalCoroutinesApi::class)
fun situacoesDasUnidades(
    cadastro: RepositorioDeCadastro,
    lotes: RepositorioDeLotes,
    visitas: RepositorioDeVisitas,
    painel: RepositorioDoPainel,
    profissionalId: Id?,
    hoje: () -> LocalDate = LocalDate::now
): Flow<List<SituacaoDaUnidade>> {
    val emCurso = profissionalId?.let(visitas::emCursoPorUnidade) ?: flowOf(emptyMap())
    return combine(cadastro.unidades(), emCurso) { unidades, abertas -> unidades to abertas }
        .flatMapLatest { (unidades, abertas) ->
            if (unidades.isEmpty()) return@flatMapLatest flowOf(emptyList())
            combine(unidades.map { unidade ->
                combine(lotes.resumoDeValidades(unidade.id), visitas.abertasDaUnidade(unidade.id)) { validades, ncs ->
                    SituacaoDaUnidade(
                        unidade = unidade,
                        visita = abertas[unidade.id],
                        lotesVencidos = validades.vencidos,
                        lotesVencemEm48h = validades.vencemEm48h,
                        naoConformidadesAbertas = ncs.size
                    )
                }
            }) { it.toList() }
        }
        .map { situacoes ->
            val historico = painel.historicoDeVisitas(situacoes.map { it.unidade.id.valor }, hoje())
            CarteiraDeUnidades.ordenar(situacoes.map { s ->
                historico[s.unidade.id.valor]?.let { s.copy(ultimoPercentual = it.ultimoPercentual, diasSemVisita = it.diasSemVisita) } ?: s
            })
        }
}
