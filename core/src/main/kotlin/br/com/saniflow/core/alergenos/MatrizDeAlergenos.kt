package br.com.saniflow.core.alergenos

import br.com.saniflow.core.ficha.Alergenico
import java.text.Normalizer

/**
 * Matriz de alérgenos da unidade (varredura de concorrentes, G11): cada
 * preparação vigente × cada grupo de alérgenos da RDC 727/2022, com
 * "Contém", "Pode conter" ou nada declarado.
 *
 * Os dados são os mesmos da rotulagem e da etiqueta: os alergênicos e o "pode
 * conter" de cada insumo, reunidos pelos ingredientes da ficha técnica. A linha
 * do glúten (Lei 10.674/2003) vem dos cereais com glúten. Só entram as fichas
 * vigentes (a versão substituída sai) e não arquivadas.
 *
 * Ausência de marca não é garantia de ausência: só quer dizer que nenhum
 * insumo da ficha declarou aquele alérgeno. Por isso uma ficha com
 * ingrediente sem insumo cadastrado (ou sem ingredientes) fica "incompleta"
 * e nunca aparece num filtro "sem …".
 *
 * O portal (site/portal/alergenos.js) e a API (api/src/alergenos.js) repetem
 * esta regra; os casos de core/src/test/resources/alergenos-casos.json
 * conferem os três.
 */
object MatrizDeAlergenos {

    const val GLUTEN = "GLUTEN"

    enum class Marca(val rotulo: String) { CONTEM("Contém"), PODE_CONTER("Pode conter"), NADA("—") }

    data class Grupo(val codigo: String, val rotulo: String)

    /** Glúten primeiro, depois os grupos na ordem do anexo da RDC 727/2022. */
    val GRUPOS: List<Grupo> = listOf(Grupo(GLUTEN, "Glúten")) +
        Alergenico.entries.map { Grupo(it.name, it.rotulo.replaceFirstChar { c -> c.uppercaseChar() }) }

    data class Ficha(
        val id: String,
        val nome: String,
        val versao: Int = 1,
        val substituiVersao: String? = null,
        val arquivada: Boolean = false,
        /** Um por ingrediente; nulo ou vazio quando o ingrediente não aponta para insumo. */
        val insumoIds: List<String?> = emptyList()
    )

    data class Insumo(val id: String, val alergenicos: List<String> = emptyList(), val podeConter: List<String> = emptyList())

    data class Linha(
        val nome: String,
        val versao: Int,
        /** Códigos na ordem dos grupos, com GLUTEN quando há cereal com glúten. */
        val contem: List<String>,
        /** Códigos que só aparecem como "pode conter" (nunca repetem [contem]). */
        val podeConter: List<String>,
        val incompleta: Boolean
    ) {
        fun marca(grupo: String): Marca = when (grupo) {
            in contem -> Marca.CONTEM
            in podeConter -> Marca.PODE_CONTER
            else -> Marca.NADA
        }
    }

    data class Matriz(val grupos: List<Grupo>, val linhas: List<Linha>) {
        /** Grupos marcados em pelo menos uma preparação, na ordem da matriz. */
        val gruposComOcorrencia: List<String> =
            grupos.map { it.codigo }.filter { g -> linhas.any { it.marca(g) != Marca.NADA } }

        /**
         * Preparações sem nenhum dos [grupos] declarados ("sem glúten", "sem
         * leite"…). Preparação incompleta nunca passa: não dá para afirmar.
         */
        fun sem(grupos: Collection<String>): List<Linha> =
            linhas.filter { l -> !l.incompleta && grupos.all { l.marca(it) == Marca.NADA } }

        fun rotulo(codigo: String): String = grupos.firstOrNull { it.codigo == codigo }?.rotulo ?: codigo
    }

    private val conhecidos: Map<String, Alergenico> = Alergenico.entries.associateBy { it.name }

    fun normalizar(codigo: String): String = codigo.trim().uppercase()

    /** Nome para ordenar: sem acento, minúsculo, espaços simples. */
    fun chave(nome: String): String =
        Normalizer.normalize(nome, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "")
            .lowercase().trim().replace(Regex("\\s+"), " ")

    private fun rotuloDesconhecido(codigo: String): String =
        codigo.lowercase().replaceFirstChar { it.uppercaseChar() }

    fun montar(fichas: List<Ficha>, insumos: List<Insumo>): Matriz {
        val porId = insumos.associateBy { it.id }
        val substituidas = fichas.mapNotNull { it.substituiVersao?.takeIf { s -> s.isNotBlank() } }.toSet()
        val vigentes = fichas.filter { it.id !in substituidas && !it.arquivada }

        val extras = sortedSetOf<String>()
        val brutas = vigentes.map { f ->
            val usados = f.insumoIds.mapNotNull { id -> id?.takeIf { it.isNotBlank() }?.let(porId::get) }
            val incompleta = f.insumoIds.isEmpty() || usados.size < f.insumoIds.size
            val contem = usados.flatMap { it.alergenicos }.map(::normalizar).filter { it.isNotEmpty() && it != GLUTEN }.toSet()
            val pode = usados.flatMap { it.podeConter }.map(::normalizar).filter { it.isNotEmpty() && it != GLUTEN }.toSet() - contem
            extras += (contem + pode).filter { it !in conhecidos }
            Triple(f, contem to pode, incompleta)
        }

        val grupos = GRUPOS + extras.map { Grupo(it, rotuloDesconhecido(it)) }
        val ordem = grupos.mapIndexed { i, g -> g.codigo to i }.toMap()
        fun ordenar(codigos: Collection<String>) = codigos.sortedBy { ordem.getValue(it) }

        val linhas = brutas.map { (f, marcas, incompleta) ->
            val (contem, pode) = marcas
            val glutenContem = contem.any { conhecidos[it]?.contemGluten == true }
            val glutenPode = !glutenContem && pode.any { conhecidos[it]?.contemGluten == true }
            Linha(
                nome = f.nome.trim().replace(Regex("\\s+"), " "),
                versao = f.versao,
                contem = ordenar(contem + listOfNotNull(GLUTEN.takeIf { glutenContem })),
                podeConter = ordenar(pode + listOfNotNull(GLUTEN.takeIf { glutenPode })),
                incompleta = incompleta
            )
        }.sortedWith(compareBy<Linha> { chave(it.nome) }.thenBy { it.versao })

        return Matriz(grupos, linhas)
    }
}
