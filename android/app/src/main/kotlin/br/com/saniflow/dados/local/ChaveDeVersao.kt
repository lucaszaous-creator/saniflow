package br.com.saniflow.dados.local

import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** A resposta usa itemId no wire, mas sua versão pertence ao par visita/item. */
object ChaveDeVersao {
    fun registro(entidade: String, registroId: String, corpo: String): String {
        if (!entidade.equals("RESPOSTA_DE_VISITA", ignoreCase = true)) return registroId
        return runCatching {
            val objeto = JsonDoAplicativo.parseToJsonElement(corpo).jsonObject
            val visita = requireNotNull(objeto["visitaId"]?.jsonPrimitive?.contentOrNull)
            val item = requireNotNull(objeto["itemId"]?.jsonPrimitive?.contentOrNull)
            "$visita:$item"
        }.getOrDefault(registroId)
    }
}
