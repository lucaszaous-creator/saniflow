package br.com.saniflow.pdf

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import br.com.saniflow.core.etiqueta.ConteudoDaEtiqueta
import br.com.saniflow.core.etiqueta.EtiquetaEmPdf
import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Etiqueta do lote em PDF (docs/plano-ondas-1-4.md, item 14).
 *
 * Não fala com impressora nenhuma: o PDF vai para o serviço de impressão do
 * Android (qualquer impressora que o celular já conhece) ou é compartilhado.
 * Impressora térmica por Bluetooth, fila e configuração de impressora ficam
 * fora desta fase. O conteúdo vem do núcleo ([EtiquetaEmPdf]) e o desenho é o
 * mesmo do portal (site/portal/etiquetas.js): mesmos tamanhos de letra, e tudo
 * diminui junto quando o conteúdo não cabe.
 */
class EtiquetaEmPdfNoAparelho(private val contexto: Context) {

    private companion object {
        const val PT_POR_MM = 72f / 25.4f
    }

    private val normal = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF000000.toInt(); typeface = Typeface.SANS_SERIF }
    private val negrito = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF000000.toInt(); typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD) }
    private val cinzaNegrito = Paint(negrito).apply { color = 0xFF4D4D4D.toInt() }
    private val cinza = Paint(normal).apply { color = 0xFF4D4D4D.toInt() }
    private val linha = Paint().apply { color = 0xFF4D4D4D.toInt(); strokeWidth = 0.5f }

    suspend fun gerar(
        conteudo: ConteudoDaEtiqueta,
        formato: FormatoDeEtiqueta,
        copias: Int,
        posicaoInicial: Int = 1,
        nomeDoArquivo: String
    ): File = withContext(Dispatchers.IO) {
        require(copias in 1..200) { "Informe de 1 a 200 cópias." }
        require(posicaoInicial in 1..formato.porFolha) { "A posição livre vai de 1 a ${formato.porFolha}." }
        val documento = PdfDocument()
        try {
            val w = formato.larguraMm.toFloat() * PT_POR_MM
            val h = formato.alturaMm.toFloat() * PT_POR_MM
            val larga = formato.limiteDaLinha > 30
            if (!formato.emFolhaA4) {
                repeat(copias) { i ->
                    val pagina = documento.startPage(PdfDocument.PageInfo.Builder(w.roundToInt(), h.roundToInt(), i + 1).create())
                    desenhar(pagina.canvas, conteudo, 0f, 0f, w, h, larga)
                    documento.finishPage(pagina)
                }
            } else {
                val larguraA4 = (FormatoDeEtiqueta.LARGURA_A4_MM * PT_POR_MM).roundToInt()
                val alturaA4 = (FormatoDeEtiqueta.ALTURA_A4_MM * PT_POR_MM).roundToInt()
                var pagina: PdfDocument.Page? = null
                var numero = 0
                repeat(copias) { i ->
                    val posicao = (posicaoInicial - 1 + i) % formato.porFolha
                    if (pagina == null || posicao == 0) {
                        pagina?.let(documento::finishPage)
                        numero++
                        pagina = documento.startPage(PdfDocument.PageInfo.Builder(larguraA4, alturaA4, numero).create())
                    }
                    val coluna = posicao % formato.colunas
                    val linhaDaGrade = posicao / formato.colunas
                    val x = ((formato.margemEsquerdaMm + coluna * formato.passoHorizontalMm) * PT_POR_MM).toFloat()
                    val y = ((formato.margemSuperiorMm + linhaDaGrade * formato.passoVerticalMm) * PT_POR_MM).toFloat()
                    desenhar(pagina!!.canvas, conteudo, x, y, w, h, larga)
                }
                pagina?.let(documento::finishPage)
            }
            val pasta = File(contexto.cacheDir, "compartilhar").apply { if (!exists()) mkdirs() }
            val arquivo = File(pasta, nomeDoArquivo)
            FileOutputStream(arquivo).use { documento.writeTo(it) }
            arquivo
        } finally {
            documento.close()
        }
    }

    /**
     * Etiquetas de vários lotes num PDF só, no tamanho do rolo: uma etiqueta por
     * página, e cada lote com tantas páginas quantas cópias pediu (Etiquetar e
     * reimpressão em lote, quando a cozinha não tem a térmica). As páginas saem
     * de [PaginasDeEtiqueta.planejar], que o teste confere sem Android.
     */
    suspend fun gerarVarios(
        itens: List<Pair<ConteudoDaEtiqueta, Int>>,
        formato: FormatoDeEtiqueta,
        nomeDoArquivo: String
    ): File = withContext(Dispatchers.IO) {
        val paginas = PaginasDeEtiqueta.planejar(itens.map { it.second }, formato)
        val documento = PdfDocument()
        try {
            val w = formato.larguraMm.toFloat() * PT_POR_MM
            val h = formato.alturaMm.toFloat() * PT_POR_MM
            val larga = formato.limiteDaLinha > 30
            paginas.forEachIndexed { i, plano ->
                val pagina = documento.startPage(PdfDocument.PageInfo.Builder(plano.larguraPt, plano.alturaPt, i + 1).create())
                desenhar(pagina.canvas, itens[plano.item].first, 0f, 0f, w, h, larga)
                documento.finishPage(pagina)
            }
            val pasta = File(contexto.cacheDir, "compartilhar").apply { if (!exists()) mkdirs() }
            val arquivo = File(pasta, nomeDoArquivo)
            FileOutputStream(arquivo).use { documento.writeTo(it) }
            arquivo
        } finally {
            documento.close()
        }
    }

    /** Uma etiqueta com o canto superior esquerdo em (x, y), em pontos. */
    private fun desenhar(tela: Canvas, c: ConteudoDaEtiqueta, x: Float, y: Float, largura: Float, altura: Float, larga: Boolean) {
        val pad = min(largura, altura) * 0.065f
        val base = floatArrayOf(6f, if (larga) 12f else 10f, 5.5f, 7.5f, 9f, 6f, 5f) // cab, tít, rót, val, lote, alérg, rodapé
        val necessario = base[0] * 1.4f + c.titulo.size * base[1] * 1.15f + 3f + 4 * base[3] * 1.35f + base[4] * 1.35f +
            c.alergicos.size * base[5] * 1.2f + (if (c.alergicos.isEmpty()) 0f else 2f) +
            c.avisos.size * base[5] * 1.2f + (if (c.avisos.isEmpty()) 0f else 1f) + base[6] * 1.4f
        val escala = max(0.55f, min(1f, (altura - 2 * pad) / necessario))
        val (cab, tit, rot, valor, lote, ale, rod) = base.map { it * escala }
        val esquerda = x + pad
        val util = largura - 2 * pad
        var topo = y + pad

        fun texto(t: String, tinta: Paint, tamanho: Float, dx: Float = 0f) {
            tinta.textSize = tamanho
            val medida = tinta.measureText(t)
            val cabe = if (medida > util - dx) tamanho * (util - dx) / medida else tamanho
            tinta.textSize = cabe
            tela.drawText(t, esquerda + dx, topo + cabe * 0.8f, tinta)
        }

        texto(c.cabecalho, cinzaNegrito, cab); topo += cab * 1.4f
        c.titulo.forEach { texto(it, negrito, tit); topo += tit * 1.15f }
        topo += 1f
        tela.drawLine(esquerda, topo, esquerda + util, topo, linha)
        topo += 2f
        cinzaNegrito.textSize = rot
        val coluna = c.campos.maxOf { cinzaNegrito.measureText(it.rotulo) } + 4f
        // A segunda linha é sempre a validade (VALIDADE ou, no descongelamento, CONSUMIR ATÉ).
        c.campos.forEachIndexed { i, campo ->
            val ehLote = campo.rotulo == EtiquetaEmPdf.ROTULO_LOTE
            val destaque = ehLote || i == 1
            val tamanho = if (ehLote) lote else valor
            val altLinha = tamanho * 1.35f
            cinzaNegrito.textSize = rot
            tela.drawText(campo.rotulo, esquerda, topo + (altLinha + rot) / 2 - 0.5f, cinzaNegrito)
            texto(campo.valor, if (destaque) negrito else normal, tamanho, coluna)
            topo += altLinha
        }
        if (c.avisos.isNotEmpty()) {
            topo += 1f
            c.avisos.forEach { texto(it, negrito, ale); topo += ale * 1.2f }
        }
        if (c.alergicos.isNotEmpty()) {
            topo += 2f
            c.alergicos.forEach { texto(it, negrito, ale); topo += ale * 1.2f }
        }
        cinza.textSize = rod
        tela.drawText(c.rodape, esquerda, y + altura - pad, cinza)
    }

    private operator fun <T> List<T>.component6(): T = this[5]
    private operator fun <T> List<T>.component7(): T = this[6]

    /**
     * Abre o diálogo de impressão do sistema com o PDF. O tamanho do papel já
     * vem escolhido: o da etiqueta ou A4.
     */
    fun imprimir(contextoDaTela: Context, arquivo: File, formato: FormatoDeEtiqueta, titulo: String) {
        val gerenciador = contextoDaTela.getSystemService(Context.PRINT_SERVICE) as PrintManager
        val papel = if (formato.emFolhaA4) PrintAttributes.MediaSize.ISO_A4
        else PrintAttributes.MediaSize(
            "bopra_${formato.name.lowercase()}", formato.rotulo,
            (formato.larguraMm / 25.4 * 1000).roundToInt(), (formato.alturaMm / 25.4 * 1000).roundToInt()
        ).let { if (formato.larguraMm > formato.alturaMm) it.asLandscape() else it }
        val atributos = PrintAttributes.Builder()
            .setMediaSize(papel)
            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
            .setColorMode(PrintAttributes.COLOR_MODE_MONOCHROME)
            .build()
        gerenciador.print(titulo, AdaptadorDePdf(arquivo, titulo), atributos)
    }
}

/** Entrega um PDF pronto ao serviço de impressão do Android, sem redesenhar. */
class AdaptadorDePdf(private val arquivo: File, private val nome: String) : PrintDocumentAdapter() {

    override fun onLayout(
        antigos: PrintAttributes?, novos: PrintAttributes?, cancelamento: CancellationSignal?,
        retorno: LayoutResultCallback, extras: Bundle?
    ) {
        if (cancelamento?.isCanceled == true) { retorno.onLayoutCancelled(); return }
        val info = PrintDocumentInfo.Builder("${nome.replace(Regex("[^\\w-]+"), "-")}.pdf")
            .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
            .build()
        retorno.onLayoutFinished(info, novos != antigos)
    }

    override fun onWrite(
        paginas: Array<out PageRange>?, destino: ParcelFileDescriptor, cancelamento: CancellationSignal?,
        retorno: WriteResultCallback
    ) {
        try {
            FileInputStream(arquivo).use { entrada ->
                FileOutputStream(destino.fileDescriptor).use { saida -> entrada.copyTo(saida) }
            }
            if (cancelamento?.isCanceled == true) retorno.onWriteCancelled()
            else retorno.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
        } catch (erro: Exception) {
            retorno.onWriteFailed(erro.message ?: "Não foi possível enviar a etiqueta para impressão.")
        }
    }
}
