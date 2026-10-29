package br.com.saniflow.pdf

import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.alergenos.MatrizDeAlergenos
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.text.Normalizer
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/**
 * Matriz de alérgenos da unidade em PDF (varredura G11), gerada no aparelho e
 * sem rede: uma linha por preparação com "Contém", "Pode conter" e a
 * observação de ficha incompleta. Sai com a faixa e o rodapé da consultoria
 * quando a identidade está configurada no portal.
 */
class MatrizDeAlergenosEmPdf(private val contexto: Context) {

    private companion object {
        const val LARGURA = 595
        const val ALTURA = 842
        const val MARGEM = 42f
        const val TINTA = 0xFF0D1211.toInt()
        const val TINTA2 = 0xFF4A5451.toInt()
        const val TINTA3 = 0xFF79827F.toInt()
        const val VERMELHO = 0xFFA32017.toInt()
        const val LINHA = 0xFFE2E6E3.toInt()
        const val AVISO = "Informação conforme fichas técnicas cadastradas; em caso de alergia grave, confirme com a equipe."
    }

    private val titulo = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = TINTA; textSize = 20f; typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD) }
    private val negrito = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = TINTA; textSize = 9.5f; typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD) }
    private val corpo = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = TINTA2; textSize = 9f; typeface = Typeface.SANS_SERIF }
    private val miudo = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = TINTA3; textSize = 7.5f; typeface = Typeface.SANS_SERIF }
    private val regua = Paint().apply { color = LINHA; strokeWidth = 0.7f }

    suspend fun gerar(matriz: MatrizDeAlergenos.Matriz, unidade: String, emitidoPor: String): File = withContext(Dispatchers.IO) {
        val app = contexto.applicationContext as? SaniflowApp
        val identidade = app?.identidadeLocal?.ler()
        val consultoria = identidade?.first?.takeIf { it.personalizada }
        val logo = identidade?.second?.let { runCatching { BitmapFactory.decodeByteArray(it, 0, it.size) }.getOrNull() }
        val documento = PdfDocument()
        var numero = 1
        var pagina = documento.startPage(PdfDocument.PageInfo.Builder(LARGURA, ALTURA, numero).create())
        var tela = pagina.canvas
        var y = MARGEM
        val colunas = floatArrayOf(MARGEM, MARGEM + 165f, MARGEM + 315f, MARGEM + 435f)
        val larguras = floatArrayOf(160f, 145f, 115f, LARGURA - MARGEM - colunas[3])

        fun quebrar(texto: String, largura: Float, tinta: Paint): List<String> {
            val linhas = mutableListOf<String>()
            var atual = ""
            texto.split(" ").forEach { p ->
                val c = if (atual.isEmpty()) p else "$atual $p"
                if (tinta.measureText(c) <= largura || atual.isEmpty()) atual = c else { linhas += atual; atual = p }
            }
            if (atual.isNotEmpty()) linhas += atual
            return linhas.ifEmpty { listOf("") }
        }
        fun rodape() {
            tela.drawLine(MARGEM, ALTURA - MARGEM - 14f, LARGURA - MARGEM, ALTURA - MARGEM - 14f, regua)
            val (esquerda, direita) = consultoria?.rodapeDaPagina(numero) ?: ("Bopra" to "Página $numero")
            tela.drawText(esquerda.take(90), MARGEM, ALTURA - MARGEM, miudo)
            tela.drawText(direita, LARGURA - MARGEM - miudo.measureText(direita), ALTURA - MARGEM, miudo)
        }
        fun cabecalhoDaTabela() {
            listOf("PREPARAÇÃO", "CONTÉM", "PODE CONTER", "OBSERVAÇÃO").forEachIndexed { i, t -> tela.drawText(t, colunas[i], y, miudo) }
            y += 5f; tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua); y += 12f
        }
        fun novaPagina() {
            rodape(); documento.finishPage(pagina); numero++
            pagina = documento.startPage(PdfDocument.PageInfo.Builder(LARGURA, ALTURA, numero).create())
            tela = pagina.canvas; y = MARGEM + 10f
            tela.drawText("Matriz de alérgenos · $unidade".take(80), MARGEM, y, negrito); y += 20f
            cabecalhoDaTabela()
        }
        try {
            if (consultoria != null) {
                var x = MARGEM
                logo?.let {
                    val escala = minOf(30f / it.height, 110f / it.width)
                    tela.drawBitmap(it, null, RectF(x, y, x + it.width * escala, y + it.height * escala), Paint(Paint.FILTER_BITMAP_FLAG))
                    x += it.width * escala + 10f
                }
                tela.drawText(consultoria.nomeDeExibicao.take(70), x, y + 13f, negrito)
                if (consultoria.linhaDeContato.isNotEmpty()) tela.drawText(consultoria.linhaDeContato.take(100), x, y + 26f, miudo)
                y += 38f; tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua); y += 18f
            }
            tela.drawText("Matriz de alérgenos", MARGEM, y + 17f, titulo); y += 34f
            tela.drawText(unidade.take(80), MARGEM, y, negrito); y += 14f
            tela.drawText("${matriz.linhas.size} preparações vigentes · fichas técnicas e insumos cadastrados (RDC 727/2022)", MARGEM, y, corpo); y += 14f
            quebrar("$AVISO Glúten conforme a Lei 10.674/2003.", LARGURA - 2 * MARGEM, corpo).forEach { tela.drawText(it, MARGEM, y, corpo); y += 12f }
            y += 10f
            cabecalhoDaTabela()
            if (matriz.linhas.isEmpty()) { tela.drawText("Nenhuma preparação vigente.", MARGEM, y, corpo); y += 14f }
            matriz.linhas.forEach { l ->
                val celulas = listOf(
                    quebrar(l.nome, larguras[0], negrito),
                    quebrar(l.contem.joinToString(", ") { matriz.rotulo(it) }.ifEmpty { "—" }, larguras[1], corpo),
                    quebrar(l.podeConter.joinToString(", ") { matriz.rotulo(it) }.ifEmpty { "—" }, larguras[2], corpo),
                    quebrar(if (l.incompleta) "Ficha incompleta: confirme" else "", larguras[3], corpo)
                )
                val altura = celulas.maxOf { it.size } * 11f + 6f
                if (y + altura > ALTURA - MARGEM - 26f) novaPagina()
                celulas.forEachIndexed { i, linhas ->
                    val tinta = when { i == 0 -> negrito; i == 3 -> Paint(corpo).apply { color = VERMELHO }; else -> corpo }
                    linhas.forEachIndexed { j, t -> tela.drawText(t, colunas[i], y + j * 11f, tinta) }
                }
                y += altura
                tela.drawLine(MARGEM, y - 8f, LARGURA - MARGEM, y - 8f, regua)
            }
            y += 8f
            if (y > ALTURA - MARGEM - 40f) novaPagina()
            tela.drawText("Emitido em ${LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm"))} por $emitidoPor no Bopra".take(110), MARGEM, y, miudo)
            rodape()
            documento.finishPage(pagina)
            val nome = Normalizer.normalize(unidade, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()
                .replace(Regex("[^a-z0-9]+"), "-").trim('-').ifEmpty { "unidade" }
            val arquivo = File(RelatorioEmPdf(contexto).pastaDeRelatorios(), "alergenos-$nome.pdf")
            FileOutputStream(arquivo).use { documento.writeTo(it) }
            arquivo
        } finally {
            documento.close()
        }
    }
}
