package br.com.saniflow.core.cadastro

/**
 * Categorias de produto (proposta aprovada em 04/11/2026): as de partida, na
 * ordem em que aparecem, e as que cada cozinha criou, em ordem alfabética.
 * A mesma lista do portal (site/portal/portal.js, CATEGORIAS_PADRAO).
 */
object CategoriasDeProduto {
    val PADRAO: List<String> = listOf(
        "Molhos", "Carnes", "Aves", "Peixes", "Guarnições", "Sopas", "Bases e caldos", "Panificação", "Sobremesas"
    )

    /** As de partida e, depois, as que a unidade já usa (sem repetir e sem vazio). */
    fun sugeridas(existentes: Collection<String>): List<String> {
        val proprias = existentes.map { it.trim() }.filter { it.isNotEmpty() && it !in PADRAO }.distinct()
            .sortedWith(compareBy(java.text.Collator.getInstance(java.util.Locale.forLanguageTag("pt-BR"))) { it })
        return PADRAO + proprias
    }
}
