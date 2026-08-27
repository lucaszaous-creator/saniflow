package br.com.saniflow.core

import br.com.saniflow.core.modelo.AcaoCorretiva
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.FaixaTemperatura
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.LeituraDeResfriamento
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.relatorio.RelatorioDePerdas
import br.com.saniflow.core.relatorio.ResumoDaUnidade
import br.com.saniflow.core.relatorio.SituacaoDaUnidade
import br.com.saniflow.core.relatorio.TipoDeAcao
import br.com.saniflow.core.relatorio.rotuloDeDias
import br.com.saniflow.core.temperatura.AnaliseDeResfriamento
import br.com.saniflow.core.temperatura.RotinaDeMedicao
import br.com.saniflow.core.modelo.BaixaDeLote
import br.com.saniflow.core.validade.CalculadoraDeValidade
import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.core.validade.RegraDeValidade
import br.com.saniflow.core.validade.UnidadeDePrazo
import java.time.Instant
import java.time.LocalDateTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TemperaturaTest {

    private val unidade = Id("unidade-vila-nova")
    private val agora = Instant.parse("2026-08-26T17:20:00Z")
    private val autoria = Autoria(Id("prof-ana"), "Ana Paula Ribeiro", "CRN-3 12345", agora)

    // ── Faixa ─────────────────────────────────────────────────────────────

    @Test
    fun `faixa aberta em um dos lados aceita so o limite declarado`() {
        val balcaoQuente = FaixaTemperatura.BALCAO_QUENTE

        assertTrue(balcaoQuente.contem(62.0))
        assertFalse(balcaoQuente.contem(58.0))
        assertEquals(2.0, balcaoQuente.desvioEmGraus(58.0))
        assertEquals("mínimo 60°C", balcaoQuente.rotulo())
    }

    @Test
    fun `faixa de congelador mostra o sinal de menos tipografico`() {
        assertEquals("−22 a −18°C", FaixaTemperatura.CONGELADOR.rotulo())
        assertEquals("2 a 6°C", FaixaTemperatura.CAMARA_FRIA.rotulo())
    }

    @Test
    fun `faixa invertida e recusada no cadastro do equipamento`() {
        val erro = runCatching { FaixaTemperatura(10.0, 2.0) }.exceptionOrNull()
        assertTrue(erro is IllegalArgumentException)
    }

    @Test
    fun `desvio sem acao corretiva fica pendente`() {
        val medicao = medicao(leitura = 58.0, faixa = FaixaTemperatura.BALCAO_QUENTE)

        assertTrue(medicao.desvio)
        assertTrue(medicao.pendente)
        assertFalse(
            medicao.copy(
                acaoCorretiva = AcaoCorretiva("Reaquecido a 75°C e reposto", autoria)
            ).pendente
        )
    }

    // ── Rotina por turno ──────────────────────────────────────────────────

    @Test
    fun `medir de manha nao dispensa a leitura da tarde`() {
        val freezer = Equipamento(
            id = Id("eq-freezer"), unidadeId = unidade, nome = "Freezer 01",
            faixa = FaixaTemperatura.CONGELADOR
        )
        val medicaoDaManha = medicao(-19.0, FaixaTemperatura.CONGELADOR, freezer.id, Turno.MANHA)

        assertTrue(
            RotinaDeMedicao.pendencias(listOf(freezer), listOf(medicaoDaManha), Turno.MANHA).isEmpty()
        )
        assertEquals(
            1,
            RotinaDeMedicao.pendencias(listOf(freezer), listOf(medicaoDaManha), Turno.TARDE).size
        )
    }

    @Test
    fun `equipamento fora do turno obrigatorio nao vira pendencia`() {
        val balcao = Equipamento(
            id = Id("eq-balcao"), unidadeId = unidade, nome = "Balcão quente",
            faixa = FaixaTemperatura.BALCAO_QUENTE,
            turnosObrigatorios = setOf(Turno.TARDE)
        )

        assertTrue(RotinaDeMedicao.pendencias(listOf(balcao), emptyList(), Turno.MANHA).isEmpty())
        assertEquals(1, RotinaDeMedicao.pendencias(listOf(balcao), emptyList(), Turno.TARDE).size)
    }

    @Test
    fun `turno e deduzido da hora do aparelho`() {
        assertEquals(Turno.MANHA, Turno.de(9))
        assertEquals(Turno.TARDE, Turno.de(14))
        assertEquals(Turno.NOITE, Turno.de(20))
    }

    // ── Curva de resfriamento ─────────────────────────────────────────────

    @Test
    fun `resfriamento em andamento mostra tempo restante no formato da dynamic island`() {
        val resfriamento = resfriamento()
        val estado = AnaliseDeResfriamento.estado(resfriamento, agora.plusSeconds(2 * 3600))

        assertEquals(AnaliseDeResfriamento.Situacao.EM_ANDAMENTO, estado.situacao)
        assertEquals("04:00", estado.rotuloDoRestante())
    }

    @Test
    fun `progresso e medido pela queda de temperatura e nao pelo relogio`() {
        val comLeitura = resfriamento(
            leituras = listOf(LeituraDeResfriamento(agora.plusSeconds(3600), 42.0))
        )
        val estado = AnaliseDeResfriamento.estado(comLeitura, agora.plusSeconds(3600))

        // De 80°C para 4°C são 76 graus; caiu 38, ou seja, metade do caminho.
        assertTrue(estado.progresso in 0.49f..0.51f, "Progresso inesperado: ${estado.progresso}")
    }

    @Test
    fun `projecao avisa que o processo vai estourar o limite`() {
        // Queda de 4 graus na primeira hora: nesse ritmo não chega a 4°C em 6h.
        val lento = resfriamento(
            leituras = listOf(LeituraDeResfriamento(agora.plusSeconds(3600), 76.0))
        )

        assertTrue(AnaliseDeResfriamento.vaiEstourar(lento, agora.plusSeconds(3600)))
    }

    @Test
    fun `projecao nao acusa estouro quando o ritmo esta bom`() {
        val rapido = resfriamento(
            leituras = listOf(LeituraDeResfriamento(agora.plusSeconds(3600), 40.0))
        )

        assertFalse(AnaliseDeResfriamento.vaiEstourar(rapido, agora.plusSeconds(3600)))
    }

    @Test
    fun `sem segunda leitura nao ha projecao inventada`() {
        val estado = AnaliseDeResfriamento.estado(resfriamento(), agora.plusSeconds(600))

        assertEquals(null, estado.previsaoDeChegada)
        assertFalse(AnaliseDeResfriamento.vaiEstourar(resfriamento(), agora.plusSeconds(600)))
    }

    @Test
    fun `passar do limite sem concluir marca o processo como estourado`() {
        val estado = AnaliseDeResfriamento.estado(resfriamento(), agora.plusSeconds(7 * 3600))

        assertEquals(AnaliseDeResfriamento.Situacao.ESTOURADO, estado.situacao)
        assertEquals("00:00", estado.rotuloDoRestante())
    }

    @Test
    fun `concluir dentro do limite e concluir fora sao situacoes diferentes`() {
        val noPrazo = resfriamento(
            leituras = listOf(LeituraDeResfriamento(agora.plusSeconds(4 * 3600), 4.0))
        ).copy(concluidoEm = agora.plusSeconds(4 * 3600))

        val atrasado = resfriamento(
            leituras = listOf(LeituraDeResfriamento(agora.plusSeconds(8 * 3600), 4.0))
        ).copy(concluidoEm = agora.plusSeconds(8 * 3600))

        assertEquals(
            AnaliseDeResfriamento.Situacao.CONCLUIDO_NO_PRAZO,
            AnaliseDeResfriamento.estado(noPrazo, agora.plusSeconds(9 * 3600)).situacao
        )
        assertEquals(
            AnaliseDeResfriamento.Situacao.CONCLUIDO_FORA_DO_PRAZO,
            AnaliseDeResfriamento.estado(atrasado, agora.plusSeconds(9 * 3600)).situacao
        )
    }

    // ── Resumo da unidade ─────────────────────────────────────────────────

    @Test
    fun `resumo poe descarte de vencido no topo da fila de acoes`() {
        val vencido = lote("Molho bechamel", venceEmDias = -1)
        val noPrazo = lote("Arroz cozido", venceEmDias = 26)
        val freezer = Equipamento(
            id = Id("eq-1"), unidadeId = unidade, nome = "Freezer 01",
            faixa = FaixaTemperatura.CONGELADOR
        )

        val resumo = ResumoDaUnidade.montar(
            unidadeId = unidade,
            nomeDaUnidade = "Vila Nova",
            lotes = listOf(vencido, noPrazo),
            equipamentos = listOf(freezer),
            medicoesDeHoje = emptyList(),
            naoConformidadesAbertas = emptyList(),
            documentos = emptyList(),
            ultimoScore = null,
            agora = LocalDateTime.of(2026, 8, 26, 9, 0)
        )

        assertEquals(1, resumo.validades.vencidos)
        assertEquals(2, resumo.lotesAtivos)
        assertEquals(SituacaoDaUnidade.ATENCAO_IMEDIATA, resumo.situacao())
        assertEquals(TipoDeAcao.DESCARTAR, resumo.acoes.first().tipo)
        assertTrue(resumo.acoes.any { it.tipo == TipoDeAcao.MEDIR })
    }

    @Test
    fun `unidade sem pendencia aparece no prazo`() {
        val resumo = ResumoDaUnidade.montar(
            unidadeId = unidade,
            nomeDaUnidade = "Vila Nova",
            lotes = listOf(lote("Arroz cozido", venceEmDias = 26)),
            equipamentos = emptyList(),
            medicoesDeHoje = emptyList(),
            naoConformidadesAbertas = emptyList(),
            documentos = emptyList(),
            ultimoScore = null,
            agora = LocalDateTime.of(2026, 8, 26, 9, 0)
        )

        assertEquals(SituacaoDaUnidade.NO_PRAZO, resumo.situacao())
        assertTrue(resumo.acoes.isEmpty())
    }

    @Test
    fun `desvio em aberto vira acao corretiva urgente`() {
        val medicaoComDesvio = medicao(58.0, FaixaTemperatura.BALCAO_QUENTE, Id("eq-balcao"), Turno.MANHA)

        val resumo = ResumoDaUnidade.montar(
            unidadeId = unidade,
            nomeDaUnidade = "Vila Nova",
            lotes = emptyList(),
            equipamentos = emptyList(),
            medicoesDeHoje = listOf(medicaoComDesvio),
            naoConformidadesAbertas = emptyList(),
            documentos = emptyList(),
            ultimoScore = null,
            agora = LocalDateTime.of(2026, 8, 26, 9, 0)
        )

        val acao = resumo.acoes.single()
        assertEquals(TipoDeAcao.ACAO_CORRETIVA, acao.tipo)
        assertTrue(acao.urgente)
        // A leitura vai para a coluna da direita, e a faixa esperada fica na
        // linha: é a comparação que a pessoa precisa fazer.
        assertEquals("58,0°C", acao.prazo)
        assertEquals("faixa " + FaixaTemperatura.BALCAO_QUENTE.rotulo(), acao.detalhe)
    }

    // ── Coluna de prazo ───────────────────────────────────────────────────

    @Test
    fun `cada acao leva o numero que decide na coluna da direita`() {
        val agora = LocalDateTime.of(2026, 8, 26, 9, 0)
        val vencido = lote("Molho bechamel", venceEmDias = -1)
        val freezer = Equipamento(
            id = Id("eq-1"), unidadeId = unidade, nome = "Freezer 01",
            faixa = FaixaTemperatura.CONGELADOR
        )

        val resumo = ResumoDaUnidade.montar(
            unidadeId = unidade,
            nomeDaUnidade = "Vila Nova",
            lotes = listOf(vencido),
            equipamentos = listOf(freezer),
            medicoesDeHoje = emptyList(),
            naoConformidadesAbertas = emptyList(),
            documentos = emptyList(),
            ultimoScore = null,
            agora = agora
        )

        val descarte = resumo.acoes.single { it.tipo == TipoDeAcao.DESCARTAR }
        assertEquals("−1d", descarte.prazo)
        assertEquals(vencido.codigo, descarte.detalhe)

        // Medir no turno da manhã é o turno inteiro: prazo nenhum é mais honesto
        // que um número inventado.
        assertNull(resumo.acoes.single { it.tipo == TipoDeAcao.MEDIR }.prazo)
    }

    @Test
    fun `rotulo de dias fala a mesma lingua da lista de validades`() {
        assertEquals("−1d", rotuloDeDias(-1))
        assertEquals("hoje", rotuloDeDias(0))
        assertEquals("21d", rotuloDeDias(21))
    }

    // ── Perdas ────────────────────────────────────────────────────────────

    @Test
    fun `relatorio de perdas separa consumo de descarte`() {
        val consumido = lote("Arroz", venceEmDias = 5).comBaixa(MotivoDeBaixa.CONSUMO, custo = null)
        val descartado = lote("Bechamel", venceEmDias = -1)
            .comBaixa(MotivoDeBaixa.DESCARTE_VENCIMENTO, custo = 1_280)
        val avariado = lote("Purê", venceEmDias = 2)
            .comBaixa(MotivoDeBaixa.DESCARTE_AVARIA, custo = 3_000)

        val relatorio = RelatorioDePerdas.de(
            listOf(consumido, descartado, avariado, lote("Feijão", venceEmDias = 30)),
            "agosto de 2026"
        )

        assertEquals(3, relatorio.lotesBaixados)
        assertEquals(2, relatorio.lotesPerdidos)
        assertEquals("R$ 42,80", relatorio.custoPerdido.formatado())
        assertEquals("66,7%", relatorio.indiceFormatado())
    }

    @Test
    fun `perda sem ficha tecnica e contada mas nao tem custo estimado no chute`() {
        val semCusto = lote("Sopa", venceEmDias = -2)
            .comBaixa(MotivoDeBaixa.DESCARTE_VENCIMENTO, custo = null)

        val relatorio = RelatorioDePerdas.de(listOf(semCusto), "agosto de 2026")

        assertEquals(1, relatorio.lotesPerdidos)
        assertEquals(1, relatorio.custoSemFicha)
        assertEquals("R$ 0,00", relatorio.custoPerdido.formatado())
    }

    // ── Apoio ─────────────────────────────────────────────────────────────

    private fun medicao(
        leitura: Double,
        faixa: FaixaTemperatura,
        equipamentoId: Id = Id("eq-1"),
        turno: Turno = Turno.MANHA
    ) = MedicaoDeTemperatura(
        unidadeId = unidade,
        equipamentoId = equipamentoId,
        nomeDoEquipamento = "Balcão quente",
        faixa = faixa,
        leitura = leitura,
        turno = turno,
        autoria = autoria
    )

    private fun resfriamento(leituras: List<LeituraDeResfriamento> = emptyList()) = Resfriamento(
        unidadeId = unidade,
        loteId = Id("lote-1"),
        nomeDoProduto = "Frango grelhado",
        codigoDoLote = "L-2608-07",
        iniciadoEm = agora,
        temperaturaInicial = 80.0,
        temperaturaAlvo = 4.0,
        limiteEmHoras = 6,
        leituras = leituras,
        autoria = autoria
    )

    private fun lote(nome: String, venceEmDias: Long): Lote {
        val manipulacao = LocalDateTime.of(2026, 8, 26, 8, 0)
        val validade = CalculadoraDeValidade.calcular(
            manipulacao.plusDays(venceEmDias).minusDays(1),
            Conservacao.RESFRIADO,
            RegraDeValidade(1, UnidadeDePrazo.DIAS)
        )
        return Lote(
            unidadeId = unidade,
            produtoId = Id.novo(),
            nomeDoProduto = nome,
            codigo = "L-2608-01",
            validade = validade,
            quantidade = 1.0,
            autoria = autoria
        )
    }

    private fun Lote.comBaixa(motivo: MotivoDeBaixa, custo: Long?) = copy(
        baixa = BaixaDeLote(
            motivo = motivo,
            quantidade = quantidade,
            autoria = autoria,
            custoEstimado = custo
        )
    )
}
