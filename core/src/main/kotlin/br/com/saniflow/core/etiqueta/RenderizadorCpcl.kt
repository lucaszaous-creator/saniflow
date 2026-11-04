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

        // Fontes fixas: primeiro o tamanho normal; se passar da altura, a versão
        // compacta (título e validade na fonte 7). O que passava da altura não
        // saía: a impressora corta o resto da etiqueta.
        val temRodape = layout.blocos.any { it is BlocoDeEtiqueta.Rodape }
        val limite = d(layout.alturaEmMm - layout.margemEmMm) - (if (temRodape) d(Corpo.RODAPE) + 4 else 0)
        // Três degraus: normal, compacto (fonte 7) e mínimo (valores na fonte 0, linhas juntas).
        val escolhido = (0..2).map { corpo(layout, impressora, margem, larguraDoTexto, nivel = it) }
            .firstOrNull { it.second <= limite } ?: corpo(layout, impressora, margem, larguraDoTexto, nivel = 2)
        saida.append(escolhido.first)

        saida.append("FORM").append('\r').append('\n')
        saida.append("PRINT").append('\r').append('\n')
        return saida.toString().toByteArray(Charsets.US_ASCII)
    }

    /**
     * Altura de cada fonte residente, em pontos a 203 dpi, com folga: o manual
     * varia por modelo, e sobrar espaço é melhor que cortar a última linha.
     */
    internal val ALTURA_DA_FONTE = mapOf(0 to 12, 4 to 47, 5 to 24, 7 to 24)
    private val LARGURA_DA_FONTE_0 = 8

    /** Monta os blocos e devolve o texto e onde terminou o que flui de cima, em pontos. */
    private fun corpo(
        layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        margem: Int,
        larguraDoTexto: Int,
        nivel: Int
    ): Pair<String, Int> {
        val d = { mm: Double -> impressora.pontos(mm) }
        val saida = StringBuilder()
        val compacto = nivel >= 1
        val fonteGrande = if (compacto) 7 else 4
        val fonteDoValor = if (nivel >= 2) 0 else 5
        val folga = if (nivel >= 2) 2 else 4
        var y = margem
        for (bloco in layout.blocos) {
            when (bloco) {
                is BlocoDeEtiqueta.Cabecalho -> {
                    texto(saida, fonte = 0, tamanho = 0, x = margem, y = y, conteudo = bloco.marca)
                    val larguraAproximada = bloco.unidade.length * LARGURA_DA_FONTE_0
                    texto(
                        saida, fonte = 0, tamanho = 0,
                        x = (margem + larguraDoTexto - larguraAproximada).coerceAtLeast(margem),
                        y = y, conteudo = bloco.unidade
                    )
                    y += ALTURA_DA_FONTE.getValue(0) + 4
                }

                is BlocoDeEtiqueta.Titulo -> {
                    for (parte in RenderizadorEscPos.quebra(bloco.texto, if (compacto) 28 else 14).take(2)) {
                        texto(saida, fonte = fonteGrande, tamanho = 0, x = margem, y = y, conteudo = parte)
                        y += ALTURA_DA_FONTE.getValue(fonteGrande)
                    }
                    y += 4
                }

                // Rótulo e valor na mesma linha: rótulo na fonte 0, valor na 5.
                is BlocoDeEtiqueta.Campo -> {
                    val alturaDoValor = ALTURA_DA_FONTE.getValue(fonteDoValor)
                    texto(saida, fonte = 0, tamanho = 0, x = margem, y = y + alturaDoValor - ALTURA_DA_FONTE.getValue(0), conteudo = bloco.rotulo)
                    val x = margem + (bloco.rotulo.length + 1) * LARGURA_DA_FONTE_0
                    texto(saida, fonte = fonteDoValor, tamanho = 0, x = x, y = y, conteudo = bloco.valor)
                    y += alturaDoValor + folga
                }

                is BlocoDeEtiqueta.Destaque -> {
                    val altura = ALTURA_DA_FONTE.getValue(fonteGrande)
                    texto(saida, fonte = 0, tamanho = 0, x = margem, y = y + altura - ALTURA_DA_FONTE.getValue(0), conteudo = bloco.rotulo)
                    val x = margem + (bloco.rotulo.length + 1) * LARGURA_DA_FONTE_0
                    texto(saida, fonte = fonteGrande, tamanho = 0, x = x, y = y, conteudo = bloco.valor)
                    y += altura + 4
                }

                BlocoDeEtiqueta.Separador -> {
                    saida.append("LINE ").append(margem).append(' ').append(y).append(' ')
                        .append(margem + larguraDoTexto).append(' ').append(y).append(" 1")
                        .append('\r').append('\n')
                    y += 8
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
        return saida.toString() to y
    }

    private fun texto(saida: StringBuilder, fonte: Int, tamanho: Int, x: Int, y: Int, conteudo: String) {
        saida.append("T ").append(fonte).append(' ').append(tamanho).append(' ')
            .append(x).append(' ').append(y).append(' ')
            .append(TextoDeImpressora.transliterar(conteudo))
            .append('\r').append('\n')
    }
}
