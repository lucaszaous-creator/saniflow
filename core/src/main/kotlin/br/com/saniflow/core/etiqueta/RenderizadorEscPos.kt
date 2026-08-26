package br.com.saniflow.core.etiqueta

import java.io.ByteArrayOutputStream

/**
 * ESC/POS — o dialeto mais comum do mercado brasileiro.
 *
 * Ao contrário de ZPL e EPL, ESC/POS não posiciona por coordenada: imprime linha
 * a linha, como uma máquina de escrever. O layout semântico é então achatado em
 * linhas, com o corpo controlado por `GS ! n` e o negrito por `ESC E`.
 */
object RenderizadorEscPos : Renderizador {

    override val dialeto = Dialeto.ESC_POS

    private const val ESC = 0x1B
    private const val GS = 0x1D
    private const val LF = 0x0A

    override fun renderizar(
        layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        copias: Int
    ): ByteArray {
        require(copias in 1..999) { "Quantidade de cópias fora da faixa" }
        val saida = ByteArrayOutputStream()
        val charset = TextoDeImpressora.cp850()
        val colunas = colunasDe(impressora)

        repeat(copias) {
            saida.write(byteArrayOf(ESC.toByte(), '@'.code.toByte()))           // inicializa
            saida.write(byteArrayOf(ESC.toByte(), 't'.code.toByte(), 0x02))     // página CP850
            saida.write(byteArrayOf(ESC.toByte(), 'a'.code.toByte(), 0x00))     // alinha à esquerda

            for (bloco in layout.blocos) {
                when (bloco) {
                    is BlocoDeEtiqueta.Cabecalho -> {
                        linha(saida, charset, bloco.marca + espacos(bloco, colunas) + bloco.unidade)
                    }

                    is BlocoDeEtiqueta.Titulo -> {
                        corpo(saida, largura = 1, altura = 1)
                        negrito(saida, true)
                        for (parte in quebra(bloco.texto, colunas / 2)) linha(saida, charset, parte)
                        negrito(saida, false)
                        corpo(saida, largura = 0, altura = 0)
                    }

                    is BlocoDeEtiqueta.Campo -> {
                        linha(saida, charset, bloco.rotulo)
                        negrito(saida, true)
                        for (parte in quebra(bloco.valor, colunas)) linha(saida, charset, parte)
                        negrito(saida, false)
                    }

                    is BlocoDeEtiqueta.Destaque -> {
                        linha(saida, charset, bloco.rotulo)
                        corpo(saida, largura = 1, altura = 1)
                        negrito(saida, true)
                        for (parte in quebra(bloco.valor, colunas / 2)) linha(saida, charset, parte)
                        negrito(saida, false)
                        corpo(saida, largura = 0, altura = 0)
                    }

                    BlocoDeEtiqueta.Separador -> linha(saida, charset, "-".repeat(colunas))

                    is BlocoDeEtiqueta.Qr -> {
                        saida.write(byteArrayOf(ESC.toByte(), 'a'.code.toByte(), 0x01)) // centraliza
                        qr(saida, bloco.conteudo)
                        bloco.legenda?.let { linha(saida, charset, it) }
                        saida.write(byteArrayOf(ESC.toByte(), 'a'.code.toByte(), 0x00))
                    }

                    is BlocoDeEtiqueta.Rodape -> linha(saida, charset, bloco.texto)
                }
            }

            saida.write(byteArrayOf(ESC.toByte(), 'd'.code.toByte(), 0x03))     // avança 3 linhas
            saida.write(byteArrayOf(GS.toByte(), 'V'.code.toByte(), 0x42, 0x00)) // corte parcial
        }
        return saida.toByteArray()
    }

    private fun linha(saida: ByteArrayOutputStream, charset: java.nio.charset.Charset?, texto: String) {
        saida.write(TextoDeImpressora.bytes(texto, charset))
        saida.write(LF)
    }

    private fun negrito(saida: ByteArrayOutputStream, ligado: Boolean) {
        saida.write(byteArrayOf(ESC.toByte(), 'E'.code.toByte(), if (ligado) 0x01 else 0x00))
    }

    /** `GS ! n` — nibble alto multiplica a largura, nibble baixo multiplica a altura. */
    private fun corpo(saida: ByteArrayOutputStream, largura: Int, altura: Int) {
        val n = ((largura.coerceIn(0, 7) shl 4) or altura.coerceIn(0, 7))
        saida.write(byteArrayOf(GS.toByte(), '!'.code.toByte(), n.toByte()))
    }

    /**
     * QR nativo do ESC/POS, na sequência `GS ( k`.
     *
     * São quatro comandos: modelo, tamanho do módulo, correção de erro e
     * armazenamento do dado, seguidos do comando de impressão. Impressora que não
     * implementa a família `GS ( k` ignora os bytes em silêncio — por isso a
     * legenda com o código do lote vai impressa logo abaixo.
     */
    internal fun qr(saida: ByteArrayOutputStream, conteudo: String, tamanhoDoModulo: Int = 6) {
        val dado = conteudo.toByteArray(Charsets.US_ASCII)

        // Modelo 2.
        saida.write(byteArrayOf(GS.toByte(), '('.code.toByte(), 'k'.code.toByte(), 0x04, 0x00, 0x31, 0x41, 0x32, 0x00))
        // Tamanho do módulo.
        saida.write(
            byteArrayOf(
                GS.toByte(), '('.code.toByte(), 'k'.code.toByte(), 0x03, 0x00, 0x31, 0x43,
                tamanhoDoModulo.coerceIn(1, 16).toByte()
            )
        )
        // Correção de erro nível M — equilíbrio entre densidade e etiqueta suja.
        saida.write(byteArrayOf(GS.toByte(), '('.code.toByte(), 'k'.code.toByte(), 0x03, 0x00, 0x31, 0x45, 0x31))
        // Armazena o dado. O tamanho inclui os três bytes de cabeçalho `31 50 30`.
        val tamanho = dado.size + 3
        saida.write(
            byteArrayOf(
                GS.toByte(), '('.code.toByte(), 'k'.code.toByte(),
                (tamanho and 0xFF).toByte(), ((tamanho shr 8) and 0xFF).toByte(),
                0x31, 0x50, 0x30
            )
        )
        saida.write(dado)
        // Imprime.
        saida.write(byteArrayOf(GS.toByte(), '('.code.toByte(), 'k'.code.toByte(), 0x03, 0x00, 0x31, 0x51, 0x30))
    }

    /** Colunas de texto disponíveis, deduzidas da largura útil da cabeça. */
    internal fun colunasDe(impressora: ModeloDeImpressora): Int =
        ((impressora.larguraMaximaEmMm * impressora.pontosPorMilimetro) / 12).coerceIn(24, 64)

    private fun espacos(cabecalho: BlocoDeEtiqueta.Cabecalho, colunas: Int): String {
        val livre = colunas - cabecalho.marca.length - cabecalho.unidade.length
        return " ".repeat(livre.coerceAtLeast(1))
    }

    /** Quebra em palavras; palavra maior que a linha é cortada em vez de estourar. */
    internal fun quebra(texto: String, colunas: Int): List<String> {
        if (colunas <= 0) return listOf(texto)
        val linhas = mutableListOf<String>()
        var atual = StringBuilder()
        for (palavra in texto.split(" ")) {
            var restante = palavra
            while (restante.length > colunas) {
                if (atual.isNotEmpty()) {
                    linhas += atual.toString()
                    atual = StringBuilder()
                }
                linhas += restante.substring(0, colunas)
                restante = restante.substring(colunas)
            }
            when {
                atual.isEmpty() -> atual.append(restante)
                atual.length + 1 + restante.length <= colunas -> atual.append(' ').append(restante)
                else -> {
                    linhas += atual.toString()
                    atual = StringBuilder(restante)
                }
            }
        }
        if (atual.isNotEmpty()) linhas += atual.toString()
        return linhas.ifEmpty { listOf("") }
    }
}
