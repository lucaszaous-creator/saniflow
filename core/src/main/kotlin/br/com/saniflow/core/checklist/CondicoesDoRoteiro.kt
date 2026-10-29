package br.com.saniflow.core.checklist

import br.com.saniflow.core.modelo.CondicaoDoItem
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.Roteiro

/**
 * Lógica condicional dos modelos de visita (G2 da varredura de concorrentes).
 *
 * Cada item pode ter até duas regras, uma para "conforme" e outra para "não
 * conforme". A regra que dispara exige evidência (foto, comentário, apontamento)
 * e mostra sub-itens. Um item citado em `mostrarItens` de alguém é sub-item:
 * fica oculto até uma regra de um item visível abri-lo. Item oculto não precisa
 * de resposta e sai da nota como o N/A.
 *
 * A avaliação é pura, sem tela nem banco, para app, iOS e portal chegarem ao
 * mesmo resultado (core/src/test/resources/condicoes-casos.json, conferido
 * também por api/test/nota-da-visita.test.js). A validação do modelo é a mesma
 * do servidor (migration 20261030080000_peso_e_condicoes_nos_modelos).
 */
object CondicoesDoRoteiro {

    const val PESO_MINIMO = 1
    const val PESO_MAXIMO = 5
    const val MAXIMO_DE_SUBITENS_POR_REGRA = 50

    /** Respostas que podem disparar uma regra. */
    val GATILHOS: Set<RespostaDeItem> = setOf(RespostaDeItem.NAO_CONFORME, RespostaDeItem.CONFORME)

    data class Exigencias(
        val foto: Boolean = false,
        val comentario: Boolean = false,
        val acao: Boolean = false
    ) {
        val alguma: Boolean get() = foto || comentario || acao

        operator fun plus(outra: Exigencias) =
            Exigencias(foto || outra.foto, comentario || outra.comentario, acao || outra.acao)

        /** `foto, comentário e apontamento`: para as frases da tela e do relatório. */
        fun rotulo(): String = listOfNotNull(
            "foto".takeIf { foto },
            "comentário".takeIf { comentario },
            "apontamento".takeIf { acao }
        ).let { partes ->
            if (partes.size <= 1) partes.joinToString("") else partes.dropLast(1).joinToString(", ") + " e " + partes.last()
        }
    }

    data class Avaliacao(
        /** Itens que a visita mostra, na ordem do modelo. */
        val visiveis: List<Id>,
        /** Sub-itens que nenhuma regra abriu. */
        val ocultos: Set<Id>,
        /** Evidência exigida pelas regras que dispararam, por item visível. */
        val exigencias: Map<Id, Exigencias>,
        /** Sub-item visível → itens cujas regras o abriram. */
        val abertoPor: Map<Id, List<Id>>
    ) {
        fun visivel(id: Id): Boolean = id !in ocultos
        fun exigenciasDe(id: Id): Exigencias = exigencias[id] ?: Exigencias()
    }

    /** Ids citados em alguma regra: os sub-itens do modelo. */
    fun subItens(itens: List<ItemDeRoteiro>): Set<String> =
        itens.flatMap { item -> item.condicoes.flatMap { it.mostrarItens } }.map { chave(it) }.toSet()

    fun dispara(condicao: CondicaoDoItem, resposta: RespostaDeItem?): Boolean =
        resposta != null && resposta == condicao.quando

    fun avaliar(roteiro: Roteiro, respostas: Map<Id, RespostaDeItem>): Avaliacao = avaliar(roteiro.itens, respostas)

    fun avaliar(itens: List<ItemDeRoteiro>, respostas: Map<Id, RespostaDeItem>): Avaliacao {
        val ordenados = itens.sortedBy { it.ordem }
        val sub = subItens(ordenados)
        val porChave = respostas.mapKeys { chave(it.key) }
        fun resposta(item: ItemDeRoteiro) = porChave[chave(item.id)]

        val memo = HashMap<String, Boolean>()
        val emCurso = HashSet<String>()
        fun visivel(item: ItemDeRoteiro): Boolean {
            val k = chave(item.id)
            memo[k]?.let { return it }
            if (k !in sub) return true.also { memo[k] = true }
            // Ciclo não passa na validação; aqui ele só não abre nada.
            if (!emCurso.add(k)) return false
            val aberto = ordenados.any { pai ->
                pai.condicoes.any { c -> c.mostrarItens.any { chave(it) == k } && dispara(c, resposta(pai)) } && visivel(pai)
            }
            emCurso.remove(k)
            memo[k] = aberto
            return aberto
        }

        val visiveis = ordenados.filter(::visivel)
        val chavesVisiveis = visiveis.map { chave(it.id) }.toSet()
        val exigencias = LinkedHashMap<Id, Exigencias>()
        val abertoPor = LinkedHashMap<Id, MutableList<Id>>()
        for (item in visiveis) {
            val r = resposta(item)
            val disparadas = item.condicoes.filter { dispara(it, r) }
            val soma = disparadas.fold(Exigencias()) { acc, c -> acc + Exigencias(c.exigirFoto, c.exigirComentario, c.exigirAcao) }
            if (soma.alguma) exigencias[item.id] = soma
            disparadas.flatMap { it.mostrarItens }.forEach { alvo ->
                val destino = ordenados.firstOrNull { chave(it.id) == chave(alvo) } ?: return@forEach
                if (chave(destino.id) in chavesVisiveis) {
                    val lista = abertoPor.getOrPut(destino.id) { mutableListOf() }
                    if (item.id !in lista) lista += item.id
                }
            }
        }
        return Avaliacao(
            visiveis = visiveis.map { it.id },
            ocultos = ordenados.filterNot { chave(it.id) in chavesVisiveis }.map { it.id }.toSet(),
            exigencias = exigencias,
            abertoPor = abertoPor
        )
    }

    /**
     * As regras do item em frases, como o portal mostra (descreverRegras):
     * `Se a resposta for Não conforme: exige foto e comentário; mostra Termômetro calibrado.`
     */
    fun descrever(item: ItemDeRoteiro, itens: List<ItemDeRoteiro>): List<String> = item.condicoes.map { c ->
        val gatilho = when {
            item.tipo == br.com.saniflow.core.modelo.TipoDeItem.NUMERO && c.quando == RespostaDeItem.NAO_CONFORME -> "Se o valor ficar fora da faixa"
            item.tipo == br.com.saniflow.core.modelo.TipoDeItem.NUMERO -> "Se o valor ficar dentro da faixa"
            c.quando == RespostaDeItem.NAO_CONFORME -> "Se a resposta for Não conforme"
            else -> "Se a resposta for Conforme"
        }
        val partes = mutableListOf<String>()
        Exigencias(c.exigirFoto, c.exigirComentario, c.exigirAcao).takeIf { it.alguma }?.let { partes += "exige ${it.rotulo()}" }
        val titulos = c.mostrarItens.map { alvo -> itens.firstOrNull { chave(it.id) == chave(alvo) }?.titulo ?: "item removido" }
        if (titulos.isNotEmpty()) partes += "mostra " + juntar(titulos)
        "$gatilho: ${partes.joinToString("; ")}."
    }

    private fun juntar(partes: List<String>): String =
        if (partes.size <= 1) partes.joinToString("") else partes.dropLast(1).joinToString(", ") + " e " + partes.last()

    // ── Validação do modelo ──────────────────────────────────────────────────

    data class Problema(val itemId: Id, val codigo: String, val mensagem: String)

    /**
     * Problemas de peso, item crítico e regras. Lista vazia: o modelo pode ser
     * gravado. Os códigos são os mesmos do portal (site/portal/modelos-regras.js);
     * o servidor recusa o mesmo conjunto com `ROTEIRO_INVALIDO`.
     */
    fun problemas(itens: List<ItemDeRoteiro>): List<Problema> {
        val ordenados = itens.sortedBy { it.ordem }
        val porChave = ordenados.associateBy { chave(it.id) }
        val problemas = mutableListOf<Problema>()
        fun nome(item: ItemDeRoteiro) = "Item ${item.ordem} (${item.titulo.take(40)})"
        for (item in ordenados) {
            fun p(codigo: String, frase: String) { problemas += Problema(item.id, codigo, "${nome(item)}: $frase") }
            if (item.peso !in PESO_MINIMO..PESO_MAXIMO) p("PESO_INVALIDO", "o peso vai de 1 a 5.")
            if (item.condicoes.isEmpty()) continue
            if (item.tipo.informativo) { p("REGRA_EM_ITEM_INFORMATIVO", "itens de texto ou foto não têm regras."); continue }
            if (item.condicoes.size > GATILHOS.size) p("REGRAS_DEMAIS", "use uma regra para conforme e outra para não conforme.")
            if (item.condicoes.any { it.quando !in GATILHOS }) p("GATILHO_INVALIDO", "a regra vale para conforme ou não conforme.")
            if (item.condicoes.map { it.quando }.distinct().size != item.condicoes.size) p("GATILHO_REPETIDO", "já existe uma regra para esta resposta.")
            for (c in item.condicoes) {
                if (!c.exigirFoto && !c.exigirComentario && !c.exigirAcao && c.mostrarItens.isEmpty())
                    p("REGRA_SEM_EFEITO", "a regra precisa exigir alguma evidência ou mostrar itens.")
                if (c.mostrarItens.size > MAXIMO_DE_SUBITENS_POR_REGRA) p("SUBITENS_DEMAIS", "uma regra mostra até 50 itens.")
                if (c.mostrarItens.map(::chave).distinct().size != c.mostrarItens.size) p("SUBITEM_REPETIDO", "o mesmo item aparece duas vezes na regra.")
                if (c.mostrarItens.any { chave(it) == chave(item.id) }) p("AUTORREFERENCIA", "o item não pode mostrar a si mesmo.")
                if (c.mostrarItens.any { chave(it) !in porChave }) p("ITEM_INEXISTENTE", "a regra mostra um item que não está no modelo.")
            }
        }
        ciclo(ordenados)?.let { caminho ->
            val titulos = caminho.mapNotNull { porChave[it]?.titulo?.take(40) }
            val primeiro = porChave.getValue(caminho.first())
            problemas += Problema(primeiro.id, "CICLO",
                "As regras formam um ciclo: ${titulos.joinToString(" → ")}. Um sub-item não pode voltar a abrir quem o abriu.")
        }
        return problemas.distinctBy { it.itemId to it.codigo }
    }

    /** Primeiro ciclo encontrado nas ligações "mostra", como caminho de chaves; `null` sem ciclo. */
    private fun ciclo(itens: List<ItemDeRoteiro>): List<String>? {
        val arestas = itens.associate { item ->
            chave(item.id) to item.condicoes.flatMap { it.mostrarItens }.map(::chave).filter { it != chave(item.id) }
        }
        val estado = HashMap<String, Int>() // 1 = na pilha, 2 = concluído
        val pilha = ArrayList<String>()
        fun visitar(no: String): List<String>? {
            estado[no] = 1
            pilha += no
            for (proximo in arestas[no].orEmpty()) {
                when (estado[proximo]) {
                    1 -> return pilha.subList(pilha.indexOf(proximo), pilha.size).toList() + proximo
                    null -> if (proximo in arestas) visitar(proximo)?.let { return it }
                }
            }
            pilha.removeAt(pilha.size - 1)
            estado[no] = 2
            return null
        }
        for (item in itens) {
            val k = chave(item.id)
            if (estado[k] == null) visitar(k)?.let { return it }
        }
        return null
    }

    private fun chave(id: Id): String = id.valor.lowercase()
}
