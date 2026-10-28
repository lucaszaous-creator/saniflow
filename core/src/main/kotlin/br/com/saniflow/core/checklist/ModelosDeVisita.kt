package br.com.saniflow.core.checklist

import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.SituacaoDoRoteiro

/**
 * Regras do ciclo de vida dos modelos de visita.
 *
 * As mesmas regras rodam no servidor; aqui elas servem para a tela não oferecer
 * o que o servidor vai recusar.
 */
object ModelosDeVisita {

    /**
     * Modelos que podem abrir uma visita: publicados e não substituídos por outra
     * versão publicada. A RDC 216 entra como qualquer outro.
     */
    fun vigentes(todos: List<Roteiro>): List<Roteiro> {
        val substituidos = todos
            .filter { it.situacao == SituacaoDoRoteiro.PUBLICADO }
            .mapNotNull { it.substituiVersao }
            .toSet()
        return todos
            .filter { it.situacao == SituacaoDoRoteiro.PUBLICADO && it.id !in substituidos }
            .sortedWith(compareBy<Roteiro> { !it.doSistema }.thenBy { it.nome.lowercase() })
    }

    /**
     * A versão mais recente de cada linhagem, de qualquer situação. É a lista da
     * tela de gestão: uma linha por modelo, não uma por versão.
     */
    fun atuais(todos: List<Roteiro>): List<Roteiro> {
        val substituidos = todos.mapNotNull { it.substituiVersao }.toSet()
        return todos
            .filter { it.id !in substituidos }
            .sortedWith(compareBy<Roteiro> { it.situacao.ordinal }.thenBy { it.nome.lowercase() })
    }

    /** Ids de todas as versões da linhagem do modelo, inclusive ele. */
    fun linhagem(roteiro: Roteiro, todos: List<Roteiro>): Set<Id> {
        val porId = todos.associateBy { it.id }
        val substitutoDe = todos.filter { it.substituiVersao != null }.associateBy { it.substituiVersao!! }
        val ids = linkedSetOf(roteiro.id)
        var anterior = roteiro.substituiVersao
        while (anterior != null && ids.add(anterior)) anterior = porId[anterior]?.substituiVersao
        var seguinte = substitutoDe[roteiro.id]
        while (seguinte != null && ids.add(seguinte.id)) seguinte = substitutoDe[seguinte.id]
        return ids
    }

    /** Raiz da linhagem: a versão 1. Visitas com a mesma raiz são comparáveis. */
    fun raiz(roteiroId: Id, todos: List<Roteiro>): Id {
        val porId = todos.associateBy { it.id }
        var atual = roteiroId
        val vistos = mutableSetOf(atual)
        while (true) {
            val anterior = porId[atual]?.substituiVersao ?: return atual
            if (!vistos.add(anterior)) return atual
            atual = anterior
        }
    }

    fun podeEditarItens(roteiro: Roteiro): Boolean =
        !roteiro.doSistema && roteiro.situacao == SituacaoDoRoteiro.RASCUNHO

    /** Publicado só vai para arquivado; arquivado volta para publicado; rascunho publica. */
    fun podeMudar(roteiro: Roteiro, para: SituacaoDoRoteiro): Boolean {
        if (roteiro.doSistema) return false
        return when (roteiro.situacao) {
            SituacaoDoRoteiro.RASCUNHO -> para == SituacaoDoRoteiro.PUBLICADO
            SituacaoDoRoteiro.PUBLICADO -> para == SituacaoDoRoteiro.ARQUIVADO
            SituacaoDoRoteiro.ARQUIVADO -> para == SituacaoDoRoteiro.PUBLICADO
        }
    }

    /** Uma nova versão só sai de um modelo publicado, e só se ele for o último da linhagem. */
    fun podeCriarNovaVersao(roteiro: Roteiro, todos: List<Roteiro>): Boolean =
        !roteiro.doSistema &&
            roteiro.situacao == SituacaoDoRoteiro.PUBLICADO &&
            todos.none { it.substituiVersao == roteiro.id }
}
