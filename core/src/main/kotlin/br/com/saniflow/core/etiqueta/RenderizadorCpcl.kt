package br.com.saniflow.core.etiqueta

/**
 * CPCL — impressoras portáteis Zebra e compatíveis.
 *
 * Posiciona por ponto como o ZPL, mas o cabeçalho já declara a altura da
 * etiqueta e a quantidade de cópias, e o comando `FORM` fecha o desenho antes do
 * `PRINT`. Não fala UTF-8: o texto vai transliterado.
 */
object RenderizadorCpcl : Renderizador {

    override val dialeto = Dialeto.CPCL

    override fun renderizar(
        layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        copias: Int
    ): ByteArray {
        require(copias in 1..999) { "Quantidade de cópias fora da faixa" }
        val d = { mm: Double -> impressora.pontos(mm) }
        val pontosPorPolegada = impressora.pontosPorMilimetro * 25
        val margem = d(layout.margemEmMm)
        val larguraUtil = d(layout.larguraEmMm - 2 * layout.margemEmMm)
        val temQr = layout.blocos.any { it is BlocoDeEtiqueta.Qr }
        val larguraDoTexto = if (temQr) larguraUtil - d(Corpo.QR_LADO + 2.0) else larguraUtil

        val saida = StringBuilder()
        saida.append("! 0 ").append(pontosPorPolegada).append(' ').append(pontosPorPolegada)
            .append(' ').append(d(layout.alturaEmMm)).append(' ').append(copias).append('\r').append('\n')
        saida.append("PAGE-WIDTH ").append(d(layout.larguraEmMm)).append('\r').append('\n')

        var y = margem
        for (bloco in layout.blocos) {
            when (bloco) {
                is BlocoDeEtiqueta.Cabecalho -> {
                    texto(saida, fonte = 0, tamanho = 0, x = margem, y = y, conteudo = bloco.marca)
                    val larguraAproximada = bloco.unidade.length * 6
                    texto(
                        saida, fonte = 0, tamanho = 0,
                        x = (margem + larguraDoTexto - larguraAproximada).coerceAtLeast(margem),
                        y = y, conteudo = bloco.unidade
                    )
                    y += d(Corpo.CABECALHO) + d(Corpo.ESPACO)
                }

                is BlocoDeEtiqueta.Titulo -> {
                    for (parte in RenderizadorEscPos.quebra(bloco.texto, 22)) {
                        texto(saida, fonte = 4, tamanho = 0, x = margem, y = y, conteudo = parte)
                        y += d(Corpo.TITULO)
                    }
                    y += d(Corpo.ESPACO)
                }

                is BlocoDeEtiqueta.Campo -> {
                    texto(saida, fonte = 0, tamanho = 0, x = margem, y = y, conteudo = bloco.rotulo)
                    y += d(Corpo.CAMPO_ROTULO)
                    texto(saida, fonte = 5, tamanho = 0, x = margem, y = y, conteudo = bloco.valor)
                    y += d(Corpo.CAMPO_VALOR) + d(Corpo.ESPACO)
                }

                is BlocoDeEtiqueta.Destaque -> {
                    texto(saida, fonte = 0, tamanho = 0, x = margem, y = y, conteudo = bloco.rotulo)
                    y += d(Corpo.CAMPO_ROTULO)
                    texto(saida, fonte = 4, tamanho = 0, x = margem, y = y, conteudo = bloco.valor)
                    y += d(Corpo.DESTAQUE_VALOR) + d(Corpo.ESPACO)
                }

                BlocoDeEtiqueta.Separador -> {
                    saida.append("LINE ").append(margem).append(' ').append(y).append(' ')
                        .append(margem + larguraDoTexto).append(' ').append(y).append(" 1")
                        .append('\r').append('\n')
                    y += d(Corpo.ESPACO) * 2
                }

                is BlocoDeEtiqueta.Qr -> {
                    val x = d(layout.larguraEmMm - layout.margemEmMm - Corpo.QR_LADO)
                    val yQr = d(layout.alturaEmMm - layout.margemEmMm - Corpo.QR_LADO)
                    val magnificacao = RenderizadorZpl.magnificacaoDoQr(
                        impressora, Corpo.QR_LADO, bloco.conteudo
                    )
                    saida.append("B QR ").append(x).append(' ').append(yQr)
                        .append(" M 2 U ").append(magnificacao).append('\r').append('\n')
                    saida.append("MA,").append(TextoDeImpressora.transliterar(bloco.conteudo))
                        .append('\r').append('\n')
                    saida.append("ENDQR").append('\r').append('\n')
                }

                is BlocoDeEtiqueta.Rodape -> {
                    val yRodape = d(layout.alturaEmMm - layout.margemEmMm) - d(Corpo.RODAPE)
                    texto(saida, fonte = 0, tamanho = 0, x = margem, y = yRodape, conteudo = bloco.texto)
                }
            }
        }

        saida.append("FORM").append('\r').append('\n')
        saida.append("PRINT").append('\r').append('\n')
        return saida.toString().toByteArray(Charsets.US_ASCII)
    }

    private fun texto(saida: StringBuilder, fonte: Int, tamanho: Int, x: Int, y: Int, conteudo: String) {
        saida.append("T ").append(fonte).append(' ').append(tamanho).append(' ')
            .append(x).append(' ').append(y).append(' ')
            .append(TextoDeImpressora.transliterar(conteudo))
            .append('\r').append('\n')
    }
}
