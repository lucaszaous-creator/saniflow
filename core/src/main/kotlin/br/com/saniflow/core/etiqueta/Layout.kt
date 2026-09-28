package br.com.saniflow.core.etiqueta

/**
 * Layout semântico da etiqueta.
 *
 * Deliberadamente não é uma lista de coordenadas. ZPL, CPCL e EPL posicionam por
 * ponto; ESC/POS imprime linha a linha e não tem coordenada nenhuma. Descrever a
 * etiqueta pelo significado de cada bloco — cabeçalho, campo, destaque, QR — é o
 * que permite que o mesmo layout saia correto nos quatro dialetos, em vez de
 * quatro layouts que precisam ser mantidos em paralelo.
 */
data class LayoutDeEtiqueta(
    val larguraEmMm: Double,
    val alturaEmMm: Double,
    val margemEmMm: Double = 2.0,
    val blocos: List<BlocoDeEtiqueta>
)

sealed interface BlocoDeEtiqueta {
    /** Marca e unidade, no topo, em corpo pequeno. */
    data class Cabecalho(val marca: String, val unidade: String) : BlocoDeEtiqueta

    /** Nome do produto, o maior texto da etiqueta. */
    data class Titulo(val texto: String) : BlocoDeEtiqueta

    /** Par rótulo/valor, o formato da maioria das linhas. */
    data class Campo(val rotulo: String, val valor: String) : BlocoDeEtiqueta

    /** Campo em corpo maior — a validade é o que se lê a três metros da câmara. */
    data class Destaque(val rotulo: String, val valor: String) : BlocoDeEtiqueta

    data object Separador : BlocoDeEtiqueta

    data class Qr(val conteudo: String, val legenda: String? = null) : BlocoDeEtiqueta

    /** Rodapé em corpo miúdo: normas de referência. */
    data class Rodape(val texto: String) : BlocoDeEtiqueta
}

/**
 * Layout padrão do manipulado, o mesmo desenhado no site.
 *
 * A ordem dos campos não é estética: produto, manipulação e validade primeiro
 * porque são o que a fiscalização procura, e o QR por último porque é o único
 * elemento que sobrevive a uma etiqueta parcialmente descolada.
 */
object LayoutPadrao {

    fun manipulado(
        etiqueta: EtiquetaDeManipulado,
        larguraEmMm: Double = 60.0,
        alturaEmMm: Double = 40.0
    ): LayoutDeEtiqueta = LayoutDeEtiqueta(
        larguraEmMm = larguraEmMm,
        alturaEmMm = alturaEmMm,
        blocos = buildList {
            add(BlocoDeEtiqueta.Cabecalho("SANIFLOW", "UN. " + etiqueta.nomeDaUnidade.uppercase()))
            add(BlocoDeEtiqueta.Titulo(etiqueta.nomeDoProduto.uppercase()))
            add(BlocoDeEtiqueta.Separador)
            add(BlocoDeEtiqueta.Campo("MANIPULAÇÃO", etiqueta.linhaDeManipulacao()))
            add(BlocoDeEtiqueta.Destaque("VALIDADE", etiqueta.linhaDeValidade()))
            add(BlocoDeEtiqueta.Campo("CONSERVAÇÃO", etiqueta.conservacao.descricaoEtiqueta))
            etiqueta.quantidade?.let { add(BlocoDeEtiqueta.Campo("QTD. DO LOTE", it)) }
            add(BlocoDeEtiqueta.Campo("LOTE", etiqueta.codigoDoLote))
            add(BlocoDeEtiqueta.Campo("RESPONSÁVEL", etiqueta.responsavel))
            add(BlocoDeEtiqueta.Qr(etiqueta.urlDoQr, etiqueta.codigoDoLote))
            add(BlocoDeEtiqueta.Rodape(etiqueta.normas))
        }
    )

    /** Etiqueta menor, para pote de porcionamento: só o essencial e o QR. */
    fun compacto(
        etiqueta: EtiquetaDeManipulado,
        larguraEmMm: Double = 40.0,
        alturaEmMm: Double = 25.0
    ): LayoutDeEtiqueta = LayoutDeEtiqueta(
        larguraEmMm = larguraEmMm,
        alturaEmMm = alturaEmMm,
        blocos = listOf(
            BlocoDeEtiqueta.Titulo(etiqueta.nomeDoProduto.uppercase()),
            BlocoDeEtiqueta.Destaque("VAL", etiqueta.linhaDeValidade()),
            BlocoDeEtiqueta.Campo("LOTE", etiqueta.codigoDoLote),
            BlocoDeEtiqueta.Qr(etiqueta.urlDoQr)
        )
    )
}

/** Alturas de corpo usadas pelos dialetos que posicionam por ponto, em milímetros. */
internal object Corpo {
    const val CABECALHO = 2.4
    const val TITULO = 4.2
    const val CAMPO_ROTULO = 2.0
    const val CAMPO_VALOR = 3.0
    const val DESTAQUE_VALOR = 4.6
    const val RODAPE = 2.0
    const val ESPACO = 1.0
    const val QR_LADO = 12.0
}

/** Traduz um layout para os bytes de um dialeto. */
interface Renderizador {
    val dialeto: Dialeto
    fun renderizar(layout: LayoutDeEtiqueta, impressora: ModeloDeImpressora, copias: Int = 1): ByteArray

    companion object {
        fun para(dialeto: Dialeto): Renderizador = when (dialeto) {
            Dialeto.ZPL -> RenderizadorZpl
            Dialeto.ESC_POS -> RenderizadorEscPos
            Dialeto.CPCL -> RenderizadorCpcl
            Dialeto.EPL -> RenderizadorEpl
        }

        fun para(impressora: ModeloDeImpressora): Renderizador = para(impressora.dialeto)
    }
}
