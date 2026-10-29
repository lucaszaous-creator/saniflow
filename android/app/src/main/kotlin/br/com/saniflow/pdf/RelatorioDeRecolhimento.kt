package br.com.saniflow.pdf

import br.com.saniflow.core.recall.LoteAtingido

/**
 * O que o relatório de recolhimento (item 15) precisa: o quê, quais lotes,
 * onde, quem decidiu e quando. Gerado por [RelatorioEmPdf.gerar], com a faixa
 * da consultoria no topo, como os outros relatórios do app.
 */
data class RelatorioDeRecolhimento(
    val referencia: String,
    val insumo: String,
    val fornecedor: String?,
    val loteDoFornecedor: String?,
    val periodo: String,
    val decididoPor: String,
    val registroProfissional: String?,
    val decididoEm: String,
    val motivo: String,
    val recolhidos: List<LoteAtingido>,
    /** Código, unidade e o que deu errado. */
    val falhas: List<Triple<String, String, String>>,
    val naoMarcados: List<LoteAtingido>,
    val foraDeUso: List<LoteAtingido>
)
