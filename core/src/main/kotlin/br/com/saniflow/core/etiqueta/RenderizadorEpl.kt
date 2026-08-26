package br.com.saniflow.core.etiqueta

/**
 * EPL2 — Argox e modelos Zebra antigos.
 *
 * O mais limitado dos quatro: fontes fixas de 1 a 5, sem quebra automática de
 * linha e sem UTF-8. Está aqui porque é o que existe instalado na cozinha de
 * quem já comprou impressora antes de contratar o Saniflow — trocar impressora
 * não pode ser pré-requisito de implantação.
 */
object RenderizadorEpl : Renderizador {

    override val dialeto = Dialeto.EPL

    /** Largura de caractere de cada fonte EPL em pontos, a 203 dpi. */
    private val LARGURA_DA_FONTE = mapOf(1 to 8, 2 to 10, 3 to 12, 4 to 14, 5 to 32)

    /** Altura de caractere de cada fonte EPL em pontos, a 203 dpi. */
    private val ALTURA_DA_FONTE = mapOf(1 to 12, 2 to 16, 3 to 20, 4 to 24, 5 to 48)

    override fun renderizar(
        layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        copias: Int
    ): ByteArray {
        require(copias in 1..999) { "Quantidade de cópias fora da faixa" }
        val d = { mm: Double -> impressora.pontos(mm) }
        val margem = d(layout.margemEmMm)
        val larguraUtil = d(layout.larguraEmMm - 2 * layout.margemEmMm)
        val temQr = layout.blocos.any { it is BlocoDeEtiqueta.Qr }
        val larguraDoTexto = if (temQr) larguraUtil - d(Corpo.QR_LADO + 2.0) else larguraUtil

        val saida = StringBuilder()
        saida.append('N').append('\n')
        saida.append('q').append(d(layout.larguraEmMm)).append('\n')
        saida.append('Q').append(d(layout.alturaEmMm)).append(",24").append('\n')

        var y = margem
        for (bloco in layout.blocos) {
            when (bloco) {
                is BlocoDeEtiqueta.Cabecalho -> {
                    texto(saida, margem, y, fonte = 1, conteudo = bloco.marca)
                    val largura = bloco.unidade.length * LARGURA_DA_FONTE.getValue(1)
                    texto(
                        saida,
                        (margem + larguraDoTexto - largura).coerceAtLeast(margem),
                        y, fonte = 1, conteudo = bloco.unidade
                    )
                    y += ALTURA_DA_FONTE.getValue(1) + 4
                }

                is BlocoDeEtiqueta.Titulo -> {
                    val colunas = larguraDoTexto / (LARGURA_DA_FONTE.getValue(3) * 2)
                    for (parte in RenderizadorEscPos.quebra(bloco.texto, colunas)) {
                        texto(saida, margem, y, fonte = 3, conteudo = parte, multiplicador = 2)
                        y += ALTURA_DA_FONTE.getValue(3) * 2
                    }
                    y += 4
                }

                is BlocoDeEtiqueta.Campo -> {
                    texto(saida, margem, y, fonte = 1, conteudo = bloco.rotulo)
                    y += ALTURA_DA_FONTE.getValue(1)
                    texto(saida, margem, y, fonte = 2, conteudo = bloco.valor)
                    y += ALTURA_DA_FONTE.getValue(2) + 4
                }

                is BlocoDeEtiqueta.Destaque -> {
                    texto(saida, margem, y, fonte = 1, conteudo = bloco.rotulo)
                    y += ALTURA_DA_FONTE.getValue(1)
                    texto(saida, margem, y, fonte = 3, conteudo = bloco.valor, multiplicador = 2)
                    y += ALTURA_DA_FONTE.getValue(3) * 2 + 4
                }

                BlocoDeEtiqueta.Separador -> {
                    saida.append("LO").append(margem).append(',').append(y).append(',')
                        .append(larguraDoTexto).append(",2").append('\n')
                    y += 8
                }

                is BlocoDeEtiqueta.Qr -> {
                    val x = d(layout.larguraEmMm - layout.margemEmMm - Corpo.QR_LADO)
                    val yQr = d(layout.alturaEmMm - layout.margemEmMm - Corpo.QR_LADO)
                    val magnificacao = RenderizadorZpl.magnificacaoDoQr(
                        impressora, Corpo.QR_LADO, bloco.conteudo
                    )
                    // b<x>,<y>,Q,m<magnificação>,"dado" — código bidimensional QR do EPL2.
                    saida.append('b').append(x).append(',').append(yQr).append(",Q,m")
                        .append(magnificacao).append(",\"")
                        .append(escapa(TextoDeImpressora.transliterar(bloco.conteudo)))
                        .append("\"").append('\n')
                }

                is BlocoDeEtiqueta.Rodape -> {
                    val yRodape = (d(layout.alturaEmMm - layout.margemEmMm) - ALTURA_DA_FONTE.getValue(1))
                        .coerceAtLeast(y)
                    texto(saida, margem, yRodape, fonte = 1, conteudo = bloco.texto)
                }
            }
        }

        saida.append('P').append(copias).append('\n')
        return saida.toString().toByteArray(Charsets.US_ASCII)
    }

    private fun texto(
        saida: StringBuilder,
        x: Int,
        y: Int,
        fonte: Int,
        conteudo: String,
        multiplicador: Int = 1
    ) {
        // A<x>,<y>,<rotação>,<fonte>,<mult. horizontal>,<mult. vertical>,<reverso>,"dado"
        saida.append('A').append(x).append(',').append(y).append(",0,").append(fonte).append(',')
            .append(multiplicador).append(',').append(multiplicador).append(",N,\"")
            .append(escapa(TextoDeImpressora.transliterar(conteudo)))
            .append("\"").append('\n')
    }

    /** Aspa e barra invertida terminam o campo de dado do EPL se não forem escapadas. */
    private fun escapa(texto: String): String =
        texto.replace("\\", "\\\\").replace("\"", "\\\"")
}
