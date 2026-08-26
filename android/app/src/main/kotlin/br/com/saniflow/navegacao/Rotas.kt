package br.com.saniflow.navegacao

import br.com.saniflow.core.modelo.Id

/**
 * Rotas do aplicativo.
 *
 * Doze telas, as mesmas desenhadas no site. Ficam declaradas como objeto e não
 * como texto solto porque a notificação, o QR da etiqueta e o link do relatório
 * abrem telas específicas — três origens externas que precisam concordar com a
 * navegação interna.
 */
object Rotas {

    const val INICIO = "inicio"
    const val NOVA_ETIQUETA = "nova-etiqueta"
    const val VALIDADES = "validades"
    const val TEMPERATURAS = "temperaturas"
    const val VISITAS = "visitas"
    const val AGENDA = "agenda"
    const val FICHAS = "fichas"
    const val IMPRESSORAS = "impressoras"

    const val ARG_TRABALHO = "trabalhoId"
    const val ARG_LOTE = "loteId"
    const val ARG_VISITA = "visitaId"
    const val ARG_ITEM = "itemId"
    const val ARG_FICHA = "fichaId"
    const val ARG_RESFRIAMENTO = "resfriamentoId"

    const val FILA_DE_IMPRESSAO = "impressao/{$ARG_TRABALHO}"
    const val RASTREIO = "rastreio/{$ARG_LOTE}"
    const val CHECKLIST = "checklist/{$ARG_VISITA}"
    const val ITEM_DO_ROTEIRO = "item/{$ARG_VISITA}/{$ARG_ITEM}"
    const val APONTAMENTO = "apontamento/{$ARG_VISITA}/{$ARG_ITEM}"
    const val ENCERRAMENTO = "encerramento/{$ARG_VISITA}"
    const val FICHA = "ficha/{$ARG_FICHA}"
    const val ROTULO = "rotulo/{$ARG_FICHA}"
    const val RESFRIAMENTO = "resfriamento/{$ARG_RESFRIAMENTO}"

    fun filaDeImpressao(trabalhoId: Id) = "impressao/${trabalhoId.valor}"
    fun rastreio(loteId: Id) = "rastreio/${loteId.valor}"
    fun checklist(visitaId: Id) = "checklist/${visitaId.valor}"
    fun itemDoRoteiro(visitaId: Id, itemId: Id) = "item/${visitaId.valor}/${itemId.valor}"
    fun apontamento(visitaId: Id, itemId: Id?) = "apontamento/${visitaId.valor}/${itemId?.valor ?: "geral"}"
    fun encerramento(visitaId: Id) = "encerramento/${visitaId.valor}"
    fun ficha(fichaId: Id) = "ficha/${fichaId.valor}"
    fun rotulo(fichaId: Id) = "rotulo/${fichaId.valor}"
    fun resfriamento(id: Id) = "resfriamento/${id.valor}"

    /** Item "geral" quer dizer apontamento fora de item do roteiro. */
    fun itemDeApontamento(argumento: String?): Id? =
        argumento?.takeIf { it.isNotBlank() && it != "geral" }?.let(::Id)

    /** As cinco abas da barra inferior. */
    val abas = listOf(
        Aba(INICIO, "Início"),
        Aba(NOVA_ETIQUETA, "Etiquetar"),
        Aba(VALIDADES, "Validades"),
        Aba(TEMPERATURAS, "Temperaturas"),
        Aba(VISITAS, "Visitas")
    )

    data class Aba(val rota: String, val titulo: String)
}
