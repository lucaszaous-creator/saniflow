package br.com.saniflow.core.etiqueta

/**
 * ZPL II — Zebra e compatíveis.
 *
 * Posiciona por ponto a partir do canto superior esquerdo. `^CI28` liga UTF-8,
 * o que dispensa transliteração; sem ele o acento sai como caractere de página
 * de código antiga.
 */
object RenderizadorZpl : Renderizador {

    override val dialeto = Dialeto.ZPL

    override fun renderizar(
        layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        copias: Int
    ): ByteArray {
        require(copias in 1..999) { "Quantidade de cópias fora da faixa" }
        val d = { mm: Double -> impressora.pontos(mm) }
        val margem = d(layout.margemEmMm)
        val larguraUtil = d(layout.larguraEmMm - 2 * layout.margemEmMm)
        val comandos = StringBuilder()
        comandos.append("^XA")
        comandos.append("^CI28")
        comandos.append("^PW").append(d(layout.larguraEmMm))
        comandos.append("^LL").append(d(layout.alturaEmMm))
        comandos.append("^LH0,0")
        comandos.append("^MNY")

        // O QR fica ancorado no canto inferior direito; os demais blocos fluem de cima.
        val temQr = layout.blocos.filterIsInstance<BlocoDeEtiqueta.Qr>().firstOrNull()
        val larguraDoTexto = if (temQr != null) larguraUtil - d(Corpo.QR_LADO + 2.0) else larguraUtil
        val rodape = layout.blocos.filterIsInstance<BlocoDeEtiqueta.Rodape>().firstOrNull()
        val alturaDoRodape = if (rodape != null) Corpo.RODAPE + Corpo.ESPACO_DE_LINHA else 0.0

        // Cabe na etiqueta: rótulo e valor na mesma linha e, se ainda faltar
        // altura, a letra inteira diminui junto (nunca abaixo de MENOR_ESCALA).
        // O que passava da altura não saía: a impressora corta o resto.
        val disponivel = layout.alturaEmMm - 2 * layout.margemEmMm - alturaDoRodape
        val escala = Corpo.escala(disponivel, Corpo.alturaQueFlui(layout.blocos, larguraDoTexto / impressora.pontosPorMilimetro.toDouble()))
        val e = { mm: Double -> d(mm * escala) }
        var y = margem

        for (bloco in layout.blocos) {
            when (bloco) {
                is BlocoDeEtiqueta.Cabecalho -> {
                    val altura = e(Corpo.CABECALHO)
                    comandos.append(texto(margem, y, altura, bloco.marca, larguraDoTexto))
                    comandos.append(
                        textoAlinhadoADireita(margem, y, altura, bloco.unidade, larguraDoTexto)
                    )
                    y += altura + e(Corpo.ESPACO_DE_LINHA)
                }

                is BlocoDeEtiqueta.Titulo -> {
                    val altura = e(Corpo.TITULO)
                    val linhas = Corpo.linhasDoTitulo(bloco.texto, larguraDoTexto / impressora.pontosPorMilimetro.toDouble())
                    comandos.append(blocoDeTexto(margem, y, altura, bloco.texto, larguraDoTexto, linhas))
                    y += altura * linhas + e(Corpo.ESPACO_DE_LINHA)
                }

                is BlocoDeEtiqueta.Campo -> {
                    val altura = e(Corpo.CAMPO_VALOR)
                    comandos.append(texto(margem, y, altura, "${bloco.rotulo} ${bloco.valor}", larguraDoTexto))
                    y += altura + e(Corpo.ESPACO_DE_LINHA)
                }

                is BlocoDeEtiqueta.Destaque -> {
                    val altura = e(Corpo.DESTAQUE_VALOR)
                    comandos.append(texto(margem, y, altura, "${bloco.rotulo} ${bloco.valor}", larguraDoTexto))
                    y += altura + e(Corpo.ESPACO_DE_LINHA)
                }

                BlocoDeEtiqueta.Separador -> {
                    comandos.append("^FO").append(margem).append(",").append(y)
                        .append("^GB").append(larguraDoTexto).append(",1,1^FS")
                    y += e(Corpo.SEPARADOR)
                }

                is BlocoDeEtiqueta.Qr -> {
                    val x = d(layout.larguraEmMm - layout.margemEmMm - Corpo.QR_LADO)
                    val yQr = d(layout.alturaEmMm - layout.margemEmMm - Corpo.QR_LADO)
                    val magnificacao = magnificacaoDoQr(impressora, Corpo.QR_LADO, bloco.conteudo)
                    comandos.append("^FO").append(x).append(",").append(yQr)
                        .append("^BQN,2,").append(magnificacao)
                        .append("^FDQA,").append(escapa(bloco.conteudo)).append("^FS")
                }

                is BlocoDeEtiqueta.Rodape -> {
                    val altura = d(Corpo.RODAPE)
                    val yRodape = d(layout.alturaEmMm - layout.margemEmMm) - altura
                    comandos.append(texto(margem, yRodape, altura, bloco.texto, larguraDoTexto))
                }
            }
        }

        comandos.append("^PQ").append(copias)
        comandos.append("^XZ")
        return comandos.toString().toByteArray(Charsets.UTF_8)
    }

    private fun texto(x: Int, y: Int, altura: Int, conteudo: String, largura: Int): String =
        "^FO$x,$y^A0N,$altura,${(altura * 0.55).toInt()}^FB$largura,1,0,L,0^FD${escapa(conteudo)}^FS"

    private fun textoAlinhadoADireita(x: Int, y: Int, altura: Int, conteudo: String, largura: Int): String =
        "^FO$x,$y^A0N,$altura,${(altura * 0.55).toInt()}^FB$largura,1,0,R,0^FD${escapa(conteudo)}^FS"

    private fun blocoDeTexto(
        x: Int,
        y: Int,
        altura: Int,
        conteudo: String,
        largura: Int,
        linhas: Int
    ): String =
        "^FO$x,$y^A0N,$altura,${(altura * 0.55).toInt()}^FB$largura,$linhas,0,L,0^FD${escapa(conteudo)}^FS"

    /**
     * Escolhe a magnificação para o QR caber no espaço reservado.
     *
     * A versão do QR cresce com o tamanho do dado; um lote com URL longa pode
     * estourar o quadrado se a magnificação for fixa, e um QR cortado é ilegível
     * sem aviso nenhum.
     */
    internal fun magnificacaoDoQr(
        impressora: ModeloDeImpressora,
        ladoEmMm: Double,
        conteudo: String
    ): Int {
        val modulos = modulosDoQr(conteudo.length)
        val pontosDisponiveis = impressora.pontos(ladoEmMm)
        return (pontosDisponiveis / modulos).coerceIn(1, 10)
    }

    /** Módulos por lado, aproximados pela capacidade das versões de QR em nível M. */
    internal fun modulosDoQr(tamanhoDoDado: Int): Int = when {
        tamanhoDoDado <= 32 -> 25   // versão 2
        tamanhoDoDado <= 53 -> 29   // versão 3
        tamanhoDoDado <= 78 -> 33   // versão 4
        tamanhoDoDado <= 106 -> 37  // versão 5
        tamanhoDoDado <= 134 -> 41  // versão 6
        else -> 45                  // versão 7 em diante
    }

    /** `^`, `~` e `\` são metacaracteres do ZPL e precisam ser neutralizados. */
    private fun escapa(texto: String): String =
        texto.replace("\\", "\\\\").replace("^", "\\5E").replace("~", "\\7E")
}
