package br.com.saniflow.dados

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.text.Normalizer
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/**
 * Biblioteca de legislação (docs/plano-ondas-1-4.md, item 8).
 *
 * O catálogo é o mesmo arquivo do portal, `site/portal/dados/legislacao.json`,
 * empacotado como asset pelo `build.gradle.kts`: funciona sem rede e não há
 * segunda cópia para sair de sincronia. O formato é conferido por
 * `api/test/legislacao.test.js`.
 */
@Serializable
data class CatalogoDeLegislacao(
    val versao: Int,
    val conferidaEm: String,
    val aviso: String,
    val temas: List<TemaDeLegislacao>,
    val normas: List<Norma>
) {
    fun nomeDoTema(id: String): String = temas.firstOrNull { it.id == id }?.nome ?: id
}

@Serializable
data class TemaDeLegislacao(val id: String, val nome: String)

@Serializable
data class Norma(
    val id: String,
    val sigla: String,
    val titulo: String,
    val orgao: String,
    val esfera: String,
    val uf: String? = null,
    val municipio: String? = null,
    val situacao: String,
    val vigenciaDesde: String? = null,
    val alteradaPor: List<String> = emptyList(),
    val substituidaPor: String? = null,
    val revogadaPor: String? = null,
    val mudanca: MudancaProgramada? = null,
    val temas: List<String>,
    val paraQuem: String,
    val resumo: String,
    val pontosChave: List<PontoChave>,
    val modulos: List<String> = emptyList(),
    val fontes: List<FonteOficial>,
    val conferidaEm: String,
    val conferir: String? = null,
    val observacao: String? = null
) {
    /** "Federal · ANVISA", "Municipal · São Paulo (SP) · Secretaria…". */
    val lugar: String
        get() = listOfNotNull(
            Legislacao.ESFERAS[esfera],
            if (municipio != null) "$municipio ($uf)" else uf,
            orgao
        ).joinToString(" · ")
}

@Serializable
data class MudancaProgramada(val data: String, val tipo: String, val texto: String)

@Serializable
data class PontoChave(val texto: String, val referencia: String? = null)

@Serializable
data class FonteOficial(val rotulo: String, val url: String)

/** Situação no dia: a chave filtra, o rótulo aparece na tela. */
data class SituacaoDaNorma(val chave: Chave, val vigente: Boolean, val rotulo: String) {
    enum class Chave { VIGENTE, MUDANCA, REVOGADA }
}

enum class FiltroDeEsfera(val id: String?, val rotulo: String) {
    TODAS(null, "Todas as esferas"), FEDERAL("federal", "Federal"), ESTADUAL("estadual", "Estadual"), MUNICIPAL("municipal", "Municipal")
}

enum class FiltroDeSituacao(val rotulo: String) {
    TODAS("Todas as situações"), VIGENTES("Vigentes"), MUDANCA("Com mudança programada"), REVOGADAS("Revogadas")
}

object Legislacao {
    const val ARQUIVO = "legislacao.json"
    val ESFERAS = mapOf("federal" to "Federal", "estadual" to "Estadual", "municipal" to "Municipal")

    /** Só módulos que existem no app; o nome é o mesmo da tela Mais. */
    val MODULOS = mapOf(
        "temperaturas" to "Temperaturas",
        "validades" to "Validades",
        "documentos" to "Documentos",
        "visitas" to "Visitas",
        "fichas" to "Fichas técnicas"
    )

    private val json = Json { ignoreUnknownKeys = true }
    private val formatoBr = DateTimeFormatter.ofPattern("dd/MM/yyyy")

    fun ler(contexto: Context): CatalogoDeLegislacao =
        contexto.assets.open(ARQUIVO).bufferedReader(Charsets.UTF_8).use { decodificar(it.readText()) }

    fun decodificar(texto: String): CatalogoDeLegislacao = json.decodeFromString(texto)

    fun dataBr(iso: String): String = LocalDate.parse(iso).format(formatoBr)

    /**
     * A mesma regra de `site/portal/legislacao.js`: depois da data da mudança o
     * rótulo acompanha ("Vigente desde 01/02/2027") em vez de seguir anunciando.
     */
    fun situacaoEm(norma: Norma, hoje: LocalDate): SituacaoDaNorma {
        val mudanca = norma.mudanca
        val data = mudanca?.let { LocalDate.parse(it.data) }
        val passou = data != null && !data.isAfter(hoje)
        return when {
            norma.situacao == "revogada" -> SituacaoDaNorma(SituacaoDaNorma.Chave.REVOGADA, false, "Revogada")
            mudanca?.tipo == "deixa-de-valer" && data != null ->
                if (passou) SituacaoDaNorma(SituacaoDaNorma.Chave.REVOGADA, false, "Revogada desde ${data.format(formatoBr)}")
                else SituacaoDaNorma(SituacaoDaNorma.Chave.MUDANCA, true, "Vigente até ${data.minusDays(1).format(formatoBr)}")
            mudanca?.tipo == "entra-em-vigor" && data != null ->
                if (passou) SituacaoDaNorma(SituacaoDaNorma.Chave.VIGENTE, true, "Vigente desde ${data.format(formatoBr)}")
                else SituacaoDaNorma(SituacaoDaNorma.Chave.MUDANCA, false, "Passa a valer em ${data.format(formatoBr)}")
            norma.alteradaPor.isNotEmpty() -> SituacaoDaNorma(SituacaoDaNorma.Chave.VIGENTE, true, "Vigente, com alterações")
            else -> SituacaoDaNorma(SituacaoDaNorma.Chave.VIGENTE, true, "Vigente")
        }
    }

    fun normalizar(texto: String): String =
        Normalizer.normalize(texto, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()

    private fun compacto(texto: String) = normalizar(texto).replace(Regex("[^a-z0-9]"), "")

    fun filtrar(
        catalogo: CatalogoDeLegislacao,
        busca: String,
        esfera: FiltroDeEsfera,
        tema: String?,
        situacao: FiltroDeSituacao,
        hoje: LocalDate
    ): List<Pair<Norma, SituacaoDaNorma>> {
        val termo = normalizar(busca).trim()
        val termoCompacto = compacto(busca)
        return catalogo.normas.map { it to situacaoEm(it, hoje) }
            .filter { (n, s) ->
                (esfera.id == null || n.esfera == esfera.id) &&
                    (tema == null || tema in n.temas) &&
                    when (situacao) {
                        FiltroDeSituacao.TODAS -> true
                        FiltroDeSituacao.VIGENTES -> s.vigente
                        FiltroDeSituacao.MUDANCA -> s.chave == SituacaoDaNorma.Chave.MUDANCA
                        FiltroDeSituacao.REVOGADAS -> s.chave == SituacaoDaNorma.Chave.REVOGADA
                    } &&
                    (termo.isEmpty() || normalizar(textoDeBusca(catalogo, n)).contains(termo) ||
                        (termoCompacto.length >= 3 && compacto("${n.sigla} ${n.titulo}").contains(termoCompacto)))
            }
            // Revogadas por último: ficam para quem procura, sem ocupar o topo.
            .sortedBy { (_, s) -> s.chave == SituacaoDaNorma.Chave.REVOGADA }
    }

    /** Mudanças ainda por vir, da mais próxima para a mais distante. */
    fun proximasMudancas(catalogo: CatalogoDeLegislacao, hoje: LocalDate): List<Norma> =
        catalogo.normas.filter { n -> n.situacao != "revogada" && n.mudanca?.let { LocalDate.parse(it.data).isAfter(hoje) } == true }
            .sortedWith(compareBy<Norma> { it.mudanca!!.data }.thenBy { if (it.mudanca!!.tipo == "entra-em-vigor") 0 else 1 })

    private fun textoDeBusca(catalogo: CatalogoDeLegislacao, n: Norma) = buildString {
        append(n.sigla).append(' ').append(n.titulo).append(' ').append(n.orgao).append(' ')
        append(n.uf.orEmpty()).append(' ').append(n.municipio.orEmpty()).append(' ')
        append(n.resumo).append(' ').append(n.paraQuem).append(' ')
        n.temas.forEach { append(catalogo.nomeDoTema(it)).append(' ') }
        n.pontosChave.forEach { append(it.texto).append(' ') }
    }
}
