package br.com.saniflow.core.painel

import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.SituacaoDoRoteiro
import java.text.Normalizer
import java.time.LocalDate

/**
 * A tela «Mais»: busca única e o estado de cada módulo.
 *
 * Substitui «Todos os módulos» do Início. A busca encontra lote, ficha, unidade
 * ou pessoa sem a pessoa saber em que módulo está; a linha de estado ao lado de
 * cada módulo diz se vale abrir.
 */
enum class TipoDeResultado(val rotulo: String) {
    LOTE("Lote"), FICHA("Ficha técnica"), UNIDADE("Unidade"), PESSOA("Pessoa")
}

/** Um registro que pode ser encontrado. `chaves` são os textos em que a busca procura. */
data class Pesquisavel(
    val tipo: TipoDeResultado,
    val id: Id,
    val titulo: String,
    val detalhe: String,
    val chaves: List<String>
)

object BuscaLocal {

    /** Menos que isso devolve meia carteira para cada letra digitada. */
    const val MINIMO_DE_LETRAS = 2

    const val LIMITE_POR_TIPO = 5

    /**
     * Registros cujo texto contém todos os termos digitados.
     *
     * Sem acento e sem caixa: quem digita «pure» procura o «Purê», e quem
     * procura um lote digita o código como lembra, em minúscula. Começo de
     * palavra vem antes de meio de palavra, e cada tipo devolve no máximo
     * [LIMITE_POR_TIPO] — a lista é para escolher, não para ler.
     */
    fun buscar(termo: String, registros: List<Pesquisavel>): List<Pesquisavel> {
        val palavras = normalizar(termo).split(' ').filter { it.isNotBlank() }
        if (palavras.sumOf { it.length } < MINIMO_DE_LETRAS) return emptyList()
        return registros
            .mapNotNull { registro ->
                val texto = registro.chaves.joinToString(" ") { normalizar(it) }
                if (palavras.all { it in texto }) registro to pontos(texto, palavras) else null
            }
            .sortedWith(compareBy<Pair<Pesquisavel, Int>> { it.first.tipo.ordinal }.thenBy { it.second }.thenBy { it.first.titulo.lowercase() })
            .map { it.first }
            .groupBy { it.tipo }
            .values
            .flatMap { it.take(LIMITE_POR_TIPO) }
    }

    /** `Purê  RÚSTICO` vira `pure rustico`. */
    fun normalizar(texto: String): String =
        Normalizer.normalize(texto, Normalizer.Form.NFD)
            .replace(Regex("\\p{M}+"), "")
            .lowercase()
            .replace(Regex("\\s+"), " ")
            .trim()

    private fun pontos(texto: String, palavras: List<String>): Int =
        palavras.count { palavra -> !texto.startsWith(palavra) && !texto.contains(" $palavra") }
}

/**
 * A linha de estado de cada módulo da tela «Mais».
 *
 * Frase curta e com número: `3 atrasadas`, `vence em 20 dias`. Sem estado útil, a
 * função devolve nulo e a linha fica só com o nome do módulo.
 */
object EstadoDosModulos {

    fun planoDeAcao(abertas: List<NaoConformidade>, hoje: LocalDate): String {
        val atrasadas = abertas.count { it.atrasada(hoje) }
        return when {
            atrasadas == 1 -> "1 atrasada"
            atrasadas > 1 -> "$atrasadas atrasadas"
            abertas.size == 1 -> "1 aberta"
            abertas.size > 1 -> "${abertas.size} abertas"
            else -> "Em dia"
        }
    }

    fun documentos(documentos: List<Documento>, hoje: LocalDate): String? {
        val vigentes = PrecisaDeAtencao.vigentes(documentos)
        val vencidos = vigentes.count { it.vencido(hoje) }
        val proximo = vigentes
            .mapNotNull { it.diasParaVencer(hoje) }
            .filter { it in 0..PrecisaDeAtencao.DIAS_PARA_DOCUMENTO.toLong() }
            .minOrNull()
        return when {
            vencidos == 1 -> "1 vencido"
            vencidos > 1 -> "$vencidos vencidos"
            proximo == 0L -> "1 vence hoje"
            proximo == 1L -> "1 vence amanhã"
            proximo != null -> "1 vence em $proximo dias"
            vigentes.isEmpty() -> null
            vigentes.size == 1 -> "1 documento em dia"
            else -> "${vigentes.size} documentos em dia"
        }
    }

    /** `2 publicados · 1 rascunho`, contando uma linha por modelo, e não por versão. */
    fun modelos(atuais: List<Roteiro>): String? {
        val publicados = atuais.count { it.situacao == SituacaoDoRoteiro.PUBLICADO }
        val rascunhos = atuais.count { it.situacao == SituacaoDoRoteiro.RASCUNHO }
        return listOfNotNull(
            when (publicados) { 0 -> null; 1 -> "1 publicado"; else -> "$publicados publicados" },
            when (rascunhos) { 0 -> null; 1 -> "1 rascunho"; else -> "$rascunhos rascunhos" }
        ).joinToString(" · ").ifEmpty { null }
    }

    fun equipamentos(ativos: Int): String? = when (ativos) {
        0 -> null
        1 -> "1 ativo"
        else -> "$ativos ativos"
    }
}
