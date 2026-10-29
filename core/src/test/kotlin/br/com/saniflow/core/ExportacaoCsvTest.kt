package br.com.saniflow.core

import br.com.saniflow.core.relatorio.AreaDaExportacao
import br.com.saniflow.core.relatorio.PacoteDeExportacao
import br.com.saniflow.core.relatorio.PlanilhaCsv
import br.com.saniflow.core.relatorio.RotulosDaExportacao
import java.io.ByteArrayInputStream
import java.time.Instant
import java.time.LocalDate
import java.util.zip.ZipInputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Regras da exportação CSV (docs/plano-ondas-1-4.md, item 4). Os casos vêm de
 * `exportacao-csv-casos.json`, o mesmo arquivo que o teste do portal lê.
 */
class ExportacaoCsvTest {

    @Suppress("UNCHECKED_CAST")
    private val casos: Map<String, Any?> by lazy {
        Json(checkNotNull(javaClass.getResource("/exportacao-csv-casos.json")).readText()).valor() as Map<String, Any?>
    }

    @Suppress("UNCHECKED_CAST")
    private fun lista(nome: String) = casos[nome] as List<Map<String, Any?>>

    @Test
    fun `celula segue os casos compartilhados com o portal`() {
        val celulas = lista("celulas")
        assertEquals(15, celulas.size)
        for (caso in celulas) assertEquals(caso["saida"], PlanilhaCsv.celula(caso["entrada"] as String), "entrada ${caso["entrada"]}")
    }

    @Test
    fun `numero usa virgula decimal e arredonda como o portal`() {
        for (caso in lista("numeros")) {
            val valor = (caso["valor"] as Number).toDouble()
            val casas = (caso["casas"] as Number).toInt()
            assertEquals(caso["saida"], PlanilhaCsv.numero(valor, casas), "valor $valor com $casas casas")
        }
        assertEquals("", PlanilhaCsv.numero(null))
        assertEquals("", PlanilhaCsv.numero(Double.NaN))
    }

    @Test
    fun `data e hora saem no horario de Brasilia`() {
        for (caso in lista("datas")) {
            assertEquals(caso["saida"], PlanilhaCsv.dataHora(Instant.ofEpochMilli((caso["millis"] as Number).toLong())))
        }
        assertEquals("", PlanilhaCsv.dataHora(null as Instant?))
        assertEquals("05/03/2026", PlanilhaCsv.data(LocalDate.of(2026, 3, 5)))
    }

    @Test
    fun `situacao do lote e do documento igual a do servidor`() {
        for (caso in lista("lotes")) {
            val vence = (caso["vence"] as String).takeIf(String::isNotEmpty)?.let(LocalDate::parse)
            assertEquals(caso["saida"], RotulosDaExportacao.situacaoDoLote(caso["baixado"] as Boolean, vence, LocalDate.parse(caso["hoje"] as String)))
        }
        for (caso in lista("documentos")) {
            val vence = (caso["vence"] as String).takeIf(String::isNotEmpty)?.let(LocalDate::parse)
            assertEquals(caso["saida"], RotulosDaExportacao.situacaoDoDocumento(vence, LocalDate.parse(caso["hoje"] as String), caso["substituido"] as Boolean))
        }
    }

    @Test
    fun `colunas de cada area iguais as do portal`() {
        @Suppress("UNCHECKED_CAST")
        val colunas = casos["colunas"] as Map<String, List<String>>
        val porArea = mapOf(
            "temperaturas" to AreaDaExportacao.TEMPERATURAS, "resfriamentos" to AreaDaExportacao.RESFRIAMENTOS,
            "lotes" to AreaDaExportacao.LOTES, "visitas" to AreaDaExportacao.VISITAS,
            "naoConformidades" to AreaDaExportacao.NAO_CONFORMIDADES, "documentos" to AreaDaExportacao.DOCUMENTOS,
            "agenda" to AreaDaExportacao.AGENDA
        )
        assertEquals(porArea.keys, colunas.keys)
        for ((nome, area) in porArea) assertEquals(colunas[nome], area.colunas, nome)
        assertTrue(AreaDaExportacao.NAO_CONFORMIDADES.colunas.containsAll(AreaDaExportacao.COLUNAS_DA_ACAO))
    }

    @Test
    fun `arquivo tem BOM, cabecalho, ponto e virgula e CRLF`() {
        val texto = PlanilhaCsv.arquivo(listOf("Registro", "Leitura (°C)"), listOf(listOf("abc", PlanilhaCsv.numero(-18.5)), listOf(null, "=1")))
        assertEquals("﻿\"Registro\";\"Leitura (°C)\"\r\n\"abc\";\"-18,5\"\r\n\"\";\"'=1\"\r\n", texto)
    }

    @Test
    fun `rotulos dos codigos gravados`() {
        assertEquals("Concluído", RotulosDaExportacao.situacaoDaVisita("ENCERRADA"))
        assertEquals("Pendente", RotulosDaExportacao.situacaoDaVisita("RASCUNHO"))
        assertEquals("Em verificação", RotulosDaExportacao.situacaoDaNaoConformidade("EM_VERIFICACAO", false))
        assertEquals("Concluída", RotulosDaExportacao.situacaoDaNaoConformidade(null, true))
        assertEquals("Pendente", RotulosDaExportacao.situacaoDaNaoConformidade(null, false))
        assertEquals("Média", RotulosDaExportacao.gravidade("MEDIA"))
        assertEquals("Fora da faixa", RotulosDaExportacao.resultadoDaTemperatura(false))
        assertEquals("Descarte por avaria", RotulosDaExportacao.motivoDaBaixa("DESCARTE_AVARIA"))
        assertTrue(RotulosDaExportacao.contaComoPerda("DESCARTE_TEMPERATURA"))
        assertEquals("", RotulosDaExportacao.motivoDaBaixa(null))
        assertEquals("Reinspeção", RotulosDaExportacao.tipoDeCompromisso("REINSPECAO"))
        assertEquals("Confirmada", RotulosDaExportacao.situacaoDoCompromisso("CONFIRMADA"))
    }

    @Test
    fun `pacote zip guarda cada arquivo inteiro com o nome em UTF-8`() {
        val csv = PlanilhaCsv.arquivo(AreaDaExportacao.AGENDA.colunas, emptyList()).toByteArray()
        val leia = PacoteDeExportacao.leiaMe("Consultoria", "Cozinha Central", "01/10/2026 a 28/10/2026", Instant.ofEpochMilli(1793230200000),
            "Ana", listOf(AreaDaExportacao.AGENDA to 0), demonstracao = true).toByteArray()
        val zip = PacoteDeExportacao.zip(listOf("agenda.csv" to csv, "LEIA-ME.txt" to leia))
        val lidos = mutableMapOf<String, ByteArray>()
        ZipInputStream(ByteArrayInputStream(zip), Charsets.UTF_8).use { entrada ->
            while (true) { val item = entrada.nextEntry ?: break; lidos[item.name] = entrada.readBytes() }
        }
        assertEquals(setOf("agenda.csv", "LEIA-ME.txt"), lidos.keys)
        assertTrue(csv.contentEquals(lidos.getValue("agenda.csv")))
        val texto = lidos.getValue("LEIA-ME.txt").toString(Charsets.UTF_8)
        assertTrue("DADOS ILUSTRATIVOS DA DEMONSTRAÇÃO" in texto)
        assertTrue("- agenda.csv: Agenda, 0 registros" in texto)
        assertTrue("Gerado em: 28/10/2026 20:30 por Ana" in texto)
    }

    /** JSON mínimo, só para ler o arquivo de casos (o núcleo não tem biblioteca de JSON). */
    private class Json(private val texto: String) {
        private var i = 0
        fun valor(): Any? {
            espacos()
            return when (val c = texto[i]) {
                '{' -> objeto()
                '[' -> lista()
                '"' -> string()
                't' -> { i += 4; true }
                'f' -> { i += 5; false }
                'n' -> { i += 4; null }
                else -> if (c == '-' || c.isDigit()) numero() else error("JSON inesperado em $i")
            }
        }
        private fun espacos() { while (i < texto.length && texto[i].isWhitespace()) i++ }
        private fun objeto(): Map<String, Any?> {
            val mapa = linkedMapOf<String, Any?>(); i++
            while (true) {
                espacos(); if (texto[i] == '}') { i++; return mapa }
                val chave = string(); espacos(); i++ // ':'
                mapa[chave] = valor(); espacos()
                if (texto[i] == ',') i++
            }
        }
        private fun lista(): List<Any?> {
            val itens = mutableListOf<Any?>(); i++
            while (true) {
                espacos(); if (texto[i] == ']') { i++; return itens }
                itens += valor(); espacos()
                if (texto[i] == ',') i++
            }
        }
        private fun string(): String {
            val sb = StringBuilder(); i++
            while (texto[i] != '"') {
                if (texto[i] == '\\') {
                    i++
                    when (val e = texto[i]) {
                        'n' -> sb.append('\n'); 't' -> sb.append('\t'); 'r' -> sb.append('\r')
                        'u' -> { sb.append(texto.substring(i + 1, i + 5).toInt(16).toChar()); i += 4 }
                        else -> sb.append(e)
                    }
                } else sb.append(texto[i])
                i++
            }
            i++
            return sb.toString()
        }
        private fun numero(): Number {
            val inicio = i
            while (i < texto.length && (texto[i] == '-' || texto[i] == '.' || texto[i].isDigit() || texto[i] == 'e' || texto[i] == 'E' || texto[i] == '+')) i++
            val bruto = texto.substring(inicio, i)
            return if ('.' in bruto || 'e' in bruto || 'E' in bruto) bruto.toDouble() else bruto.toLong()
        }
    }
}
