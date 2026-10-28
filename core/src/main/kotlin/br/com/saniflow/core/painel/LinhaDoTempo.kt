package br.com.saniflow.core.painel

import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.SituacaoCompromisso
import br.com.saniflow.core.modelo.TipoCompromisso
import java.time.Duration
import java.time.LocalDateTime
import java.time.LocalTime

/**
 * A linha do tempo do dia, no topo do Início da responsável técnica.
 *
 * O dia da profissional de campo não é uma lista de módulos: é o que já foi
 * feito, o que está em curso e o que vem depois, com a ação ao lado. Os dados já
 * existem no aparelho — compromisso da agenda e visita aberta —, e esta regra só
 * os junta numa leitura.
 *
 * Mora no núcleo porque a ordem e as frases precisam ser as mesmas no iOS.
 */
data class CompromissoNoPainel(
    val id: Id,
    val unidadeId: Id,
    val nomeDaUnidade: String,
    val profissionalId: Id,
    /** Nome de quem vai: aparece quando o compromisso foi delegado. */
    val nomeDoProfissional: String?,
    val quando: LocalDateTime,
    val duracaoEmMinutos: Int,
    val tipo: TipoCompromisso,
    val situacao: SituacaoCompromisso
)

/** Visita como o painel a lê: progresso para a aberta, nota para a encerrada. */
data class VisitaNoPainel(
    val id: Id,
    val unidadeId: Id,
    val nomeDaUnidade: String,
    val donoId: Id,
    val iniciadaEm: LocalDateTime,
    val encerradaEm: LocalDateTime?,
    val respondidos: Int,
    val total: Int,
    /** Nota da visita encerrada; nula enquanto ela está aberta. */
    val percentual: Int?
) {
    val progresso: Float get() = if (total <= 0) 0f else (respondidos.toFloat() / total).coerceIn(0f, 1f)
}

/** Onde o item está no dia. A ordem da enumeração não importa: a linha segue a hora. */
enum class MomentoNoDia { FEITO, AGORA, ATRASADO, A_SEGUIR }

/** O botão ao lado do item. */
enum class AcaoNoDia { CONTINUAR, VER }

data class ItemDoDia(
    val hora: LocalTime,
    val momento: MomentoNoDia,
    /** `feita`, `agora`, `em 2 h` — a linha pequena embaixo da hora. */
    val rotuloDoMomento: String,
    val titulo: String,
    val detalhe: String,
    /** Só para a visita em andamento: a barra de itens respondidos. */
    val progresso: Float?,
    val acao: AcaoNoDia,
    val unidadeId: Id,
    val visitaId: Id? = null,
    val compromissoId: Id? = null,
    /** Compromisso de outra pessoa da equipe, mostrado para quem delegou. */
    val delegado: Boolean = false
)

object LinhaDoTempo {

    /**
     * O dia de quem está usando o aparelho.
     *
     * A visita aberta pela própria profissional entra como «agora», com o
     * progresso; a encerrada hoje entra como «feita», com a nota. O compromisso
     * da mesma unidade some quando a visita já o representa — duas linhas para a
     * mesma ida à cozinha fariam a agenda parecer o dobro do que é. Compromisso
     * delegado continua aparecendo, com o primeiro nome de quem vai.
     */
    fun doDia(
        eu: Id,
        compromissos: List<CompromissoNoPainel>,
        visitas: List<VisitaNoPainel>,
        agora: LocalDateTime
    ): List<ItemDoDia> {
        val hoje = agora.toLocalDate()
        val minhas = visitas.filter { it.donoId == eu }
        val emCurso = minhas.filter { it.encerradaEm == null }
        val encerradasHoje = minhas.filter { it.encerradaEm?.toLocalDate() == hoje }
        val cobertas = (emCurso + encerradasHoje).map { it.unidadeId }.toSet()

        val itens = buildList {
            emCurso.forEach { visita ->
                add(
                    ItemDoDia(
                        hora = visita.iniciadaEm.toLocalTime(),
                        momento = MomentoNoDia.AGORA,
                        rotuloDoMomento = ROTULO_AGORA,
                        titulo = visita.nomeDaUnidade,
                        detalhe = "${visita.respondidos} de ${visita.total} itens",
                        progresso = visita.progresso,
                        acao = AcaoNoDia.CONTINUAR,
                        unidadeId = visita.unidadeId,
                        visitaId = visita.id
                    )
                )
            }
            encerradasHoje.forEach { visita ->
                add(
                    ItemDoDia(
                        hora = visita.iniciadaEm.toLocalTime(),
                        momento = MomentoNoDia.FEITO,
                        rotuloDoMomento = ROTULO_FEITA,
                        titulo = visita.nomeDaUnidade,
                        detalhe = visita.percentual?.let { "Visita encerrada · $it%" } ?: "Visita encerrada",
                        progresso = null,
                        acao = AcaoNoDia.VER,
                        unidadeId = visita.unidadeId,
                        visitaId = visita.id
                    )
                )
            }
            compromissos
                .filter { it.quando.toLocalDate() == hoje && it.situacao != SituacaoCompromisso.CANCELADA }
                .filter { it.profissionalId != eu || it.unidadeId !in cobertas }
                .forEach { add(doCompromisso(it, eu, agora)) }
        }
        return itens.sortedWith(compareBy<ItemDoDia> { it.hora }.thenBy { it.titulo })
    }

    private fun doCompromisso(compromisso: CompromissoNoPainel, eu: Id, agora: LocalDateTime): ItemDoDia {
        val delegado = compromisso.profissionalId != eu
        val fim = compromisso.quando.plusMinutes(compromisso.duracaoEmMinutos.toLong())
        val momento = when {
            compromisso.situacao == SituacaoCompromisso.CONCLUIDA -> MomentoNoDia.FEITO
            agora.isBefore(compromisso.quando) -> MomentoNoDia.A_SEGUIR
            agora.isAfter(fim) -> MomentoNoDia.ATRASADO
            else -> MomentoNoDia.AGORA
        }
        val quem = compromisso.nomeDoProfissional?.let(::primeiroNome)
        return ItemDoDia(
            hora = compromisso.quando.toLocalTime(),
            momento = momento,
            rotuloDoMomento = when (momento) {
                MomentoNoDia.FEITO -> ROTULO_FEITA
                MomentoNoDia.AGORA -> ROTULO_AGORA
                MomentoNoDia.ATRASADO -> ROTULO_ATRASADA
                MomentoNoDia.A_SEGUIR -> rotuloDeEspera(agora, compromisso.quando)
            },
            titulo = compromisso.nomeDaUnidade,
            detalhe = if (delegado && quem != null) "${compromisso.tipo.rotulo} · com $quem" else compromisso.tipo.rotulo,
            progresso = null,
            acao = AcaoNoDia.VER,
            unidadeId = compromisso.unidadeId,
            compromissoId = compromisso.id,
            delegado = delegado
        )
    }

    /** `em 40 min`, `em 2 h`. Hora cheia arredondada: «em 1,7 h» seria precisão falsa. */
    fun rotuloDeEspera(agora: LocalDateTime, quando: LocalDateTime): String {
        val minutos = Duration.between(agora, quando).toMinutes().coerceAtLeast(0)
        return if (minutos < 60) "em $minutos min" else "em ${(minutos + 30) / 60} h"
    }

    const val ROTULO_FEITA = "feita"
    const val ROTULO_AGORA = "agora"
    const val ROTULO_ATRASADA = "atrasada"
}

/** `Carla` de `Carla Mendes Souza`. Nome vazio devolve vazio. */
fun primeiroNome(nome: String): String = nome.trim().substringBefore(' ')

/** `AP` de `Ana Paula Ribeiro`, `EC` de `Equipe da cozinha`. */
fun iniciais(nome: String): String = nome.trim().split(Regex("\\s+"))
    .filter { it.isNotBlank() && it.first().isUpperCase() }
    .take(2)
    .joinToString("") { it.first().uppercase() }
    .ifEmpty { nome.trim().take(1).uppercase() }
