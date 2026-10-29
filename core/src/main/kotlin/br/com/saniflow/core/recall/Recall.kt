package br.com.saniflow.core.recall

import java.text.Normalizer
import java.time.LocalDate

/**
 * Recolhimento (recall): do insumo ao que foi produzido com ele
 * (docs/plano-ondas-1-4.md, item 15).
 *
 * O caminho que existe nos registros é lote → produto → ficha técnica →
 * insumos. O lote não guarda a versão da ficha usada, então o recolhimento
 * considera todas as versões da ficha do produto naquela unidade: na dúvida, o
 * lote entra na lista e a responsável técnica decide. Deixar um lote de fora é
 * o erro que não se desfaz.
 *
 * O insumo é procurado pelo nome, sem acento nem caixa, em todas as unidades:
 * cada unidade cadastra o próprio "Leite integral", e um lote do fornecedor
 * chega a várias cozinhas da carteira.
 *
 * A mesma regra roda no portal (site/portal/recall.js), conferida pelos casos
 * de core/src/test/resources/recall-casos.json.
 */
data class LoteNoRecall(
    val id: String,
    val unidadeId: String,
    val nomeDaUnidade: String,
    val produtoId: String,
    val nomeDoProduto: String,
    val codigo: String,
    /** Dia da manipulação, no fuso da unidade. */
    val manipuladoEm: LocalDate,
    val venceEm: LocalDate,
    val baixaMotivo: String? = null
)

data class FichaNoRecall(
    val id: String,
    val unidadeId: String,
    /** Produto atendido pela ficha; sem produto, a ficha não liga a lote nenhum. */
    val produtoId: String?,
    val nome: String,
    val versao: Int,
    val insumoIds: List<String>
)

data class InsumoNoRecall(val id: String, val unidadeId: String, val nome: String)

enum class SituacaoNoRecall(val rotulo: String, val selecionavel: Boolean) {
    ATIVO("Ativo", true),
    VENCIDO("Vencido, sem baixa", true),
    BAIXADO("Baixado", false),
    RECOLHIDO("Recolhido", false)
}

data class LoteAtingido(
    val lote: LoteNoRecall,
    val situacao: SituacaoNoRecall,
    /** `Molho branco · v2`: as fichas que ligam o lote ao insumo. */
    val fichas: List<String>
)

data class ComposicaoDoLote(val fichas: List<String>, val insumos: List<String>)

object Recall {

    const val MOTIVO = "RECOLHIMENTO"

    /** `Leite  Integral` e `leite integral` são o mesmo insumo; `Açúcar` e `acucar` também. */
    fun chave(nome: String): String =
        Normalizer.normalize(nome, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "")
            .lowercase().trim().replace(Regex("\\s+"), " ")

    /** Nome para mostrar: sem espaço sobrando. */
    fun nomeLimpo(nome: String): String = nome.trim().replace(Regex("\\s+"), " ")

    fun situacao(lote: LoteNoRecall, hoje: LocalDate): SituacaoNoRecall = when {
        lote.baixaMotivo == MOTIVO -> SituacaoNoRecall.RECOLHIDO
        !lote.baixaMotivo.isNullOrBlank() -> SituacaoNoRecall.BAIXADO
        lote.venceEm.isBefore(hoje) -> SituacaoNoRecall.VENCIDO
        else -> SituacaoNoRecall.ATIVO
    }

    private fun rotuloDaFicha(ficha: FichaNoRecall) = "${ficha.nome} · v${ficha.versao}"

    /**
     * Lotes manipulados entre [de] e [ate] (inclusive; nulo é sem limite) cujo
     * produto tem, na mesma unidade, alguma ficha que usa o insumo.
     * Do mais recente para o mais antigo; no mesmo dia, por unidade e código.
     */
    fun porInsumo(
        nomeDoInsumo: String,
        de: LocalDate?,
        ate: LocalDate?,
        lotes: List<LoteNoRecall>,
        fichas: List<FichaNoRecall>,
        insumos: List<InsumoNoRecall>,
        hoje: LocalDate
    ): List<LoteAtingido> {
        val alvo = chave(nomeDoInsumo)
        if (alvo.isEmpty()) return emptyList()
        val ids = insumos.filter { chave(it.nome) == alvo }.map { it.unidadeId to it.id }.toSet()
        val fichasQueUsam = fichas.filter { f -> f.produtoId != null && f.insumoIds.any { (f.unidadeId to it) in ids } }
        return lotes
            .filter { (de == null || !it.manipuladoEm.isBefore(de)) && (ate == null || !it.manipuladoEm.isAfter(ate)) }
            .mapNotNull { lote ->
                val ligadas = fichasQueUsam.filter { it.unidadeId == lote.unidadeId && it.produtoId == lote.produtoId }
                if (ligadas.isEmpty()) null
                else LoteAtingido(lote, situacao(lote, hoje), ligadas.sortedBy { it.versao }.map(::rotuloDaFicha).distinct())
            }
            .sortedWith(compareByDescending<LoteAtingido> { it.lote.manipuladoEm }
                .thenBy { it.lote.nomeDaUnidade }.thenBy { it.lote.codigo })
    }

    /** O que entrou no lote, pelas fichas do produto na unidade. Nomes sem repetir, em ordem alfabética. */
    fun composicao(lote: LoteNoRecall, fichas: List<FichaNoRecall>, insumos: List<InsumoNoRecall>): ComposicaoDoLote {
        val ligadas = fichas.filter { it.unidadeId == lote.unidadeId && it.produtoId == lote.produtoId }.sortedBy { it.versao }
        val porId = insumos.filter { it.unidadeId == lote.unidadeId }.associateBy { it.id }
        val nomes = ligadas.flatMap { it.insumoIds }.mapNotNull { porId[it]?.nome?.let(::nomeLimpo) }
            .distinctBy(::chave).sortedBy(::chave)
        return ComposicaoDoLote(ligadas.map(::rotuloDaFicha).distinct(), nomes)
    }

    /** Insumos que levam a algum lote: usados em ficha ligada a produto. Um nome por insumo. */
    fun insumosRastreaveis(fichas: List<FichaNoRecall>, insumos: List<InsumoNoRecall>): List<String> {
        val usados = fichas.filter { it.produtoId != null }.flatMap { f -> f.insumoIds.map { f.unidadeId to it } }.toSet()
        return insumos.filter { (it.unidadeId to it.id) in usados }.map { nomeLimpo(it.nome) }
            .distinctBy(::chave).sortedBy(::chave)
    }

    /**
     * A observação gravada na baixa de cada lote recolhido. Fica no histórico
     * do lote e diz, sem o relatório na mão, por que e por decisão de quem ele
     * saiu.
     */
    fun observacaoDaBaixa(referencia: String, insumo: String, fornecedor: String?, motivo: String): String =
        listOfNotNull(
            "Recolhimento $referencia",
            "Insumo: ${insumo.trim()}",
            fornecedor?.trim()?.takeIf { it.isNotEmpty() }?.let { "Fornecedor: $it" },
            motivo.trim().takeIf { it.isNotEmpty() }
        ).joinToString(" · ").take(2000)

    /** `R-20261028-1430`: data e hora da decisão, para citar no relatório e na baixa. */
    fun referencia(dia: LocalDate, hora: Int, minuto: Int): String =
        "R-%04d%02d%02d-%02d%02d".format(dia.year, dia.monthValue, dia.dayOfMonth, hora, minuto)
}
