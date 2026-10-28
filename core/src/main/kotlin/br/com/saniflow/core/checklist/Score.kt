package br.com.saniflow.core.checklist

import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.core.modelo.Visita

/**
 * Score de conformidade da visita.
 *
 * Itens marcados como N/A saem do denominador: uma cozinha sem forno não pode
 * ser penalizada por não ter registro de forno. O score é conformes sobre
 * conformes mais não conformes, arredondado ao inteiro mais próximo.
 */
data class ScoreDeConformidade(
    val conformes: Int,
    val naoConformes: Int,
    val naoSeAplica: Int,
    val naoRespondidos: Int,
    /** Itens informativos respondidos (texto, foto): feitos, mas fora da nota. */
    val registrados: Int = 0
) {
    /** Itens que entram na conta. */
    val avaliados: Int get() = conformes + naoConformes

    val total: Int get() = conformes + naoConformes + naoSeAplica + naoRespondidos + registrados

    /** Itens já respondidos, de qualquer forma — o `34 de 48` da tela de checklist. */
    val respondidos: Int get() = conformes + naoConformes + naoSeAplica + registrados

    val completo: Boolean get() = naoRespondidos == 0

    /** Percentual inteiro de 0 a 100. Roteiro sem item avaliável devolve 100. */
    val percentual: Int
        get() = if (avaliados == 0) 100 else kotlin.math.round(conformes * 100.0 / avaliados).toInt()

    val faixa: FaixaDeConformidade get() = FaixaDeConformidade.de(percentual)

    /** Diferença em pontos contra a visita anterior: `+14 pontos`. */
    fun variacaoContra(scoreAnterior: Int?): Int? = scoreAnterior?.let { percentual - it }

    companion object {
        fun de(visita: Visita, roteiro: Roteiro): ScoreDeConformidade =
            de(roteiro.itens.map { visita.respostas[it.id]?.resposta })

        fun de(respostas: Collection<RespostaDeItem?>): ScoreDeConformidade {
            var conformes = 0
            var naoConformes = 0
            var naoSeAplica = 0
            var naoRespondidos = 0
            var registrados = 0
            for (r in respostas) when (r) {
                RespostaDeItem.CONFORME -> conformes++
                RespostaDeItem.NAO_CONFORME -> naoConformes++
                RespostaDeItem.NAO_SE_APLICA -> naoSeAplica++
                RespostaDeItem.REGISTRADO -> registrados++
                null -> naoRespondidos++
            }
            return ScoreDeConformidade(conformes, naoConformes, naoSeAplica, naoRespondidos, registrados)
        }
    }
}

/** Faixa de risco da unidade, usada para ordenar a lista "unidades que exigem atenção". */
enum class FaixaDeConformidade(val rotulo: String) {
    CRITICA("Crítica"),
    ATENCAO("Atenção"),
    ADEQUADA("Adequada"),
    EXCELENTE("Excelente");

    companion object {
        fun de(percentual: Int): FaixaDeConformidade = when {
            percentual < 70 -> CRITICA
            percentual < 85 -> ATENCAO
            percentual < 95 -> ADEQUADA
            else -> EXCELENTE
        }
    }
}

/**
 * Regra de bloqueio de encerramento.
 *
 * Encerrar a visita gera o PDF que vai para o cliente. Deixar item sem resposta
 * ou não conformidade sem prazo transformaria o relatório em documento frágil,
 * então o encerramento é barrado até que o essencial esteja preenchido.
 */
object EncerramentoDaVisita {

    data class Pendencia(val itemId: Id?, val descricao: String)

    fun pendenciasPara(visita: Visita, roteiro: Roteiro): List<Pendencia> {
        val pendencias = mutableListOf<Pendencia>()
        val itens = roteiro.itens + visita.itensExtras

        itens
            .filter { visita.respostas[it.id] == null }
            .forEach { pendencias += Pendencia(it.id, "Item sem resposta: ${it.texto.take(60)}") }

        itens.forEach { item ->
            val resposta = visita.respostas[item.id] ?: return@forEach
            if (resposta.resposta == RespostaDeItem.NAO_CONFORME &&
                item.exigeFotoQuandoNaoConforme &&
                resposta.anexos.isEmpty()
            ) {
                pendencias += Pendencia(item.id, "Não conformidade sem foto: ${item.texto.take(60)}")
            }
            if (item.tipo == TipoDeItem.FOTO &&
                resposta.resposta == RespostaDeItem.REGISTRADO &&
                resposta.anexos.isEmpty()
            ) {
                pendencias += Pendencia(item.id, "Item de foto sem foto: ${item.texto.take(60)}")
            }
        }

        visita.naoConformidades
            .filter { it.responsavel.isBlank() }
            .forEach { pendencias += Pendencia(it.itemId, "Apontamento sem responsável: ${it.descricao.take(60)}") }

        if (visita.assinatura == null) {
            pendencias += Pendencia(null, "Assinatura do responsável do estabelecimento não coletada")
        }

        return pendencias
    }

    fun podeEncerrar(visita: Visita, roteiro: Roteiro): Boolean =
        pendenciasPara(visita, roteiro).isEmpty()

    /** Prazo sugerido para o apontamento, a partir da gravidade escolhida. */
    fun prazoSugerido(gravidade: Gravidade, hoje: java.time.LocalDate): java.time.LocalDate =
        hoje.plusDays(gravidade.prazoSugeridoEmDias.toLong())
}
