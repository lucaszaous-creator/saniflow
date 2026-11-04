package br.com.saniflow.core.etiqueta

import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.formatoBr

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
            add(BlocoDeEtiqueta.Cabecalho(TextosDaEtiqueta.CABECALHO, "UN. " + etiqueta.nomeDaUnidade.uppercase()))
            add(BlocoDeEtiqueta.Titulo(etiqueta.nomeDoProduto.uppercase()))
            add(BlocoDeEtiqueta.Separador)
            add(BlocoDeEtiqueta.Campo(rotuloDoInicio(etiqueta.conservacao), etiqueta.linhaDeManipulacao()))
            add(BlocoDeEtiqueta.Destaque(rotuloDaValidade(etiqueta.conservacao), etiqueta.linhaDeValidade()))
            add(BlocoDeEtiqueta.Campo("CONSERVAÇÃO", etiqueta.conservacao.descricaoEtiqueta))
            addAll(avisos(etiqueta))
            etiqueta.quantidade?.let { add(BlocoDeEtiqueta.Campo("QTD. DO LOTE", it)) }
            add(BlocoDeEtiqueta.Campo("LOTE", etiqueta.codigoDoLote))
            add(BlocoDeEtiqueta.Campo("RESPONSÁVEL", etiqueta.responsavel))
            add(BlocoDeEtiqueta.Qr(etiqueta.urlDoQr, etiqueta.codigoDoLote))
            add(BlocoDeEtiqueta.Rodape(etiqueta.normas))
        }
    )

    /** Congelado e descongelamento têm a primeira data com nome próprio. */
    fun rotuloDoInicio(c: Conservacao): String = when (c) {
        Conservacao.CONGELADO -> TextosDaEtiqueta.ROTULO_CONGELADO_EM
        Conservacao.DESCONGELAMENTO -> TextosDaEtiqueta.ROTULO_INICIO_DESCONGELAMENTO
        else -> TextosDaEtiqueta.ROTULO_MANIPULACAO
    }

    fun rotuloDaValidade(c: Conservacao): String =
        if (c == Conservacao.DESCONGELAMENTO) TextosDaEtiqueta.ROTULO_CONSUMIR_ATE else TextosDaEtiqueta.ROTULO_VALIDADE

    /**
     * Congelado: `APÓS DESCONG. 72 H EM 0 A 5 °C` (com a regra do produto) e
     * `ATENÇÃO NÃO RECONGELAR`. Descongelamento: `CONGELADO EM` e o mesmo
     * aviso. As outras conservações não têm aviso.
     */
    fun avisos(etiqueta: EtiquetaDeManipulado): List<BlocoDeEtiqueta> = when (etiqueta.conservacao) {
        Conservacao.CONGELADO -> listOfNotNull(
            etiqueta.aposDescongelar?.takeIf { it.quantidade > 0 }
                ?.let { BlocoDeEtiqueta.Campo(TextosDaEtiqueta.ROTULO_APOS_DESCONGELAR, "${EtiquetaEmPdf.prazo(it)} EM 0 A 5 °C") },
            BlocoDeEtiqueta.Campo(TextosDaEtiqueta.ROTULO_ATENCAO, TextosDaEtiqueta.AVISO_NAO_RECONGELAR)
        )
        Conservacao.DESCONGELAMENTO -> listOfNotNull(
            etiqueta.congeladoEm?.let { BlocoDeEtiqueta.Campo(TextosDaEtiqueta.ROTULO_CONGELADO_EM, it.toLocalDate().formatoBr()) },
            BlocoDeEtiqueta.Campo(TextosDaEtiqueta.ROTULO_ATENCAO, TextosDaEtiqueta.AVISO_NAO_RECONGELAR)
        )
        else -> emptyList()
    }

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

    /** Respiro entre linhas na etiqueta compacta (rótulo e valor na mesma linha). */
    const val ESPACO_DE_LINHA = 0.5
    const val SEPARADOR = 1.2

    /** Abaixo disso a letra fica pequena demais para a térmica de 203 dpi. */
    const val MENOR_ESCALA = 0.55

    /** Linhas do título: uma se couber na largura do texto, duas se não couber. */
    fun linhasDoTitulo(texto: String, larguraDoTextoEmMm: Double): Int =
        if (texto.length * TITULO * 0.55 <= larguraDoTextoEmMm) 1 else 2

    /** Altura, em mm na escala 1, dos blocos que fluem de cima (o QR e o rodapé ficam presos embaixo). */
    fun alturaQueFlui(blocos: List<BlocoDeEtiqueta>, larguraDoTextoEmMm: Double): Double = blocos.sumOf { bloco ->
        when (bloco) {
            is BlocoDeEtiqueta.Cabecalho -> CABECALHO + ESPACO_DE_LINHA
            is BlocoDeEtiqueta.Titulo -> TITULO * linhasDoTitulo(bloco.texto, larguraDoTextoEmMm) + ESPACO_DE_LINHA
            is BlocoDeEtiqueta.Campo -> CAMPO_VALOR + ESPACO_DE_LINHA
            is BlocoDeEtiqueta.Destaque -> DESTAQUE_VALOR + ESPACO_DE_LINHA
            BlocoDeEtiqueta.Separador -> SEPARADOR
            is BlocoDeEtiqueta.Qr, is BlocoDeEtiqueta.Rodape -> 0.0
        }
    }

    /** Quanto a letra precisa diminuir para tudo caber: 1 quando já cabe. */
    fun escala(disponivelEmMm: Double, necessarioEmMm: Double): Double =
        if (necessarioEmMm <= 0.0) 1.0 else (disponivelEmMm / necessarioEmMm).coerceIn(MENOR_ESCALA, 1.0)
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
