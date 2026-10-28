package br.com.saniflow.pdf

import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import androidx.core.content.FileProvider
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.relatorio.RelatorioDeVisita
import br.com.saniflow.dados.repositorio.DossieExportavel
import br.com.saniflow.dados.repositorio.NivelDeAlertaDoDossie
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.time.ZoneId

/**
 * Relatório de visita em PDF, gerado no aparelho.
 *
 * Gerar no celular, e não no servidor, é o que permite entregar o documento
 * antes de a nutricionista chegar ao carro — que é literalmente a promessa do
 * site. A cópia emitida fica no aparelho; o envio e o arquivamento do PDF no
 * servidor ainda precisam ser implementados.
 */
class RelatorioEmPdf(private val contexto: Context) {

    private companion object {
        // A4 em pontos, 72 dpi.
        const val LARGURA = 595
        const val ALTURA = 842
        const val MARGEM = 42f

        const val TINTA = 0xFF0D1211.toInt()
        const val TINTA2 = 0xFF4A5451.toInt()
        const val TINTA3 = 0xFF79827F.toInt()
        const val VERDE = 0xFF0B6B4C.toInt()
        const val VERMELHO = 0xFFA32017.toInt()
        const val LINHA = 0xFFE2E6E3.toInt()
        val DATA = java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy")
        val DATA_HORA = java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm")
    }

    private val titulo = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = TINTA; textSize = 20f; typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }
    private val subtitulo = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = TINTA2; textSize = 10f; typeface = Typeface.SANS_SERIF
    }
    private val secao = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = TINTA; textSize = 11f; typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    }
    private val corpo = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = TINTA2; textSize = 9f; typeface = Typeface.SANS_SERIF
    }
    private val miudo = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = TINTA3; textSize = 7.5f; typeface = Typeface.MONOSPACE
    }
    private val regua = Paint().apply { color = LINHA; strokeWidth = 0.7f }

    suspend fun gerar(relatorio: RelatorioDeVisita, fuso: ZoneId = ZoneId.systemDefault()): File =
        withContext(Dispatchers.IO) {
            val documento = PdfDocument()
            var pagina = novaPagina(documento, 1)
            var tela = pagina.canvas
            var y = MARGEM
            var numeroDaPagina = 1

            fun quebrarSePreciso(alturaNecessaria: Float) {
                if (y + alturaNecessaria <= ALTURA - MARGEM - 24f) return
                rodape(tela, numeroDaPagina)
                documento.finishPage(pagina)
                numeroDaPagina++
                pagina = novaPagina(documento, numeroDaPagina)
                tela = pagina.canvas
                y = MARGEM
            }

            // ── Cabeçalho ─────────────────────────────────────────────────
            tela.drawText("Relatório de visita técnica", MARGEM, y + 16f, titulo)
            y += 30f
            tela.drawText(relatorio.nomeDaUnidade, MARGEM, y, secao)
            y += 14f

            val quando = relatorio.realizadaEm.atZone(fuso)
            tela.drawText(
                "%02d/%02d/%04d · %02d:%02d · %s".format(
                    quando.dayOfMonth, quando.monthValue, quando.year,
                    quando.hour, quando.minute, relatorio.nomeDoRoteiro
                ),
                MARGEM, y, subtitulo
            )
            y += 12f
            tela.drawText(
                listOfNotNull(relatorio.profissional, relatorio.registroProfissional).joinToString(" · "),
                MARGEM, y, subtitulo
            )
            y += 20f

            // ── Score ─────────────────────────────────────────────────────
            val scorePaint = Paint(titulo).apply {
                textSize = 34f
                color = if (relatorio.score.percentual >= 85) VERDE else VERMELHO
            }
            tela.drawText("${relatorio.score.percentual}%", MARGEM, y + 26f, scorePaint)
            tela.drawText("Conformidade", MARGEM + 92f, y + 12f, corpo)
            tela.drawText(relatorio.variacao(), MARGEM + 92f, y + 24f, subtitulo)
            tela.drawText(
                "${relatorio.score.conformes} conformes · ${relatorio.score.naoConformes} não conformes · " +
                    "${relatorio.score.naoSeAplica} N/A" +
                    if (relatorio.score.registrados > 0) " · ${relatorio.score.registrados} registros" else "",
                MARGEM + 92f, y + 36f, miudo
            )
            y += 52f
            tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua)
            y += 18f

            // ── Não conformidades ─────────────────────────────────────────
            if (relatorio.naoConformidadesAbertas.isNotEmpty()) {
                tela.drawText("Não conformidades e plano de ação", MARGEM, y, secao)
                y += 16f

                relatorio.porGravidade().forEach { (gravidade, itens) ->
                    itens.forEach { apontamento ->
                        quebrarSePreciso(46f)
                        val marcador = Paint().apply {
                            color = when (gravidade) {
                                Gravidade.ALTA -> VERMELHO
                                Gravidade.MEDIA -> 0xFF8A5A00.toInt()
                                Gravidade.BAIXA -> TINTA3
                            }
                        }
                        tela.drawRect(MARGEM, y - 7f, MARGEM + 3f, y + 24f, marcador)

                        var linhaY = y
                        quebrarTexto(apontamento.descricao, LARGURA - 2 * MARGEM - 14f, corpo).forEach {
                            tela.drawText(it, MARGEM + 10f, linhaY, corpo)
                            linhaY += 11f
                        }
                        tela.drawText(
                            "${gravidade.rotulo} · prazo ${
                                "%02d/%02d/%04d".format(
                                    apontamento.prazo.dayOfMonth,
                                    apontamento.prazo.monthValue,
                                    apontamento.prazo.year
                                )
                            } · responsável ${apontamento.responsavel}" +
                                if (apontamento.anexos.isNotEmpty()) " · ${apontamento.anexos.size} foto(s)" else "",
                            MARGEM + 10f, linhaY, miudo
                        )
                        y = linhaY + 16f
                    }
                }
                tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua)
                y += 18f
            }

            // ── Itens por bloco ───────────────────────────────────────────
            relatorio.blocos.forEach { bloco ->
                quebrarSePreciso(30f)
                tela.drawText(bloco.nome, MARGEM, y, secao)
                // Itens extras não entram na nota geral: o bloco diz isso em vez
                // de mostrar um percentual que parece somar com os outros.
                if (bloco.extra) {
                    tela.drawText("fora da nota", LARGURA - MARGEM - 52f, y, miudo)
                } else {
                    tela.drawText(
                        "${bloco.score.percentual}%",
                        LARGURA - MARGEM - 26f, y, secao
                    )
                }
                y += 14f

                bloco.itens.forEach { linha ->
                    quebrarSePreciso(16f)
                    val marca = when (linha.resposta) {
                        RespostaDeItem.CONFORME -> "C"
                        RespostaDeItem.NAO_CONFORME -> "NC"
                        RespostaDeItem.NAO_SE_APLICA -> "N/A"
                        RespostaDeItem.REGISTRADO -> "REG"
                        null -> "—"
                    }
                    val cor = when (linha.resposta) {
                        RespostaDeItem.NAO_CONFORME -> VERMELHO
                        RespostaDeItem.CONFORME -> VERDE
                        else -> TINTA3
                    }
                    tela.drawText(marca, MARGEM, y, Paint(miudo).apply { color = cor })
                    tela.drawText(linha.titulo, MARGEM + 26f, y, corpo)
                    // Valor medido ou escolhido, com a faixa aceita: `4,5 °C · faixa 0 a 5 °C`.
                    val leitura = listOfNotNull(linha.valor?.take(90), linha.faixa?.let { "faixa $it" }).joinToString(" · ")
                    if (leitura.isNotEmpty()) {
                        y += 10f
                        quebrarSePreciso(12f)
                        tela.drawText(leitura, MARGEM + 26f, y, miudo)
                    }
                    linha.comentario?.let {
                        y += 10f
                        quebrarSePreciso(12f)
                        tela.drawText(it, MARGEM + 26f, y, miudo)
                    }
                    y += 13f
                }
                y += 8f
            }

            // ── Assinatura ────────────────────────────────────────────────
            relatorio.assinatura?.let { assinatura ->
                quebrarSePreciso(110f)
                tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua)
                y += 18f
                tela.drawText("Recebimento do relatório", MARGEM, y, secao)
                y += 16f

                assinatura.tracadoPng?.let { bytes ->
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.let { imagem ->
                        val largura = 180f
                        val altura = largura * imagem.height / imagem.width
                        tela.drawBitmap(
                            imagem,
                            null,
                            android.graphics.RectF(MARGEM, y, MARGEM + largura, y + altura),
                            null
                        )
                        y += altura + 6f
                        imagem.recycle()
                    }
                }

                tela.drawLine(MARGEM, y, MARGEM + 180f, y, regua)
                y += 12f
                tela.drawText(
                    listOfNotNull(assinatura.nomeDeQuemRecebeu, assinatura.cargo).joinToString(" · "),
                    MARGEM, y, corpo
                )
                y += 11f
                val coletada = assinatura.coletadaEm.atZone(fuso)
                tela.drawText(
                    "Assinado em %02d/%02d/%04d às %02d:%02d".format(
                        coletada.dayOfMonth, coletada.monthValue, coletada.year,
                        coletada.hour, coletada.minute
                    ),
                    MARGEM, y, miudo
                )
                y += 18f
            }

            quebrarSePreciso(40f)
            tela.drawText(
                "A Bopra organiza, registra e evidencia as informações exigidas pela legislação sanitária.",
                MARGEM, y, miudo
            )
            y += 10f
            tela.drawText(
                "A responsabilidade técnica pelas decisões e pela operação permanece do profissional habilitado.",
                MARGEM, y, miudo
            )

            rodape(tela, numeroDaPagina)
            documento.finishPage(pagina)

            val arquivo = File(pastaDeRelatorios(), "visita-${java.util.UUID.randomUUID()}.pdf")
            val atomico = android.util.AtomicFile(arquivo)
            var saida: FileOutputStream? = null
            try {
                saida = atomico.startWrite()
                documento.writeTo(saida)
                atomico.finishWrite(saida)
            } catch (erro: Throwable) {
                atomico.failWrite(saida)
                throw erro
            } finally {
                documento.close()
            }
            arquivo
        }

    /** Gera o dossiê completo a partir dos registros locais incluídos no recorte. */
    suspend fun gerar(dossie: DossieExportavel, fuso: ZoneId = ZoneId.systemDefault()): File =
        withContext(Dispatchers.IO) {
            val documento = PdfDocument()
            var numeroDaPagina = 1
            var pagina = documento.startPage(PdfDocument.PageInfo.Builder(LARGURA, ALTURA, 1).create())
            var tela = pagina.canvas
            var y = MARGEM

            fun novaPagina() {
                if (numeroDaPagina > 0) {
                    rodape(tela, numeroDaPagina)
                    documento.finishPage(pagina)
                }
                numeroDaPagina++
                pagina = documento.startPage(
                    PdfDocument.PageInfo.Builder(LARGURA, ALTURA, numeroDaPagina).create()
                )
                tela = pagina.canvas
                y = MARGEM
                if (numeroDaPagina > 1) {
                    tela.drawText("Dossiê de registros · ${dossie.resumo.nomeDaUnidade}", MARGEM, y + 13f, secao)
                    y += 25f
                }
            }

            fun garantir(altura: Float) {
                if (y + altura > ALTURA - MARGEM - 24f) novaPagina()
            }

            fun texto(textoLinha: String, tinta: Paint = corpo, recuo: Float = 0f, altura: Float = 11f) {
                val largura = LARGURA - 2 * MARGEM - recuo
                quebrarTexto(textoLinha, largura, tinta).forEach { linha ->
                    garantir(altura)
                    tela.drawText(linha, MARGEM + recuo, y, tinta)
                    y += altura
                }
            }

            fun tituloSecao(rotulo: String) {
                garantir(30f)
                y += 8f
                tela.drawText(rotulo, MARGEM, y, secao)
                y += 7f
                tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua)
                y += 13f
            }

            try {
                tela.drawText("Dossiê de registros da unidade", MARGEM, y + 17f, titulo)
                y += 32f
                texto(dossie.resumo.nomeDaUnidade, secao, altura = 14f)
                texto(
                    "Período: ${dossie.resumo.de.format(DATA)} a ${dossie.resumo.ate.format(DATA)} · " +
                        "gerado em ${dossie.resumo.geradoEm.atZone(fuso).format(DATA_HORA)}",
                    subtitulo,
                    altura = 13f
                )
                texto("Gerado por: ${dossie.resumo.geradoPor}", subtitulo, altura = 13f)
                texto("${dossie.resumo.totalDeRegistros} registros incluídos · ${dossie.resumo.trilha.size} eventos na trilha", subtitulo, altura = 13f)
                y += 8f
                texto(
                    "Este documento reúne dados locais disponíveis neste aparelho para o período indicado. " +
                        "Ausência de registro significa que não foi encontrado registro local correspondente.",
                    miudo,
                    altura = 10f
                )

                tituloSecao("Alertas calculados a partir dos registros")
                dossie.alertas.forEach { alerta ->
                    val corAlerta = when (alerta.nivel) {
                        NivelDeAlertaDoDossie.CRITICO -> VERMELHO
                        NivelDeAlertaDoDossie.ATENCAO -> 0xFF8A5A00.toInt()
                        NivelDeAlertaDoDossie.INFORMATIVO -> VERDE
                    }
                    garantir(25f)
                    tela.drawRect(MARGEM, y - 8f, MARGEM + 3f, y + 10f, Paint().apply { color = corAlerta })
                    texto(alerta.titulo, secao, recuo = 10f, altura = 12f)
                    texto(alerta.detalhe, corpo, recuo = 10f)
                    y += 3f
                }

                dossie.secoes.forEach { secaoDossie ->
                    tituloSecao("${secaoDossie.nome} · ${secaoDossie.quantidade}")
                    if (secaoDossie.itens.isEmpty()) {
                        texto("Nenhum registro local encontrado para esta seção no recorte.", subtitulo)
                    } else {
                        secaoDossie.itens.forEach { item ->
                            garantir(24f)
                            texto(item.titulo, secao, altura = 12f)
                            item.detalhes.forEach { detalhe -> texto(detalhe, corpo, recuo = 9f) }
                            y += 4f
                        }
                    }
                }

                tituloSecao("Evidências anexadas")
                if (dossie.evidencias.isEmpty()) {
                    texto("Nenhuma evidência anexada foi encontrada nos registros consultados.", subtitulo)
                }
                dossie.evidencias.forEach { evidencia ->
                    val caminho = evidencia.caminhoLocal?.takeIf { File(it).isFile }
                    if (caminho == null) {
                        texto("${evidencia.titulo}: arquivo não disponível localmente; não foi incluído no PDF.", corpo)
                    } else {
                        texto(evidencia.titulo, secao)
                        // Decode novamente em resolução limitada para não manter imagens grandes na memória.
                        val imagem = runCatching {
                            val dimensoes = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                            BitmapFactory.decodeFile(caminho, dimensoes)
                            val maior = maxOf(dimensoes.outWidth, dimensoes.outHeight)
                            val amostra = Integer.highestOneBit((maior / 900).coerceAtLeast(1))
                            BitmapFactory.decodeFile(caminho, BitmapFactory.Options().apply { inSampleSize = amostra })
                        }.getOrNull()
                        if (imagem == null) {
                            texto("Arquivo existente, mas não foi possível decodificar como imagem; ele não foi embutido.", miudo)
                        } else {
                            val maxLargura = LARGURA - 2 * MARGEM
                            val maxAltura = 230f
                            val escala = minOf(maxLargura / imagem.width, maxAltura / imagem.height)
                            val largura = imagem.width * escala
                            val altura = imagem.height * escala
                            garantir(altura + 12f)
                            tela.drawBitmap(
                                imagem,
                                null,
                                android.graphics.RectF(MARGEM, y, MARGEM + largura, y + altura),
                                null
                            )
                            y += altura + 10f
                            imagem.recycle()
                        }
                    }
                }

                garantir(34f)
                texto("Fim do dossiê · ${dossie.resumo.nomeDaUnidade}", miudo)
                rodape(tela, numeroDaPagina)
                documento.finishPage(pagina)

                val arquivo = File(
                    pastaDeRelatorios(),
                    "dossie-${dossie.resumo.unidadeId.valor}-${System.currentTimeMillis()}.pdf"
                )
                FileOutputStream(arquivo).use { documento.writeTo(it) }
                arquivo
            } finally {
                documento.close()
            }
        }

    /** URI compartilhável do relatório, para o cliente receber por qualquer aplicativo. */
    fun uriDe(arquivo: File) = FileProvider.getUriForFile(
        contexto,
        "${contexto.packageName}.arquivos",
        arquivo
    )

    fun pastaDeRelatorios(): File =
        File(contexto.filesDir, "relatorios").apply { if (!exists()) mkdirs() }

    private fun novaPagina(documento: PdfDocument, numero: Int) = documento.startPage(
        PdfDocument.PageInfo.Builder(LARGURA, ALTURA, numero).create()
    )

    private fun rodape(tela: Canvas, numero: Int) {
        tela.drawLine(MARGEM, ALTURA - MARGEM - 14f, LARGURA - MARGEM, ALTURA - MARGEM - 14f, regua)
        tela.drawText("Bopra", MARGEM, ALTURA - MARGEM, miudo)
        val paginaTexto = "Página $numero"
        tela.drawText(
            paginaTexto,
            LARGURA - MARGEM - miudo.measureText(paginaTexto),
            ALTURA - MARGEM,
            miudo
        )
    }

    /** Quebra por medida real da fonte, não por contagem de caracteres. */
    private fun quebrarTexto(texto: String, largura: Float, tinta: Paint): List<String> {
        val palavras = texto.split(" ")
        val linhas = mutableListOf<String>()
        var atual = StringBuilder()
        palavras.forEach { palavra ->
            val candidato = if (atual.isEmpty()) palavra else "$atual $palavra"
            if (tinta.measureText(candidato) <= largura) {
                atual = StringBuilder(candidato)
            } else {
                if (atual.isNotEmpty()) linhas += atual.toString()
                atual = StringBuilder(palavra)
            }
        }
        if (atual.isNotEmpty()) linhas += atual.toString()
        return linhas.ifEmpty { listOf(texto) }
    }

}
