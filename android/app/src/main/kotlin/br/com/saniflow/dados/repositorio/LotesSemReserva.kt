package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.dados.local.JsonDoAplicativo
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.UUID

const val MOTIVO_LOTE_SEM_RESERVA = "LOTE_SEM_RESERVA: Código legado sem reserva aprovada. Revise o lote e a etiqueta já impressa; o código foi preservado e não será substituído automaticamente."

fun bloqueiosDeLotesSemReserva(fila: List<AlteracaoPendente>): Set<String> {
    fun campo(item: AlteracaoPendente, nome: String) = runCatching {
        JsonDoAplicativo.parseToJsonElement(item.corpo).jsonObject[nome]?.jsonPrimitive?.content
    }.getOrNull()
    val lotes = fila.filter { it.entidade == Entidade.LOTE && it.tipo == TipoDeAlteracao.CRIACAO &&
        runCatching { UUID.fromString(campo(it, "reservaId")) }.getOrNull() == null }.map { it.registroId.valor }.toSet()
    return fila.filter { it.entidade == Entidade.LOTE && it.registroId.valor in lotes ||
        it.entidade == Entidade.MOVIMENTO_DE_LOTE && campo(it, "loteId") in lotes }.map { it.id.valor }.toSet()
}
