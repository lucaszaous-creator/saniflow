package br.com.saniflow.core

import br.com.saniflow.core.modelo.AcaoCorretiva
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.BaixaDeLote
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.FaixaTemperatura
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.painel.ContagemDoDia
import br.com.saniflow.core.painel.FatosDoDia
import br.com.saniflow.core.painel.NotaDoDia
import br.com.saniflow.core.painel.SemaforoDaCarteira
import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.core.validade.ValidadeCalculada
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class NotaDoDiaTest {

    private val dia = LocalDate.of(2026, 10, 28)

    /**
     * A mesma tabela que o portal confere (api/test/nota-do-dia-portal.test.js).
     * Lida com expressão regular para não trazer biblioteca de JSON ao núcleo.
     */
    @Test
    fun `casos compartilhados com o portal`() {
        val texto = checkNotNull(javaClass.getResource("/nota-do-dia-casos.json")).readText()
        val casos = Regex("""\{ "nome": "([^"]+)", "fatos": \{ "medicoesEsperadas": (\d+), "medicoesFeitas": (\d+), "desviosSemAcao": (\d+), "lotesVencidosSemBaixa": (\d+), "acoesAtrasadas": (\d+) \}, "valor": (\d+), "semaforo": "(\w+)", "temperatura": (null|\d+) \}""")
            .findAll(texto).toList()
        assertEquals(Regex("\"nome\"").findAll(texto).count(), casos.size, "todo caso precisa seguir o formato lido aqui")
        for (c in casos) {
            val g = c.groupValues
            val nota = NotaDoDia.de(dia, FatosDoDia(g[2].toInt(), g[3].toInt(), g[4].toInt(), g[5].toInt(), g[6].toInt()))
            assertEquals(g[7].toInt(), nota.valor, g[1])
            assertEquals(SemaforoDaCarteira.valueOf(g[8]), nota.semaforo, g[1])
            assertEquals(g[9].toIntOrNull(), nota.partes.first { it.nome == "Temperaturas" }.valor, g[1])
        }
        assertEquals(8, casos.size)
    }

    @Test
    fun `pior parte aponta onde agir`() {
        val nota = NotaDoDia.de(dia, FatosDoDia(4, 4, 0, 1, 0))
        assertEquals("Validades", nota.piorParte?.nome)
        assertNull(NotaDoDia.de(dia, FatosDoDia(4, 4, 0, 0, 0)).piorParte)
    }

    // ── Contagem a partir dos registros ───────────────────────────────────

    private val utc = ZoneOffset.UTC
    private val unidade = Id("u")
    private fun autoria(em: LocalDateTime) = Autoria(Id("ana"), "Ana", null, em.toInstant(utc))
    private val camara = Equipamento(Id("cam"), unidade, "Câmara", FaixaTemperatura(0.0, 5.0), setOf(Turno.MANHA, Turno.TARDE))
    private val freezer = Equipamento(Id("frz"), unidade, "Freezer", FaixaTemperatura(-25.0, -18.0), setOf(Turno.MANHA))

    private fun medicao(eq: Equipamento, leitura: Double, em: LocalDateTime, corrigida: Boolean = false) = MedicaoDeTemperatura(
        unidadeId = unidade, equipamentoId = eq.id, nomeDoEquipamento = eq.nome, faixa = eq.faixa, leitura = leitura,
        turno = Turno.de(em.hour), autoria = autoria(em),
        acaoCorretiva = if (corrigida) AcaoCorretiva("Porta ajustada", autoria(em)) else null
    )

    private fun lote(vence: LocalDateTime, baixaEm: LocalDateTime? = null) = Lote(
        unidadeId = unidade, produtoId = Id("p"), nomeDoProduto = "Molho", codigo = "L-1",
        validade = ValidadeCalculada(vence.minusDays(3), vence, null, Conservacao.RESFRIADO), quantidade = 1.0,
        autoria = autoria(vence.minusDays(3)),
        baixa = baixaEm?.let { BaixaDeLote(MotivoDeBaixa.DESCARTE_VENCIMENTO, 1.0, null, autoria(it)) }
    )

    private fun nc(prazo: LocalDate, fechadaEm: LocalDateTime? = null) = NaoConformidade(
        visitaId = Id("v"), itemId = null, descricao = "Pia sem papel", gravidade = Gravidade.MEDIA, prazo = prazo,
        responsavel = "Carla", abertaEm = prazo.minusDays(7).atStartOfDay().toInstant(utc), fechadaEm = fechadaEm?.toInstant(utc)
    )

    @Test
    fun `hoje so conta os turnos ja comecados`() {
        val manha = dia.atTime(10, 0)
        val fatos = ContagemDoDia.fatos(dia, manha, utc, listOf(camara, freezer),
            listOf(medicao(camara, 3.0, dia.atTime(8, 0))), emptyList(), emptyList())
        assertEquals(FatosDoDia(2, 1, 0, 0, 0), fatos)
        val tarde = ContagemDoDia.fatos(dia, dia.atTime(15, 0), utc, listOf(camara, freezer),
            listOf(medicao(camara, 3.0, dia.atTime(8, 0)), medicao(camara, 9.0, dia.atTime(14, 0))), emptyList(), emptyList())
        assertEquals(FatosDoDia(3, 2, 1, 0, 0), tarde)
    }

    @Test
    fun `dia passado conta inteiro e ve lote e acao como estavam no fim daquele dia`() {
        val ontem = dia.minusDays(1)
        val fatos = ContagemDoDia.fatos(ontem, dia.atTime(10, 0), utc, listOf(camara),
            listOf(medicao(camara, 9.0, ontem.atTime(8, 0), corrigida = true)),
            listOf(
                lote(ontem.minusDays(2).atTime(12, 0), baixaEm = dia.atTime(9, 0)), // baixa só hoje: ontem estava vencido
                lote(ontem.minusDays(2).atTime(12, 0), baixaEm = ontem.minusDays(1).atTime(9, 0)), // baixa antes: não conta
                lote(ontem.plusDays(2).atTime(12, 0))
            ),
            listOf(nc(ontem.minusDays(1)), nc(ontem.minusDays(1), fechadaEm = ontem.minusDays(1).atTime(9, 0)), nc(ontem.plusDays(1)))
        )
        assertEquals(FatosDoDia(medicoesEsperadas = 2, medicoesFeitas = 1, desviosSemAcao = 0, lotesVencidosSemBaixa = 1, acoesAtrasadas = 1), fatos)
    }

    @Test
    fun `tendencia de trinta dias termina hoje e compara com a semana anterior`() {
        val agora = dia.atTime(20, 0)
        val medicoes = (1..29).flatMap { atras ->
            val d = dia.minusDays(atras.toLong())
            listOf(medicao(camara, 3.0, d.atTime(8, 0)), medicao(camara, 3.0, d.atTime(14, 0)))
        } + medicao(camara, 3.0, dia.atTime(8, 0))
        val t = ContagemDoDia.tendencia(agora, utc, listOf(camara), medicoes, emptyList(), emptyList())
        assertEquals(30, t.serie.size)
        assertEquals(dia, t.hoje?.dia)
        assertEquals(dia.minusDays(29), t.serie.first().dia)
        assertEquals(100, t.mediaDaSemanaAnterior)
        assertEquals(75, t.hoje?.valor) // a medição da tarde ficou faltando
        assertEquals("-25 pontos sobre a semana", t.rotuloDaVariacao())
    }

    @Test
    fun `sem medicao nenhuma a serie e so hoje e nao compara com a semana`() {
        val t = ContagemDoDia.tendencia(dia.atTime(20, 0), utc, listOf(camara), emptyList(), emptyList(), emptyList())
        assertEquals(1, t.serie.size)
        assertNull(t.variacao)
        assertNull(t.rotuloDaVariacao())
        val desdeOntem = ContagemDoDia.tendencia(dia.atTime(20, 0), utc, listOf(camara),
            listOf(medicao(camara, 3.0, dia.minusDays(1).atTime(8, 0))), emptyList(), emptyList())
        assertEquals(listOf(dia.minusDays(1), dia), desdeOntem.serie.map { it.dia })
    }
}
