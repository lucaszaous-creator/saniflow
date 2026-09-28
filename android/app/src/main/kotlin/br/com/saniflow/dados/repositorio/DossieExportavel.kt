package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.relatorio.DossieDeInspecao

/** Conteúdo factual usado para compor o PDF do dossiê no aparelho. */
data class DossieExportavel(
    val resumo: DossieDeInspecao,
    val secoes: List<SecaoDoDossieExportavel>,
    val alertas: List<AlertaDoDossieExportavel>,
    val evidencias: List<EvidenciaDoDossie>
)

data class SecaoDoDossieExportavel(
    val nome: String,
    val quantidade: Int,
    val itens: List<ItemDoDossieExportavel>
)

data class ItemDoDossieExportavel(
    val titulo: String,
    val detalhes: List<String>
)

data class AlertaDoDossieExportavel(
    val nivel: NivelDeAlertaDoDossie,
    val titulo: String,
    val detalhe: String
)

enum class NivelDeAlertaDoDossie { CRITICO, ATENCAO, INFORMATIVO }

/** Referência a uma foto realmente gravada no aparelho; caminho ausente não gera imagem. */
data class EvidenciaDoDossie(
    val titulo: String,
    val caminhoLocal: String?,
    val tipo: String? = null
)
