package br.com.saniflow.core

import br.com.saniflow.core.etiqueta.BlocoDeEtiqueta
import br.com.saniflow.core.etiqueta.ConferenciaDeEtiqueta
import br.com.saniflow.core.etiqueta.Dialeto
import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.etiqueta.LayoutDeEtiqueta
import br.com.saniflow.core.etiqueta.LayoutPadrao
import br.com.saniflow.core.etiqueta.ModeloDeImpressora
import br.com.saniflow.core.etiqueta.NormasDaEtiqueta
import br.com.saniflow.core.etiqueta.PrazoDaEtiqueta
import br.com.saniflow.core.etiqueta.Renderizador
import br.com.saniflow.core.etiqueta.RenderizadorCpcl
import br.com.saniflow.core.etiqueta.RenderizadorEpl
import br.com.saniflow.core.etiqueta.TextoDeImpressora
import br.com.saniflow.core.lote.FaixaDeSequencial
import br.com.saniflow.core.lote.GeradorDeLote
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class EtiquetaTest {

    private val etiqueta = EtiquetaDeManipulado(
        loteId = Id("lote-1"),
        nomeDaUnidade = "Vila Nova",
        nomeDoProduto = "Frango grelhado desfiado",
        manipuladoEm = LocalDateTime.of(2026, 8, 26, 14, 20),
        venceEm = LocalDateTime.of(2026, 11, 22, 23, 59),
        conservacao = Conservacao.CONGELADO,
        codigoDoLote = "L-2608-07",
        responsavel = "A. RIBEIRO · CRN-3 12345",
        normas = "RDC 216/2004 · CVS 5/2013",
        quantidade = "12 un.",
        urlDoQr = "https://app.bopra.example/l/lote-1"
    )

    // ── Lote ──────────────────────────────────────────────────────────────

    @Test
    fun `codigo de lote sai no formato impresso na etiqueta`() {
        assertEquals("L-2608-07", GeradorDeLote.gerar(LocalDate.of(2026, 8, 26), 7))
        assertEquals("L-0101-01", GeradorDeLote.gerar(LocalDate.of(2026, 1, 1), 1))
        assertEquals("L-2608-107", GeradorDeLote.gerar(LocalDate.of(2026, 8, 26), 107))
    }

    @Test
    fun `sequencial e lido de volta do codigo`() {
        assertEquals(7, GeradorDeLote.sequencialDe("L-2608-07"))
        assertEquals(107, GeradorDeLote.sequencialDe("L-2608-107"))
        assertNull(GeradorDeLote.sequencialDe("QR-DE-OUTRO-SISTEMA"))
        assertFalse(GeradorDeLote.valido("L-260807"))
    }

    @Test
    fun `proximo sequencial continua de onde o dia parou`() {
        assertEquals(8, GeradorDeLote.proximoSequencial(listOf("L-2608-05", "L-2608-07")))
        assertEquals(1, GeradorDeLote.proximoSequencial(emptyList()))
    }

    @Test
    fun `faixa reservada evita colisao entre dois aparelhos sem sinal`() {
        val aparelhoA = FaixaDeSequencial(LocalDate.of(2026, 8, 26), inicio = 1, fim = 2)
        val aparelhoB = FaixaDeSequencial(LocalDate.of(2026, 8, 26), inicio = 100, fim = 101)

        val (codigoA, restanteA) = aparelhoA.consumir()!!
        val (codigoB, _) = aparelhoB.consumir()!!

        assertEquals("L-2608-01", codigoA)
        assertEquals("L-2608-100", codigoB)
        assertEquals(1, restanteA.restantes)
    }

    @Test
    fun `faixa esgotada devolve nulo em vez de repetir numero`() {
        var faixa = FaixaDeSequencial(LocalDate.of(2026, 8, 26), inicio = 1, fim = 1)
        faixa = faixa.consumir()!!.second

        assertTrue(faixa.esgotada)
        assertNull(faixa.consumir())
    }

    // ── Conferência ───────────────────────────────────────────────────────

    @Test
    fun `etiqueta completa passa na conferencia`() {
        assertTrue(ConferenciaDeEtiqueta.podeImprimir(etiqueta))
    }

    @Test
    fun `etiqueta sem responsavel nao imprime`() {
        val semResponsavel = etiqueta.copy(responsavel = "")

        assertFalse(ConferenciaDeEtiqueta.podeImprimir(semResponsavel))
        assertEquals(
            listOf("responsável"),
            ConferenciaDeEtiqueta.faltas(semResponsavel).map { it.campo }
        )
    }

    @Test
    fun `validade anterior a manipulacao e recusada`() {
        val invertida = etiqueta.copy(venceEm = etiqueta.manipuladoEm.minusDays(1))

        assertEquals(listOf("validade"), ConferenciaDeEtiqueta.faltas(invertida).map { it.campo })
    }

    @Test
    fun `previa cobra tudo menos o que nasce com o lote`() {
        // Antes de confirmar não há código nem destino de QR: os dois derivam do
        // registro que o botão da prévia ainda vai criar.
        val semLote = etiqueta.copy(codigoDoLote = "", urlDoQr = "")

        // A impressão de verdade continua barrada: o lote precisa existir antes
        // de a impressora receber byte.
        assertFalse(ConferenciaDeEtiqueta.podeImprimir(semLote))
        assertEquals(
            listOf("lote", "qr"),
            ConferenciaDeEtiqueta.faltas(semLote).map { it.campo }
        )

        // A prévia, não: é o botão dela que gera o lote.
        assertTrue(ConferenciaDeEtiqueta.podeConfirmar(semLote))
        assertEquals(emptyList(), ConferenciaDeEtiqueta.faltasAntesDoLote(semLote))
    }

    @Test
    fun `previa sem responsavel continua barrada mesmo sem lote`() {
        val incompleta = etiqueta.copy(codigoDoLote = "", urlDoQr = "", responsavel = "")

        assertFalse(ConferenciaDeEtiqueta.podeConfirmar(incompleta))
        assertEquals(
            listOf("responsável"),
            ConferenciaDeEtiqueta.faltasAntesDoLote(incompleta).map { it.campo }
        )
    }

    // ── Normas do rodapé ──────────────────────────────────────────────────

    @Test
    fun `norma estadual vem da uf da unidade`() {
        assertEquals("RDC 216/2004 · CVS 5/2013", NormasDaEtiqueta.para("SP"))
        assertEquals("RDC 216/2004 · CVS 5/2013", NormasDaEtiqueta.para(" sp "))
        assertEquals("RDC 216/2004", NormasDaEtiqueta.para("MG"))
        assertEquals("RDC 216/2004", NormasDaEtiqueta.para(null))
    }

    @Test
    fun `padrao do modelo continua so a norma federal`() {
        // A CVS não entra por padrão: `EtiquetaDeManipulado.de` usa
        // `NormasDaEtiqueta.FEDERAL`, e quem acrescenta a estadual é a unidade.
        assertEquals("RDC 216/2004", NormasDaEtiqueta.FEDERAL)
        assertEquals(NormasDaEtiqueta.FEDERAL, NormasDaEtiqueta.para(uf = null))
    }

    @Test
    fun `validade em dia cheio sai sem hora e em horas sai com hora`() {
        assertEquals("22/11/2026", etiqueta.linhaDeValidade())
        assertEquals(
            "26/08/2026 · 18:20",
            etiqueta.copy(venceEm = LocalDateTime.of(2026, 8, 26, 18, 20)).linhaDeValidade()
        )
    }

    // ── ZPL ───────────────────────────────────────────────────────────────

    @Test
    fun `zpl abre e fecha o formato e declara utf8`() {
        val saida = renderiza(ModeloDeImpressora.ZEBRA_ZD220)

        assertTrue(saida.startsWith("^XA"))
        assertTrue(saida.endsWith("^XZ"))
        assertContains(saida, "^CI28")
    }

    @Test
    fun `zpl leva todos os campos obrigatorios da etiqueta`() {
        val saida = renderiza(ModeloDeImpressora.ZEBRA_ZD220)

        assertContains(saida, "FRANGO GRELHADO DESFIADO")
        // Lote congelado: a manipulação sai como "CONGELADO EM".
        assertContains(saida, "CONGELADO EM")
        assertContains(saida, "26/08/2026 · 14:20")
        assertContains(saida, "VALIDADE")
        assertContains(saida, "22/11/2026")
        assertContains(saida, "L-2608-07")
        assertContains(saida, "A. RIBEIRO · CRN-3 12345")
        assertContains(saida, "CONGELADO")
    }

    @Test
    fun `zpl grava o qr com a url de rastreio`() {
        val saida = renderiza(ModeloDeImpressora.ZEBRA_ZD220)

        assertContains(saida, "^BQN,2,")
        assertContains(saida, "https://app.bopra.example/l/lote-1")
    }

    @Test
    fun `zpl repete a quantidade pedida em um unico envio`() {
        val saida = renderiza(ModeloDeImpressora.ZEBRA_ZD220, copias = 12)

        assertContains(saida, "^PQ12")
    }

    @Test
    fun `acento circunflexo no nome do produto nao vira comando zpl`() {
        val comAcento = etiqueta.copy(nomeDoProduto = "Purê ^ especial")
        val saida = String(
            Renderizador.para(Dialeto.ZPL).renderizar(
                LayoutPadrao.manipulado(comAcento), ModeloDeImpressora.ZEBRA_ZD220
            ),
            Charsets.UTF_8
        )

        assertContains(saida, "\\5E")
        assertFalse(saida.contains("PURÊ ^ ESPECIAL"))
    }

    // ── ESC/POS ───────────────────────────────────────────────────────────

    @Test
    fun `escpos inicializa a impressora e escolhe a pagina de codigo`() {
        val bytes = Renderizador.para(Dialeto.ESC_POS).renderizar(
            LayoutPadrao.manipulado(etiqueta), ModeloDeImpressora.BROTHER_RJ2050
        )

        assertEquals(0x1B.toByte(), bytes[0])
        assertEquals('@'.code.toByte(), bytes[1])
        assertTrue(contem(bytes, byteArrayOf(0x1B, 't'.code.toByte(), 0x02)))
    }

    @Test
    fun `escpos monta a sequencia de qr nativa`() {
        val bytes = Renderizador.para(Dialeto.ESC_POS).renderizar(
            LayoutPadrao.manipulado(etiqueta), ModeloDeImpressora.BROTHER_RJ2050
        )

        // GS ( k ... 31 50 30 — comando de armazenamento do dado do QR.
        assertTrue(
            contem(bytes, byteArrayOf(0x1D, '('.code.toByte(), 'k'.code.toByte(), 0x03, 0x00, 0x31, 0x41.toByte()))
                .or(contem(bytes, byteArrayOf(0x1D, '('.code.toByte(), 'k'.code.toByte(), 0x04, 0x00, 0x31, 0x41)))
        )
        assertTrue(contem(bytes, "https://app.bopra.example/l/lote-1".toByteArray(Charsets.US_ASCII)))
    }

    @Test
    fun `escpos repete a etiqueta inteira a cada copia`() {
        val uma = Renderizador.para(Dialeto.ESC_POS).renderizar(
            LayoutPadrao.manipulado(etiqueta), ModeloDeImpressora.BROTHER_RJ2050, copias = 1
        )
        val tres = Renderizador.para(Dialeto.ESC_POS).renderizar(
            LayoutPadrao.manipulado(etiqueta), ModeloDeImpressora.BROTHER_RJ2050, copias = 3
        )

        assertEquals(uma.size * 3, tres.size)
    }

    // ── CPCL e EPL ────────────────────────────────────────────────────────

    @Test
    fun `cpcl abre com o cabecalho de pagina e fecha com print`() {
        val saida = renderiza(ModeloDeImpressora.ZEBRA_ZQ220)

        assertTrue(saida.startsWith("! 0 "))
        assertTrue(saida.trimEnd().endsWith("PRINT"))
        assertContains(saida, "B QR ")
    }

    @Test
    fun `epl abre com N e fecha com a quantidade`() {
        val saida = renderiza(ModeloDeImpressora.ARGOX_OS214, copias = 5)

        assertTrue(saida.startsWith("N\n"))
        assertTrue(saida.trimEnd().endsWith("P5"))
    }

    @Test
    fun `dialetos sem utf8 recebem o texto transliterado`() {
        val saida = renderiza(ModeloDeImpressora.ARGOX_OS214)

        assertContains(saida, "CONSERVACAO")
        assertContains(saida, "RESPONSAVEL")
        assertFalse(saida.contains("CONSERVAÇÃO"))
    }

    @Test
    fun `aspas no nome do produto nao terminam o campo do epl`() {
        val comAspas = etiqueta.copy(nomeDoProduto = "Frango \"especial\"")
        val saida = String(
            Renderizador.para(Dialeto.EPL).renderizar(
                LayoutPadrao.manipulado(comAspas), ModeloDeImpressora.ARGOX_OS214
            ),
            Charsets.US_ASCII
        )

        assertContains(saida, "\\\"")
    }

    // ── Texto ─────────────────────────────────────────────────────────────

    @Test
    fun `transliteracao troca acento e pontuacao tipografica`() {
        assertEquals(
            "CONSERVACAO CONGELADO -18C * VALIDADE",
            TextoDeImpressora.transliterar("CONSERVAÇÃO CONGELADO −18C · VALIDADE")
        )
    }

    @Test
    fun `catalogo de homologados cobre os quatro dialetos`() {
        val dialetos = ModeloDeImpressora.HOMOLOGADOS.map { it.dialeto }.toSet()

        assertEquals(Dialeto.entries.toSet(), dialetos)
        assertNotNull(ModeloDeImpressora.HOMOLOGADOS.firstOrNull { it.fabricante == "Brother" })
    }

    @Test
    fun `magnificacao do qr encolhe quando o dado cresce`() {
        val curto = LayoutPadrao.manipulado(etiqueta.copy(urlDoQr = "https://s.br/1"))
        val longo = LayoutPadrao.manipulado(
            etiqueta.copy(urlDoQr = "https://app.bopra.example/l/" + "x".repeat(120))
        )
        val zpl = Renderizador.para(Dialeto.ZPL)
        val saidaCurta = String(zpl.renderizar(curto, ModeloDeImpressora.ZEBRA_ZD220), Charsets.UTF_8)
        val saidaLonga = String(zpl.renderizar(longo, ModeloDeImpressora.ZEBRA_ZD220), Charsets.UTF_8)

        val magCurta = Regex("""\^BQN,2,(\d+)""").find(saidaCurta)!!.groupValues[1].toInt()
        val magLonga = Regex("""\^BQN,2,(\d+)""").find(saidaLonga)!!.groupValues[1].toInt()

        assertTrue(magLonga < magCurta, "QR longo precisa de módulo menor para caber")
    }

    @Test
    fun `quantidade de copias fora da faixa e recusada`() {
        val erro = runCatching { renderiza(ModeloDeImpressora.ZEBRA_ZD220, copias = 0) }.exceptionOrNull()
        assertTrue(erro is IllegalArgumentException)
    }

    // ── Apoio ─────────────────────────────────────────────────────────────

    private fun renderiza(impressora: ModeloDeImpressora, copias: Int = 1): String =
        String(
            Renderizador.para(impressora).renderizar(
                LayoutPadrao.manipulado(etiqueta), impressora, copias
            ),
            if (impressora.dialeto.aceitaUtf8) Charsets.UTF_8 else Charsets.US_ASCII
        )

    private fun contem(alvo: ByteArray, agulha: ByteArray): Boolean {
        if (agulha.isEmpty() || agulha.size > alvo.size) return false
        outer@ for (i in 0..alvo.size - agulha.size) {
            for (j in agulha.indices) if (alvo[i + j] != agulha[j]) continue@outer
            return true
        }
        return false
    }

    // ── Congelado e descongelamento ───────────────────────────────────────

    private fun rotulos(layout: LayoutDeEtiqueta) =
        layout.blocos.mapNotNull { (it as? BlocoDeEtiqueta.Campo)?.let { c -> c.rotulo to c.valor } ?: (it as? BlocoDeEtiqueta.Destaque)?.let { d -> d.rotulo to d.valor } }

    @Test
    fun `congelado sai com congelado em, prazo apos descongelar e nao recongelar`() {
        val campos = rotulos(LayoutPadrao.manipulado(etiqueta.copy(aposDescongelar = PrazoDaEtiqueta(72, "HORAS"))))
        assertEquals("CONGELADO EM" to "26/08/2026 · 14:20", campos[0])
        assertEquals("VALIDADE" to "22/11/2026", campos[1])
        assertTrue("APÓS DESCONG." to "72 H EM 0 A 5 °C" in campos)
        assertTrue("ATENÇÃO" to "NÃO RECONGELAR" in campos)
        assertEquals("BOPRA", (LayoutPadrao.manipulado(etiqueta).blocos.first() as BlocoDeEtiqueta.Cabecalho).marca)
    }

    @Test
    fun `congelado sem regra de descongelamento ainda avisa para nao recongelar`() {
        val campos = rotulos(LayoutPadrao.manipulado(etiqueta))
        assertFalse(campos.any { it.first == "APÓS DESCONG." })
        assertTrue("ATENÇÃO" to "NÃO RECONGELAR" in campos)
    }

    @Test
    fun `descongelamento sai com inicio, consumir ate e quando congelou`() {
        val campos = rotulos(LayoutPadrao.manipulado(etiqueta.copy(
            conservacao = Conservacao.DESCONGELAMENTO,
            manipuladoEm = LocalDateTime.of(2026, 11, 10, 8, 0),
            venceEm = LocalDateTime.of(2026, 11, 13, 8, 0),
            congeladoEm = LocalDateTime.of(2026, 8, 26, 14, 20)
        )))
        assertEquals("INÍCIO DESCONG." to "10/11/2026 · 08:00", campos[0])
        assertEquals("CONSUMIR ATÉ" to "13/11/2026 · 08:00", campos[1])
        assertTrue("CONGELADO EM" to "26/08/2026" in campos)
        assertTrue("ATENÇÃO" to "NÃO RECONGELAR" in campos)
    }

    @Test
    fun `resfriado continua sem aviso`() {
        val campos = rotulos(LayoutPadrao.manipulado(etiqueta.copy(conservacao = Conservacao.RESFRIADO)))
        assertEquals("MANIPULAÇÃO", campos[0].first)
        assertFalse(campos.any { it.first == "ATENÇÃO" })
    }

    // ── Impressora de cada cozinha ────────────────────────────────────────

    @Test
    fun `elgin l42 pro sai em epl e fica fora dos homologados ate o teste com a impressora`() {
        assertEquals(Dialeto.EPL, ModeloDeImpressora.ELGIN_L42PRO.dialeto)
        assertFalse(ModeloDeImpressora.ELGIN_L42PRO.homologado)
        val saida = String(
            Renderizador.para(ModeloDeImpressora.ELGIN_L42PRO).renderizar(LayoutPadrao.manipulado(etiqueta), ModeloDeImpressora.ELGIN_L42PRO),
            Charsets.US_ASCII
        )
        assertTrue(saida.startsWith("N\n"))
        assertContains(saida, "CONGELADO EM")
    }

    @Test
    fun `nome anunciado no bluetooth escolhe a linguagem`() {
        assertEquals(Dialeto.EPL, ModeloDeImpressora.reconhecer("ELGIN L42PRO-2")?.dialeto)
        assertEquals(Dialeto.ZPL, ModeloDeImpressora.reconhecer("ZD220-ABC")?.dialeto)
        assertEquals(Dialeto.CPCL, ModeloDeImpressora.reconhecer("Zebra ZQ220")?.dialeto)
        val generica = assertNotNull(ModeloDeImpressora.reconhecer("MPT-II Printer"))
        assertEquals(Dialeto.ESC_POS, generica.dialeto)
        assertFalse(generica.homologado)
        assertNull(ModeloDeImpressora.reconhecer("Fone da Ana"))
    }

    @Test
    fun `impressora fora do catalogo usa a linguagem escolhida`() {
        val outra = ModeloDeImpressora.generica(Dialeto.ZPL, larguraMaximaEmMm = 72)
        assertEquals(Dialeto.ZPL, outra.dialeto)
        assertEquals(72, outra.larguraMaximaEmMm)
        assertFalse(outra.homologado)
        assertTrue(String(Renderizador.para(outra).renderizar(LayoutPadrao.manipulado(etiqueta), outra), Charsets.UTF_8).startsWith("^XA"))
    }

    // ── Cabe na etiqueta de 60 × 40 mm ────────────────────────────────────

    /** O pior caso de verdade: congelado, nome longo, prazo após descongelar e quantidade. */
    private val cheia = etiqueta.copy(
        nomeDoProduto = "Molho bolonhesa com carne moída e ervas finas",
        aposDescongelar = PrazoDaEtiqueta(72, "HORAS")
    )

    /** Linhas de texto como (topo, base, conteúdo), em pontos. */
    private fun linhas(impressora: ModeloDeImpressora): List<Triple<Int, Int, String>> {
        val saida = String(Renderizador.para(impressora).renderizar(LayoutPadrao.manipulado(cheia), impressora), Charsets.UTF_8)
        return when (impressora.dialeto) {
            Dialeto.ZPL -> Regex("""\^FO(\d+),(\d+)\^A0N,(\d+),\d+\^FB\d+,(\d+),[^^]*\^FD([^^]*)\^FS""").findAll(saida)
                .map { m -> val (_, y, h, n, t) = m.destructured; Triple(y.toInt(), y.toInt() + h.toInt() * n.toInt(), t) }.toList()
            Dialeto.EPL -> Regex("""A(\d+),(\d+),0,(\d),(\d+),(\d+),N,"(.*)"""").findAll(saida)
                .map { m -> val (_, y, f, _, v, t) = m.destructured; Triple(y.toInt(), y.toInt() + RenderizadorEpl.ALTURA_DA_FONTE.getValue(f.toInt()) * v.toInt(), t) }.toList()
            Dialeto.CPCL -> Regex("""T (\d+) 0 (\d+) (\d+) (.*)""").findAll(saida)
                .map { m -> val (f, _, y, t) = m.destructured; Triple(y.toInt(), y.toInt() + RenderizadorCpcl.ALTURA_DA_FONTE.getValue(f.toInt()), t.trim()) }.toList()
            Dialeto.ESC_POS -> emptyList()
        }
    }

    private fun cabeNos40mm(impressora: ModeloDeImpressora) {
        val todas = linhas(impressora)
        val rodape = todas.single { "RDC" in it.third }
        val corpo = todas - rodape
        val altura = impressora.pontos(40.0)
        assertTrue(corpo.size >= 8, "${impressora.dialeto}: faltam linhas (${corpo.map { it.third }})")
        corpo.forEach { (_, base, texto) ->
            assertTrue(base <= rodape.first, "${impressora.dialeto}: \"$texto\" termina em $base, depois do rodapé em ${rodape.first}")
        }
        assertTrue(rodape.second <= altura, "${impressora.dialeto}: rodapé passa da etiqueta")
        val texto = corpo.joinToString(" ") { it.third }
        listOf("LOTE", "VALIDADE", "NAO RECONGELAR", "72 H").forEach { trecho ->
            assertTrue(TextoDeImpressora.transliterar(texto).uppercase().contains(trecho), "${impressora.dialeto}: falta $trecho em $texto")
        }
    }

    @Test fun `etiqueta cheia cabe em 60 x 40 em zpl`() = cabeNos40mm(ModeloDeImpressora.ZEBRA_ZD220)
    @Test fun `etiqueta cheia cabe em 60 x 40 em epl na elgin`() = cabeNos40mm(ModeloDeImpressora.ELGIN_L42PRO)
    @Test fun `etiqueta cheia cabe em 60 x 40 em cpcl`() = cabeNos40mm(ModeloDeImpressora.ZEBRA_ZQ220)
}
