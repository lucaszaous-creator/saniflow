package br.com.saniflow.pdf

import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.etiqueta.DadosDaEtiqueta
import br.com.saniflow.core.etiqueta.EtiquetaEmPdf
import br.com.saniflow.core.etiqueta.PrazoDaEtiqueta
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.dados.local.paraDominio
import kotlinx.coroutines.flow.first

/**
 * O que a etiqueta em PDF de um lote imprime; alérgicos só quando a ficha do
 * produto os traz. Usado pelo rastreio (um lote), pelo Etiquetar e pela
 * reimpressão em lote de Validades (vários lotes num PDF só).
 */
suspend fun dadosDaEtiqueta(aplicacao: SaniflowApp, lote: Lote): DadosDaEtiqueta {
    val cadastro = aplicacao.banco.cadastroDao()
    val produto = cadastro.produto(lote.produtoId.valor)
    val fichas = cadastro.fichasDaUnidade(lote.unidadeId.valor).first().filter { !it.arquivado }.map { it.paraDominio() }
        .filter { it.produtoId == lote.produtoId || it.id.valor == produto?.fichaTecnicaId }
        .map { EtiquetaEmPdf.FichaDaEtiqueta(it.id.valor, it.substituiVersao?.valor, it.ingredientes.map { i -> i.insumoId.valor }) }
    val insumos = cadastro.insumosAgora(lote.unidadeId.valor).map { it.paraDominio() }
        .associate { it.id.valor to EtiquetaEmPdf.InsumoDaEtiqueta(it.alergenicos.map { a -> a.name }, it.podeConter.map { a -> a.name }) }
    val (contem, podeConter) = EtiquetaEmPdf.alergicosDoProduto(fichas, insumos)
    return DadosDaEtiqueta(
        nomeDaUnidade = cadastro.unidade(lote.unidadeId.valor)?.nome ?: aplicacao.estadoDaSessao().nomeDaUnidadeAtual,
        nomeDoProduto = lote.nomeDoProduto,
        codigoDoLote = lote.codigo,
        manipuladoEmIso = lote.validade.manipuladoEm.toString(),
        venceEmIso = lote.validade.venceEm.toString(),
        conservacao = lote.validade.conservacao.name,
        responsavelNome = lote.autoria.nome,
        responsavelRegistro = lote.autoria.registroProfissional,
        alergenicos = contem,
        podeConter = podeConter,
        normas = aplicacao.repositorioDeLotes.normasDaUnidade(lote.unidadeId),
        // Congelado: o prazo da regra de descongelamento do produto sai como "após descongelar".
        aposDescongelar = produto?.paraDominio()?.regraPara(Conservacao.DESCONGELAMENTO)
            ?.let { PrazoDaEtiqueta(it.quantidade, it.unidade.name) }
    )
}
