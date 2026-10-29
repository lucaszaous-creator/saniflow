package br.com.saniflow.core.checklist

import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.Visita
import java.time.LocalDate
import java.time.ZoneId

/**
 * Comparativo entre visitas.
 *
 * O site promete "comparativo entre visitas", e o que a consultoria precisa
 * mostrar ao cliente não é o score de hoje: é que o score subiu. Um número
 * isolado não prova trabalho feito — a série prova.
 *
 * O achado que esta comparação existe para produzir é a **reincidência**: item
 * não conforme em duas visitas seguidas. É a pior linha de um relatório de
 * inspeção, porque significa que houve apontamento, houve prazo, e nada mudou.
 * Encontrar isso à mão, folheando dois PDFs de quarenta e oito itens, é o tipo
 * de coisa que ninguém faz — e por isso a reincidência sobrevive.
 */
data class PontoDeConformidade(
    val visitaId: Id,
    val data: LocalDate,
    val percentual: Int,
    val naoConformidades: Int
) {
    val faixa: FaixaDeConformidade get() = FaixaDeConformidade.de(percentual)
}

/** Para onde o número foi. `ESTAVEL` é variação nula, não "quase igual". */
enum class Tendencia(val rotulo: String, val simbolo: String) {
    MELHOROU("Melhorou", "▲"),
    PIOROU("Piorou", "▼"),
    ESTAVEL("Estável", "="),
    SEM_BASE("Primeira visita", "—");

    companion object {
        fun de(variacao: Int?): Tendencia = when {
            variacao == null -> SEM_BASE
            variacao > 0 -> MELHOROU
            variacao < 0 -> PIOROU
            else -> ESTAVEL
        }
    }
}

/**
 * Um bloco do roteiro nas duas visitas.
 *
 * A comparação por bloco é o que transforma "caiu 6 pontos" em "caiu 6 pontos
 * em higienização". O primeiro dado gera preocupação; o segundo gera ação.
 */
data class BlocoComparado(
    val bloco: String,
    val antes: Int?,
    val agora: Int
) {
    val variacao: Int? get() = antes?.let { agora - it }
    val tendencia: Tendencia get() = Tendencia.de(variacao)

    /** `Higienização · 78% → 92% (▲ 14)`. */
    fun rotulo(): String = buildString {
        append(bloco).append(" · ")
        if (antes != null) append(antes).append("% → ")
        append(agora).append('%')
        variacao?.takeIf { it != 0 }?.let {
            append(" (").append(tendencia.simbolo).append(' ')
            append(kotlin.math.abs(it)).append(')')
        }
    }
}

/**
 * Item que continua não conforme.
 *
 * Guarda o título e não só o identificador: o comparativo é lido em tela e
 * impresso no relatório, e nos dois lugares o que importa é a frase.
 */
data class Reincidencia(val itemId: Id, val bloco: String, val titulo: String)

/**
 * O comparativo pronto para a tela e para o relatório.
 *
 * `anterior` é nulo na primeira visita da unidade, e isso não é caso de erro: é
 * a linha de base. Toda a leitura abaixo trata esse caso explicitamente em vez
 * de fingir que o score anterior era zero, que faria a primeira visita de
 * qualquer unidade parecer uma melhora de 90 pontos.
 */
data class ComparativoDeVisitas(
    val anterior: PontoDeConformidade?,
    val atual: PontoDeConformidade,
    val blocos: List<BlocoComparado>,
    val reincidentes: List<Reincidencia>,
    val resolvidos: List<Reincidencia>,
    val novos: List<Reincidencia>
) {
    val variacao: Int? get() = anterior?.let { atual.percentual - it.percentual }
    val tendencia: Tendencia get() = Tendencia.de(variacao)

    /** Blocos que pioraram, do que mais caiu para o que menos caiu. */
    val blocosQuePioraram: List<BlocoComparado>
        get() = blocos.filter { it.tendencia == Tendencia.PIOROU }.sortedBy { it.variacao }

    /** `92% · ▲ 14 pontos desde 12/03` — a linha do topo da tela. */
    fun resumo(): String {
        val base = "${atual.percentual}%"
        val ref = anterior ?: return "$base · primeira visita"
        val delta = atual.percentual - ref.percentual
        val quando = "%02d/%02d".format(ref.data.dayOfMonth, ref.data.monthValue)
        return when {
            delta > 0 -> "$base · ▲ $delta pontos desde $quando"
            delta < 0 -> "$base · ▼ ${-delta} pontos desde $quando"
            else -> "$base · estável desde $quando"
        }
    }
}

object Comparativo {

    /** Quantas visitas o gráfico do painel mostra. */
    const val PONTOS_NO_GRAFICO = 6

    /**
     * Série histórica, da mais antiga para a mais recente.
     *
     * Só visitas encerradas entram. Uma visita em andamento tem itens sem
     * resposta, e o score parcial dela desenharia uma queda no gráfico que
     * desaparece assim que a profissional termina de responder.
     */
    fun serie(
        visitas: List<Visita>,
        roteiro: Roteiro,
        fuso: ZoneId = ZoneId.systemDefault(),
        limite: Int = PONTOS_NO_GRAFICO
    ): List<PontoDeConformidade> = serie(visitas, { roteiro }, fuso, limite)

    /**
     * Série com o modelo de cada visita. Quem chama filtra as visitas da mesma
     * linhagem ([ModelosDeVisita.raiz]); visita cujo modelo não está disponível
     * fica fora, em vez de ganhar nota calculada sobre outro modelo.
     */
    fun serie(
        visitas: List<Visita>,
        roteiroDe: (Visita) -> Roteiro?,
        fuso: ZoneId = ZoneId.systemDefault(),
        limite: Int = PONTOS_NO_GRAFICO
    ): List<PontoDeConformidade> = visitas
        .filter { it.encerradaEm != null }
        .sortedBy { it.encerradaEm }
        .mapNotNull { visita -> roteiroDe(visita)?.let { visita to it } }
        .takeLast(limite)
        .map { (visita, roteiro) -> ponto(visita, roteiro, fuso) }

    fun ponto(visita: Visita, roteiro: Roteiro, fuso: ZoneId = ZoneId.systemDefault()): PontoDeConformidade =
        PontoDeConformidade(
            visitaId = visita.id,
            data = (visita.encerradaEm ?: visita.iniciadaEm).atZone(fuso).toLocalDate(),
            percentual = ScoreDeConformidade.de(visita, roteiro).percentual,
            naoConformidades = visita.naoConformidades.size
        )

    /**
     * Compara duas visitas do mesmo roteiro.
     *
     * Comparar visitas de roteiros diferentes daria um número que não significa
     * nada — bloco que não existe nos dois lados vira variação inventada. Quem
     * chama garante o roteiro; a função compara item a item pelo identificador,
     * que é o que sobrevive a uma reordenação do roteiro.
     */
    fun entre(
        anterior: Visita?,
        atual: Visita,
        roteiro: Roteiro,
        fuso: ZoneId = ZoneId.systemDefault()
    ): ComparativoDeVisitas = entre(anterior, roteiro, atual, roteiro, fuso)

    /**
     * Compara visitas feitas com versões diferentes do mesmo modelo.
     *
     * Item que mantém o id entre as versões é comparado; item que só existe numa
     * delas não vira reincidência nem resolução. Bloco que não existia antes
     * aparece sem valor anterior, como na primeira visita.
     */
    fun entre(
        anterior: Visita?,
        roteiroAnterior: Roteiro?,
        atual: Visita,
        roteiro: Roteiro,
        fuso: ZoneId = ZoneId.systemDefault()
    ): ComparativoDeVisitas {
        val base = roteiroAnterior ?: roteiro
        val idsEmComum = base.itens.map { it.id }.toSet() intersect roteiro.itens.map { it.id }.toSet()
        val naoConformesAntes = anterior?.let { naoConformes(it, base) intersect idsEmComum } ?: emptySet()
        val naoConformesAgora = naoConformes(atual, roteiro)
        val porId = base.itens.associateBy { it.id } + roteiro.itens.associateBy { it.id }

        fun descrever(ids: Set<Id>): List<Reincidencia> = ids
            .mapNotNull { porId[it] }
            .sortedBy { it.ordem }
            .map { Reincidencia(it.id, it.bloco, it.titulo) }

        return ComparativoDeVisitas(
            anterior = anterior?.let { ponto(it, base, fuso) },
            atual = ponto(atual, roteiro, fuso),
            blocos = roteiro.blocos.map { bloco ->
                BlocoComparado(
                    bloco = bloco,
                    antes = anterior?.takeIf { bloco in base.blocos }?.let { percentualDoBloco(it, base, bloco) },
                    agora = percentualDoBloco(atual, roteiro, bloco)
                )
            },
            reincidentes = descrever(naoConformesAntes intersect naoConformesAgora),
            resolvidos = descrever((naoConformesAntes - naoConformesAgora) intersect idsEmComum),
            novos = descrever(naoConformesAgora - naoConformesAntes)
        )
    }

    private fun naoConformes(visita: Visita, roteiro: Roteiro): Set<Id> = roteiro.itens
        .filter { visita.respostas[it.id]?.resposta == RespostaDeItem.NAO_CONFORME }
        .map { it.id }
        .toSet()

    /** Com peso e regras, como a nota geral; modelo sem peso e sem regra dá a conta de sempre. */
    private fun percentualDoBloco(visita: Visita, roteiro: Roteiro, bloco: String): Int {
        val respostas = visita.respostas.mapValues { it.value.resposta }
        return ScoreDeConformidade
            .de(roteiro.itensDoBloco(bloco), respostas, CondicoesDoRoteiro.avaliar(roteiro.itens, respostas))
            .percentual
    }
}
