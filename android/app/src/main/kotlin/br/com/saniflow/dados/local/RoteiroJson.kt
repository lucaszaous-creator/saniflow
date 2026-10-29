package br.com.saniflow.dados.local

import br.com.saniflow.core.modelo.CondicaoDoItem
import br.com.saniflow.core.modelo.FaixaNumerica
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.OpcaoDeEscolha
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.SituacaoDoRoteiro
import br.com.saniflow.core.modelo.TipoDeItem
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * Modelo de visita no formato do contrato (`docs/contrato-modelos-de-visita.md`).
 *
 * Um formato só para três lugares: a coluna `itensJson` do Room, o snapshot e o
 * corpo enviado pela fila. Assim o que sobe é exatamente o que foi gravado, e um
 * item lido do servidor volta igual quando o modelo é duplicado no aparelho.
 *
 * A leitura é estrita no que a nota depende (id, bloco, título, faixa, opções) e
 * tolerante no resto: `tipo` ausente é conformidade, para ler dado antigo.
 */
object RoteiroJson {

    fun itemParaJson(item: ItemDeRoteiro): JsonObject = buildJsonObject {
        put("id", item.id.valor)
        put("ordem", item.ordem)
        put("bloco", item.bloco)
        put("titulo", item.titulo)
        put("texto", item.texto)
        put("tipo", item.tipo.codigo)
        put("exigeFotoQuandoNaoConforme", item.exigeFotoQuandoNaoConforme)
        put("gravidadePadrao", item.gravidadePadrao.name)
        put("normaReferencia", item.normaReferencia?.let { JsonPrimitive(it) } ?: JsonNull)
        put("permiteNaoSeAplica", item.permiteNaoSeAplica)
        // Os campos de tipo só existem no tipo que os usa, como pede o contrato.
        if (item.tipo == TipoDeItem.SIM_NAO) put("naoConformeQuando", if (item.naoConformeQuandoSim) "sim" else "nao")
        if (item.tipo == TipoDeItem.NUMERO) item.faixa?.let { faixa ->
            put("faixa", buildJsonObject {
                put("minimo", faixa.minimo?.let { JsonPrimitive(it) } ?: JsonNull)
                put("maximo", faixa.maximo?.let { JsonPrimitive(it) } ?: JsonNull)
                put("unidade", faixa.unidade?.let { JsonPrimitive(it) } ?: JsonNull)
            })
        }
        if (item.tipo == TipoDeItem.MULTIPLA_ESCOLHA) put("opcoes", buildJsonArray {
            item.opcoes.forEach { opcao ->
                add(buildJsonObject { put("rotulo", opcao.rotulo); put("conforme", opcao.conforme) })
            }
        })
        // Peso, item crítico e regras só vão quando usados: o modelo antigo sobe igual.
        if (item.peso != 1) put("peso", item.peso)
        if (item.critico) put("critico", true)
        // Orientação para quem responde (G15): só vai quando existe.
        item.referencia?.takeIf { it.isNotBlank() }?.let { put("referencia", it) }
        if (item.condicoes.isNotEmpty()) put("condicoes", buildJsonArray {
            item.condicoes.forEach { condicao ->
                add(buildJsonObject {
                    put("quando", buildJsonObject { put("resposta", condicao.quando.name) })
                    put("entao", buildJsonObject {
                        if (condicao.exigirFoto) put("exigirFoto", true)
                        if (condicao.exigirComentario) put("exigirComentario", true)
                        if (condicao.exigirAcao) put("exigirAcao", true)
                        if (condicao.mostrarItens.isNotEmpty()) put("mostrarItens", buildJsonArray {
                            condicao.mostrarItens.forEach { add(JsonPrimitive(it.valor)) }
                        })
                    })
                })
            }
        })
    }

    /** Regras do item. Regra que o app não entende invalida o item, como a faixa quebrada. */
    private fun condicoesDeJson(json: JsonObject): List<CondicaoDoItem> =
        (json["condicoes"] as? JsonArray).orEmpty().map { bruta ->
            val regra = bruta.jsonObject
            val quando = requireNotNull(texto(regra["quando"] as? JsonObject ?: JsonObject(emptyMap()), "resposta")) { "Regra sem resposta." }
            val entao = regra["entao"] as? JsonObject ?: JsonObject(emptyMap())
            CondicaoDoItem(
                quando = requireNotNull(RespostaDeItem.entries.firstOrNull { it.name == quando }) { "Regra com resposta desconhecida." },
                exigirFoto = booleano(entao, "exigirFoto") ?: false,
                exigirComentario = booleano(entao, "exigirComentario") ?: false,
                exigirAcao = booleano(entao, "exigirAcao") ?: false,
                mostrarItens = (entao["mostrarItens"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.let(::Id) }
            )
        }

    fun itemDeJson(json: JsonObject): ItemDeRoteiro {
        val tipo = TipoDeItem.deCodigo(texto(json, "tipo"))
        val faixa = (json["faixa"] as? JsonObject)?.let { bruta ->
            FaixaNumerica(numero(bruta, "minimo"), numero(bruta, "maximo"), texto(bruta, "unidade"))
        }
        if (tipo == TipoDeItem.NUMERO) {
            requireNotNull(faixa) { "Item numérico sem faixa." }
            require(faixa.minimo != null || faixa.maximo != null) { "Faixa sem limites." }
            require(faixa.minimo == null || faixa.maximo == null || faixa.minimo!! <= faixa.maximo!!) { "Faixa invertida." }
        }
        val opcoes = (json["opcoes"] as? JsonArray).orEmpty().map { bruta ->
            val opcao = bruta.jsonObject
            OpcaoDeEscolha(
                rotulo = requireNotNull(texto(opcao, "rotulo")) { "Opção sem rótulo." },
                conforme = (opcao["conforme"] as? JsonPrimitive)?.booleanOrNull ?: true
            )
        }
        if (tipo == TipoDeItem.MULTIPLA_ESCOLHA) require(opcoes.size >= 2) { "Múltipla escolha com menos de duas opções." }
        return ItemDeRoteiro(
            id = Id(requireNotNull(texto(json, "id")) { "Item sem id." }),
            ordem = requireNotNull((json["ordem"] as? JsonPrimitive)?.intOrNull) { "Item sem ordem." },
            bloco = requireNotNull(texto(json, "bloco")) { "Item sem bloco." },
            titulo = requireNotNull(texto(json, "titulo")) { "Item sem título." },
            texto = texto(json, "texto") ?: texto(json, "titulo")!!,
            exigeFotoQuandoNaoConforme = booleano(json, "exigeFotoQuandoNaoConforme") ?: true,
            gravidadePadrao = texto(json, "gravidadePadrao")
                ?.let { valor -> Gravidade.entries.firstOrNull { it.name.equals(valor, ignoreCase = true) } }
                ?: Gravidade.MEDIA,
            normaReferencia = texto(json, "normaReferencia"),
            permiteNaoSeAplica = booleano(json, "permiteNaoSeAplica") ?: true,
            tipo = tipo,
            naoConformeQuandoSim = tipo == TipoDeItem.SIM_NAO && texto(json, "naoConformeQuando") == "sim",
            faixa = if (tipo == TipoDeItem.NUMERO) faixa else null,
            opcoes = if (tipo == TipoDeItem.MULTIPLA_ESCOLHA) opcoes else emptyList(),
            peso = ((json["peso"] as? JsonPrimitive)?.takeUnless { it is JsonNull }?.doubleOrNull?.toInt() ?: 1).coerceIn(1, 5),
            critico = booleano(json, "critico") ?: false,
            condicoes = condicoesDeJson(json),
            referencia = texto(json, "referencia")?.takeIf { it.isNotBlank() }?.take(ItemDeRoteiro.LIMITE_DA_REFERENCIA)
        )
    }

    fun itensParaJson(itens: List<ItemDeRoteiro>): JsonArray =
        JsonArray(itens.sortedBy { it.ordem }.map(::itemParaJson))

    fun itensParaTexto(itens: List<ItemDeRoteiro>): String = itensParaJson(itens).toString()

    /** Lê a lista de itens. Qualquer item inválido invalida a lista: nota sobre item quebrado não vale. */
    fun itensDeTexto(texto: String): List<ItemDeRoteiro> =
        JsonDoAplicativo.parseToJsonElement(texto).jsonArray.map { itemDeJson(it.jsonObject) }

    /** Corpo do modelo, igual no snapshot e no envio pela fila. */
    fun corpo(roteiro: Roteiro): JsonObject = buildJsonObject {
        put("id", roteiro.id.valor)
        put("nome", roteiro.nome)
        put("segmento", roteiro.segmento?.name?.let { JsonPrimitive(it) } ?: JsonNull)
        put("versao", roteiro.versao)
        put("substituiVersao", roteiro.substituiVersao?.valor?.let { JsonPrimitive(it) } ?: JsonNull)
        put("origemId", roteiro.origemId?.valor?.let { JsonPrimitive(it) } ?: JsonNull)
        put("situacao", roteiro.situacao.codigo)
        put("doSistema", roteiro.doSistema)
        put("itens", itensParaJson(roteiro.itens))
    }

    fun deCorpo(id: String, corpo: JsonObject): Roteiro {
        val itens = (corpo["itens"] as? JsonArray ?: error("Modelo sem itens.")).map { itemDeJson(it.jsonObject) }
        require(itens.isNotEmpty()) { "Modelo sem itens." }
        require(itens.map { it.id }.toSet().size == itens.size) { "Modelo com itens repetidos." }
        val versao = (corpo["versao"] as? JsonPrimitive)?.intOrNull ?: 1
        require(versao >= 1) { "Versão do modelo inválida." }
        return Roteiro(
            id = Id(texto(corpo, "id") ?: id),
            nome = requireNotNull(texto(corpo, "nome")?.takeIf(String::isNotBlank)) { "Modelo sem nome." },
            segmento = texto(corpo, "segmento")?.let(::segmento),
            versao = versao,
            itens = itens,
            substituiVersao = texto(corpo, "substituiVersao")?.let(::Id),
            origemId = texto(corpo, "origemId")?.let(::Id),
            situacao = SituacaoDoRoteiro.deCodigo(texto(corpo, "situacao")),
            doSistema = booleano(corpo, "doSistema") ?: false
        )
    }

    /** `restaurante`, `alimentacaoEscolar` ou `ALIMENTACAO_ESCOLAR`: o enum aparece de várias formas nos clientes. */
    fun segmento(valor: String): Segmento? {
        val normalizado = valor
            .replace(Regex("([a-z])([A-Z])")) { "${it.groupValues[1]}_${it.groupValues[2]}" }
            .replace('-', '_')
            .uppercase()
        return Segmento.entries.firstOrNull { it.name == normalizado }
    }

    private fun texto(json: JsonObject, chave: String): String? =
        (json[chave] as? JsonPrimitive)?.takeUnless { it is JsonNull }?.contentOrNull

    private fun numero(json: JsonObject, chave: String): Double? =
        (json[chave] as? JsonPrimitive)?.takeUnless { it is JsonNull }?.doubleOrNull?.takeIf { it.isFinite() }

    private fun booleano(json: JsonObject, chave: String): Boolean? =
        (json[chave] as? JsonPrimitive)?.takeUnless { it is JsonNull }?.booleanOrNull
}
