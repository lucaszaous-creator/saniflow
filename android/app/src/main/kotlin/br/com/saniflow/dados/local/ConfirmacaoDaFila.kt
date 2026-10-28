package br.com.saniflow.dados.local

import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao

object ConfirmacaoDaFila {
    fun ids(aceitos: List<String>, enviados: List<AlteracaoPendente>, fila: List<AlteracaoPendente>): List<String> {
        val cadastro = setOf(Entidade.UNIDADE, Entidade.PROFISSIONAL, Entidade.PRODUTO, Entidade.EQUIPAMENTO, Entidade.LOCAL, Entidade.INSUMO, Entidade.FICHA_TECNICA, Entidade.ROTEIRO)
        val confirmados = enviados.filter { it.id.valor in aceitos }
        return fila.filter { atual -> confirmados.any { aceita ->
            atual.id == aceita.id || aceita.entidade in cadastro && aceita.tipo == TipoDeAlteracao.ATUALIZACAO &&
                atual.tipo == TipoDeAlteracao.ATUALIZACAO && atual.entidade == aceita.entidade && atual.registroId == aceita.registroId &&
                !atual.criadaEm.isAfter(aceita.criadaEm) && atual.autoria.profissionalId == aceita.autoria.profissionalId
        } }.map { it.id.valor }
    }
}
