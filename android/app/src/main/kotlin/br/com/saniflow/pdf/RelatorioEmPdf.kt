package br.com.saniflow.pdf

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import androidx.core.content.FileProvider
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.relatorio.Acao5W2H
import br.com.saniflow.core.relatorio.IdentidadeDoRelatorio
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
            val consultoria = consultoria()
            val documento = PdfDocument()
            var pagina = novaPagina(documento, 1)
            var tela = pagina.canvas
            var y = MARGEM
            var numeroDaPagina = 1

            fun quebrarSePreciso(alturaNecessaria: Float) {
                if (y + alturaNecessaria <= ALTURA - MARGEM - 24f) return
                rodape(tela, numeroDaPagina, consultoria)
                documento.finishPage(pagina)
                numeroDaPagina++
                pagina = novaPagina(documento, numeroDaPagina)
                tela = pagina.canvas
                y = MARGEM
            }

            // ── Cabeçalho ─────────────────────────────────────────────────
            y = faixaDaConsultoria(tela, y, consultoria)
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
                color = if (relatorio.score.percentual >= 85 && !relatorio.score.reprovadaPorItemCritico) VERDE else VERMELHO
            }
            tela.drawText("${relatorio.score.percentual}%", MARGEM, y + 26f, scorePaint)
            tela.drawText(if (relatorio.score.ponderado) "Conformidade, com peso por item" else "Conformidade", MARGEM + 92f, y + 12f, corpo)
            tela.drawText(relatorio.variacao(), MARGEM + 92f, y + 24f, subtitulo)
            tela.drawText(
                "${relatorio.score.conformes} conformes · ${relatorio.score.naoConformes} não conformes · " +
                    "${relatorio.score.naoSeAplica} N/A" +
                    if (relatorio.score.registrados > 0) " · ${relatorio.score.registrados} registros" else "",
                MARGEM + 92f, y + 36f, miudo
            )
            y += 52f
            // Item crítico não conforme reprova a visita, qualquer que seja o percentual.
            relatorio.score.motivoDaReprovacao()?.let { motivo ->
                val alerta = Paint(corpo).apply { color = VERMELHO; isFakeBoldText = true }
                quebrarTexto("$motivo. A visita fica na faixa Crítica, qualquer que seja o percentual.", LARGURA - 2 * MARGEM, alerta).forEach {
                    tela.drawText(it, MARGEM, y, alerta)
                    y += 12f
                }
                y += 4f
            }
            tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua)
            y += 18f

            // ── Não conformidades ─────────────────────────────────────────
            if (relatorio.naoConformidadesAbertas.isNotEmpty()) {
                tela.drawText("Não conformidades e plano de ação", MARGEM, y, secao)
                y += 16f

                relatorio.porGravidade().forEach { (gravidade, itens) ->
                    itens.forEach { apontamento ->
                        // Plano 5W2H (G17): o que foi preenchido além de quem e quando, já na linha de baixo.
                        val plano = Acao5W2H.resumo(apontamento).filter { it.rotulo != "Quem" && it.rotulo != "Quando" }
                            .flatMap { campo -> quebrarTexto("${campo.rotulo}: ${campo.valor}", LARGURA - 2 * MARGEM - 14f, miudo) }
                        quebrarSePreciso(46f + plano.size * 10f)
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
                        plano.forEach { linha ->
                            linhaY += 10f
                            tela.drawText(linha, MARGEM + 10f, linhaY, miudo)
                        }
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
                    tela.drawText(if (linha.critico) "${linha.titulo} (item crítico)" else linha.titulo, MARGEM + 26f, y, corpo)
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

            rodape(tela, numeroDaPagina, consultoria)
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
            val consultoria = consultoria()
            val documento = PdfDocument()
            var numeroDaPagina = 1
            var pagina = documento.startPage(PdfDocument.PageInfo.Builder(LARGURA, ALTURA, 1).create())
            var tela = pagina.canvas
            var y = MARGEM

            fun novaPagina() {
                if (numeroDaPagina > 0) {
                    rodape(tela, numeroDaPagina, consultoria)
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
                y = faixaDaConsultoria(tela, y, consultoria)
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
                rodape(tela, numeroDaPagina, consultoria)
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

    // ── Plano APPCC (item 16): a proposta, com a faixa da consultoria e o bloco da RT pendente ──

    /**
     * Plano APPCC da unidade, como o portal emite: PCC em resumo, fluxos, cada
     * etapa com perigo, controle, limite, monitoramento, ação e registro, e o
     * bloco de assinatura da RT "Pendente de validação". O app não valida: a
     * validação e o PDF assinado ficam em Documentos, pelo portal.
     */
    suspend fun gerar(plano: br.com.saniflow.core.appcc.PlanoAppcc, emitidoPor: String): File =
        withContext(Dispatchers.IO) {
            val consultoria = consultoria()
            val documento = PdfDocument()
            var numeroDaPagina = 1
            var pagina = documento.startPage(PdfDocument.PageInfo.Builder(LARGURA, ALTURA, 1).create())
            var tela = pagina.canvas
            var y = MARGEM

            fun novaPagina() {
                rodape(tela, numeroDaPagina, consultoria)
                documento.finishPage(pagina)
                numeroDaPagina++
                pagina = documento.startPage(PdfDocument.PageInfo.Builder(LARGURA, ALTURA, numeroDaPagina).create())
                tela = pagina.canvas
                y = MARGEM
                tela.drawText(cortar("Plano APPCC · ${plano.unidade.nome}", LARGURA - 2 * MARGEM, secao), MARGEM, y + 13f, secao)
                y += 25f
            }

            fun garantir(altura: Float) {
                if (y + altura > ALTURA - MARGEM - 24f) novaPagina()
            }

            fun texto(textoLinha: String, tinta: Paint = corpo, recuo: Float = 0f, altura: Float = 11f) {
                quebrarTexto(textoLinha, LARGURA - 2 * MARGEM - recuo, tinta).forEach { linha ->
                    garantir(altura)
                    tela.drawText(linha, MARGEM + recuo, y, tinta)
                    y += altura
                }
            }

            fun campo(rotulo: String, valor: String) {
                garantir(22f)
                texto(rotulo, secao, altura = 12f)
                texto(valor, corpo, recuo = 9f)
                y += 3f
            }

            fun tituloSecao(rotulo: String) {
                garantir(34f)
                y += 8f
                tela.drawText(cortar(rotulo, LARGURA - 2 * MARGEM, secao), MARGEM, y, secao)
                y += 7f
                tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua)
                y += 13f
            }

            try {
                y = faixaDaConsultoria(tela, y, consultoria)
                tela.drawText(cortar("Plano APPCC · ${plano.unidade.nome}", LARGURA - 2 * MARGEM, titulo), MARGEM, y + 17f, titulo)
                y += 32f
                val data = br.com.saniflow.core.appcc.PlanoAppcc.dataBr(plano.data.toString())
                texto("Data do plano: $data · emitido por $emitidoPor${plano.unidade.uf?.let { " · UF $it" } ?: ""}", subtitulo, altura = 13f)
                plano.normaSp?.let { texto("Norma de SP: $it", subtitulo, altura = 13f) }
                texto("Situação: Pendente de validação · conferência do conteúdo ${plano.impressao}", subtitulo, altura = 13f)
                y += 6f
                texto(plano.avisos.first(), miudo, altura = 10f)

                tituloSecao("Pontos críticos de controle")
                if (plano.pccs.isEmpty()) texto("Nenhum PCC nas etapas deste plano.", subtitulo)
                plano.pccs.forEach { e ->
                    garantir(30f)
                    tela.drawRect(MARGEM, y - 8f, MARGEM + 3f, y + 10f, Paint().apply { color = VERDE })
                    texto("${e.numero} · ${e.nome}", secao, recuo = 10f, altura = 12f)
                    texto("Limite: " + e.limites.joinToString("; ") { "${it.valor} (${it.fonte}${it.aPartirDe?.let { d -> ", a partir de $d" } ?: ""})" }, corpo, recuo = 10f)
                    texto("Monitoramento: ${e.monitoramento.oque} ${e.monitoramento.frequencia}", corpo, recuo = 10f)
                    y += 3f
                }

                tituloSecao("Fluxos por família de preparação")
                if (plano.familias.isEmpty()) texto("Nenhuma preparação cadastrada: o plano traz só as etapas comuns à cozinha.", subtitulo)
                val nomeDaEtapa = plano.etapas.associate { it.id to (it.nome + (it.numero?.let { n -> " ($n)" } ?: "")) }
                plano.familias.forEach { f ->
                    campo(f.nome, "${f.produtos.joinToString(", ")}: ${f.fluxo.joinToString(" -> ") { nomeDaEtapa[it] ?: it }}")
                }

                plano.etapas.forEach { e ->
                    tituloSecao("${e.classificacao} · ${e.nome}")
                    texto(if (e.produtos.isEmpty()) "Etapa comum à cozinha." else "Preparações: ${e.produtos.joinToString(", ")}.", subtitulo, altura = 12f)
                    campo("Perigos", e.perigos.joinToString(" | ") { "${it.rotuloDoTipo}: ${it.descricao}" })
                    campo("Medida de controle", e.medidaDeControle)
                    campo("Classificação", "${e.decisao.respostas} ${e.decisao.porque}")
                    campo("Limite crítico", e.limites.joinToString(" | ") { "${it.valor}: ${it.descricao} (${it.fonte}${it.aPartirDe?.let { d -> ", a partir de $d" } ?: ""})" }
                        .ifEmpty { "Sem limite numérico na norma: a RT define." })
                    campo("Monitoramento", "O quê: ${e.monitoramento.oque} Como: ${e.monitoramento.como} Frequência: ${e.monitoramento.frequencia} " +
                        "Quem: ${e.monitoramento.responsavel} No Bopra: ${e.monitoramento.noBopra}")
                    campo("Ação corretiva", e.acaoCorretiva)
                    campo("Verificação", e.verificacao)
                    campo("Registro", e.registro)
                    if (e.aConfirmar.isNotEmpty()) campo("A conferir", e.aConfirmar.joinToString(" "))
                }

                tituloSecao("Pendências do cadastro")
                if (plano.pendencias.isEmpty()) texto("Nenhuma pendência no cadastro.", subtitulo)
                plano.pendencias.forEach { p -> texto("${if (p.tipo == "dado") "Falta no cadastro" else "RT confere"}: ${p.texto}", corpo); y += 2f }

                tituloSecao("Registros, revisão e fontes")
                texto(plano.registrosGerais)
                texto(plano.revisao)
                plano.avisos.drop(1).forEach { texto(it, miudo, altura = 10f) }
                plano.fontes.forEach { texto("${it.rotulo}: ${it.url}", miudo, altura = 10f) }

                tituloSecao("Validação da responsável técnica")
                texto("Declaro que conferi no local o fluxograma, os perigos, os pontos críticos, os limites e as ações corretivas deste plano.", corpo)
                garantir(70f)
                y += 4f
                texto("Situação: Pendente de validação", Paint(secao).apply { color = VERMELHO }, altura = 14f)
                listOf("Responsável técnica", "Registro profissional", "Data", "Assinatura").forEach { rotulo ->
                    garantir(20f)
                    tela.drawText("$rotulo:", MARGEM, y + 8f, corpo)
                    tela.drawLine(MARGEM + 110f, y + 10f, LARGURA - MARGEM, y + 10f, regua)
                    y += 20f
                }

                rodape(tela, numeroDaPagina, consultoria)
                documento.finishPage(pagina)
                val arquivo = File(pastaDeRelatorios(), "plano-appcc-${plano.unidade.id}-${plano.data}.pdf")
                FileOutputStream(arquivo).use { documento.writeTo(it) }
                arquivo
            } finally {
                documento.close()
            }
        }

    // ── Manual de Boas Práticas e POPs (G3): a proposta, um documento por página nova ──

    /**
     * Manual e os 4 POPs da unidade, como o portal emite, com o bloco de
     * aprovação "Pendente de validação" em cada um. O app não valida: o texto
     * da RT, a assinatura e o PDF assinado ficam em Documentos, pelo portal.
     */
    suspend fun gerar(manual: br.com.saniflow.core.boaspraticas.ManualDeBoasPraticas, emitidoPor: String): File =
        withContext(Dispatchers.IO) {
            val consultoria = consultoria()
            val documento = PdfDocument()
            var numeroDaPagina = 0
            var pagina: PdfDocument.Page? = null
            var tela = Canvas()
            var y = MARGEM
            var tituloAtual = ""

            fun novaPagina(repetirTitulo: Boolean) {
                pagina?.let { rodape(tela, numeroDaPagina, consultoria); documento.finishPage(it) }
                numeroDaPagina++
                val nova = documento.startPage(PdfDocument.PageInfo.Builder(LARGURA, ALTURA, numeroDaPagina).create())
                pagina = nova
                tela = nova.canvas
                y = MARGEM
                if (repetirTitulo) {
                    tela.drawText(cortar("$tituloAtual · ${manual.unidade.nome}", LARGURA - 2 * MARGEM, secao), MARGEM, y + 13f, secao)
                    y += 25f
                }
            }

            fun garantir(altura: Float) {
                if (y + altura > ALTURA - MARGEM - 24f) novaPagina(repetirTitulo = true)
            }

            fun texto(textoLinha: String, tinta: Paint = corpo, recuo: Float = 0f, altura: Float = 11f) {
                quebrarTexto(textoLinha, LARGURA - 2 * MARGEM - recuo, tinta).forEach { linha ->
                    garantir(altura)
                    tela.drawText(linha, MARGEM + recuo, y, tinta)
                    y += altura
                }
            }

            fun tituloSecao(rotulo: String) {
                garantir(34f)
                y += 8f
                tela.drawText(cortar(rotulo, LARGURA - 2 * MARGEM, secao), MARGEM, y, secao)
                y += 7f
                tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua)
                y += 13f
            }

            try {
                val data = br.com.saniflow.core.appcc.PlanoAppcc.dataBr(manual.data.toString())
                val pendente = Paint(corpo).apply { color = VERMELHO }
                manual.documentos.forEach { doc ->
                    tituloAtual = doc.titulo
                    novaPagina(repetirTitulo = false)
                    y = faixaDaConsultoria(tela, y, consultoria)
                    quebrarTexto("${doc.titulo} · ${manual.unidade.nome}", LARGURA - 2 * MARGEM, titulo).forEach { linha ->
                        tela.drawText(linha, MARGEM, y + 17f, titulo); y += 24f
                    }
                    y += 8f
                    texto("Data: $data · emitido por $emitidoPor · ${doc.base}", subtitulo, altura = 13f)
                    manual.normaSp?.let { texto("Norma de SP: $it", subtitulo, altura = 13f) }
                    texto("Situação: Pendente de validação · conferência do conteúdo ${doc.impressao}", subtitulo, altura = 13f)
                    y += 6f
                    texto(manual.avisos.first(), miudo, altura = 10f)

                    doc.secoes.forEach { s ->
                        if (s.paragrafos.isEmpty() && s.tabela == null && s.complementos.isEmpty()) return@forEach
                        tituloSecao(s.titulo)
                        s.paragrafos.forEachIndexed { i, p -> texto(if (s.numerada) "${i + 1}. $p" else p); y += 3f }
                        s.tabela?.let { t ->
                            if (t.linhas.isEmpty()) texto(t.vazio, subtitulo)
                            t.linhas.forEach { linha -> texto(t.colunas.zip(linha).joinToString(" · ") { (c, v) -> "$c: $v" }, corpo, recuo = 9f); y += 2f }
                        }
                        s.complementos.forEach { c ->
                            texto(c.rotulo, secao, altura = 12f)
                            texto(c.valor ?: "A preencher pela responsável técnica, no portal.", if (c.valor == null) pendente else corpo, recuo = 9f)
                            y += 3f
                        }
                    }

                    val pendencias = manual.pendencias.filter { it.alvoTipo != "complemento" || it.alvoId == doc.id }
                    tituloSecao("Pendências na data da emissão")
                    if (pendencias.isEmpty()) texto("Nenhuma pendência.", subtitulo)
                    pendencias.forEach { p -> texto("${if (p.tipo == "dado") "Falta no cadastro" else "RT completa ou confere"}: ${p.texto}", corpo); y += 2f }

                    tituloSecao("Aprovação")
                    texto("Declaro que conferi no local o conteúdo deste documento e que ele corresponde às operações da unidade.", corpo)
                    garantir(90f)
                    y += 4f
                    texto("Situação: Pendente de validação", Paint(secao).apply { color = VERMELHO }, altura = 14f)
                    listOf("Responsável técnica", "Registro profissional", "Data", "Assinatura da RT", "Responsável pelo estabelecimento").forEach { rotulo ->
                        garantir(20f)
                        tela.drawText("$rotulo:", MARGEM, y + 8f, corpo)
                        tela.drawLine(MARGEM + 150f, y + 10f, LARGURA - MARGEM, y + 10f, regua)
                        y += 20f
                    }
                }
                tituloSecao("Fontes")
                manual.fontes.forEach { texto("${it.rotulo}: ${it.url}", miudo, altura = 10f) }

                pagina?.let { rodape(tela, numeroDaPagina, consultoria); documento.finishPage(it) }
                val arquivo = File(pastaDeRelatorios(), "manual-e-pops-${manual.unidade.id}-${manual.data}.pdf")
                FileOutputStream(arquivo).use { documento.writeTo(it) }
                arquivo
            } finally {
                documento.close()
            }
        }

    /**
     * Relatório de recolhimento (item 15): o quê, quais lotes, onde, quem
     * decidiu e quando, com a faixa da consultoria e o bloco de assinatura.
     */
    suspend fun gerar(recolhimento: RelatorioDeRecolhimento): File =
        withContext(Dispatchers.IO) {
            val consultoria = consultoria()
            val documento = PdfDocument()
            var numeroDaPagina = 1
            var pagina = documento.startPage(PdfDocument.PageInfo.Builder(LARGURA, ALTURA, 1).create())
            var tela = pagina.canvas
            var y = MARGEM

            fun novaPagina() {
                rodape(tela, numeroDaPagina, consultoria)
                documento.finishPage(pagina)
                numeroDaPagina++
                pagina = documento.startPage(PdfDocument.PageInfo.Builder(LARGURA, ALTURA, numeroDaPagina).create())
                tela = pagina.canvas
                y = MARGEM
                tela.drawText(cortar("Recolhimento ${recolhimento.referencia}", LARGURA - 2 * MARGEM, secao), MARGEM, y + 13f, secao)
                y += 25f
            }

            fun garantir(altura: Float) {
                if (y + altura > ALTURA - MARGEM - 24f) novaPagina()
            }

            fun texto(textoLinha: String, tinta: Paint = corpo, recuo: Float = 0f, altura: Float = 11f) {
                quebrarTexto(textoLinha, LARGURA - 2 * MARGEM - recuo, tinta).forEach { linha ->
                    garantir(altura)
                    tela.drawText(linha, MARGEM + recuo, y, tinta)
                    y += altura
                }
            }

            fun tituloSecao(rotulo: String) {
                garantir(34f)
                y += 8f
                tela.drawText(cortar(rotulo, LARGURA - 2 * MARGEM, secao), MARGEM, y, secao)
                y += 7f
                tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua)
                y += 13f
            }

            fun lote(a: br.com.saniflow.core.recall.LoteAtingido, extra: String? = null, tinta: Paint = corpo) {
                val l = a.lote
                texto("${l.codigo} · ${l.nomeDoProduto} · ${l.nomeDaUnidade}", Paint(secao).apply { color = tinta.color; textSize = 9.5f }, altura = 12f)
                texto("Produzido em ${l.manipuladoEm.format(DATA)} · validade ${l.venceEm.format(DATA)} · ficha ${a.fichas.joinToString(", ")}" +
                    (extra?.let { " · $it" } ?: ""), corpo, recuo = 9f)
                y += 3f
            }

            try {
                y = faixaDaConsultoria(tela, y, consultoria)
                tela.drawText("Relatório de recolhimento", MARGEM, y + 17f, titulo)
                y += 32f
                listOf(
                    "Referência" to recolhimento.referencia,
                    "Insumo" to recolhimento.insumo,
                    "Fornecedor" to (recolhimento.fornecedor ?: "Não informado"),
                    "Lote do fornecedor" to (recolhimento.loteDoFornecedor ?: "Não informado"),
                    "Produção considerada" to recolhimento.periodo,
                    "Decidido por" to listOfNotNull(recolhimento.decididoPor, recolhimento.registroProfissional).joinToString(" · "),
                    "Decidido em" to recolhimento.decididoEm,
                    "Motivo" to recolhimento.motivo
                ).forEach { (rotulo, valor) -> texto("$rotulo: $valor", subtitulo, altura = 13f) }

                tituloSecao("Lotes recolhidos (${recolhimento.recolhidos.size})")
                if (recolhimento.recolhidos.isEmpty()) texto("Nenhum lote recolhido.", subtitulo)
                recolhimento.recolhidos.forEach { lote(it) }

                tituloSecao("Unidades envolvidas")
                recolhimento.recolhidos.groupingBy { it.lote.nomeDaUnidade }.eachCount().forEach { (unidade, n) ->
                    texto("$unidade: ${if (n == 1) "1 lote" else "$n lotes"}", corpo)
                }

                if (recolhimento.falhas.isNotEmpty()) {
                    tituloSecao("Lotes não gravados")
                    texto("Estes lotes continuam sem baixa no aparelho: confira na unidade e registre de novo.", subtitulo)
                    recolhimento.falhas.forEach { (codigo, unidade, motivo) -> texto("$codigo · $unidade: $motivo", Paint(corpo).apply { color = VERMELHO }) }
                }
                if (recolhimento.naoMarcados.isNotEmpty()) {
                    tituloSecao("Lotes atingidos que ficaram fora do recolhimento")
                    recolhimento.naoMarcados.forEach { lote(it, "sem baixa", Paint(corpo).apply { color = VERMELHO }) }
                }
                if (recolhimento.foraDeUso.isNotEmpty()) {
                    tituloSecao("Lotes que já estavam fora de uso")
                    recolhimento.foraDeUso.forEach { lote(it, it.situacao.rotulo) }
                }

                tituloSecao("Decisão")
                texto("Declaro que os lotes listados foram retirados de uso e segregados até a destinação definida, e que as unidades foram avisadas.", corpo)
                garantir(60f)
                y += 30f
                tela.drawLine(MARGEM, y, MARGEM + 240f, y, Paint().apply { color = TINTA; strokeWidth = 0.8f })
                y += 13f
                tela.drawText(cortar(recolhimento.decididoPor, 240f, secao), MARGEM, y, secao)
                recolhimento.registroProfissional?.let { y += 12f; tela.drawText(it, MARGEM, y, corpo) }

                rodape(tela, numeroDaPagina, consultoria)
                documento.finishPage(pagina)
                val arquivo = File(pastaDeRelatorios(), "recolhimento-${recolhimento.referencia.lowercase()}.pdf")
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

    /** Identidade da consultoria (Configurações do portal), lida uma vez por documento. */
    private class Consultoria(val identidade: IdentidadeDoRelatorio, val logo: Bitmap?)

    private fun consultoria(): Consultoria? =
        (contexto.applicationContext as? br.com.saniflow.SaniflowApp)?.identidadeLocal?.ler()?.let { (identidade, bytes) ->
            Consultoria(identidade, bytes?.let { runCatching { BitmapFactory.decodeByteArray(it, 0, it.size) }.getOrNull() })
        }

    /**
     * Faixa do topo com o logo, o nome e o contato da consultoria. Devolve o y
     * logo abaixo da régua. Sem identidade, não desenha nada.
     */
    private fun faixaDaConsultoria(tela: Canvas, yInicial: Float, consultoria: Consultoria?): Float {
        consultoria ?: return yInicial
        var x = MARGEM
        consultoria.logo?.let { logo ->
            val escala = minOf(30f / logo.height, 110f / logo.width)
            val largura = logo.width * escala
            val altura = logo.height * escala
            val topo = yInicial + (30f - altura) / 2
            tela.drawBitmap(logo, null, RectF(x, topo, x + largura, topo + altura), Paint(Paint.FILTER_BITMAP_FLAG))
            x += largura + 10f
        }
        val disponivel = LARGURA - MARGEM - x
        tela.drawText(cortar(consultoria.identidade.nomeDeExibicao, disponivel, secao), x, yInicial + 13f, secao)
        val linha = consultoria.identidade.linhaDeContato
        if (linha.isNotEmpty()) tela.drawText(cortar(linha, disponivel, miudo), x, yInicial + 26f, miudo)
        val y = yInicial + 38f
        tela.drawLine(MARGEM, y, LARGURA - MARGEM, y, regua)
        return y + 18f
    }

    /** Uma linha só: o que não couber vira reticências, sem invadir a margem. */
    private fun cortar(texto: String, largura: Float, tinta: Paint): String {
        if (tinta.measureText(texto) <= largura) return texto
        var fim = texto.length
        while (fim > 0 && tinta.measureText(texto.substring(0, fim) + "…") > largura) fim--
        return texto.substring(0, fim).trimEnd() + "…"
    }

    private fun rodape(tela: Canvas, numero: Int, consultoria: Consultoria?) {
        tela.drawLine(MARGEM, ALTURA - MARGEM - 14f, LARGURA - MARGEM, ALTURA - MARGEM - 14f, regua)
        val (esquerda, direita) = consultoria?.identidade?.rodapeDaPagina(numero) ?: ("Bopra" to "Página $numero")
        tela.drawText(cortar(esquerda, LARGURA - 2 * MARGEM - miudo.measureText(direita) - 16f, miudo), MARGEM, ALTURA - MARGEM, miudo)
        val paginaTexto = direita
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
