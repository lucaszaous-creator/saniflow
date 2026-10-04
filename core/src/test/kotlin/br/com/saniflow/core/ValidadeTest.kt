package br.com.saniflow.core

import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.validade.BaseDeContagem
import br.com.saniflow.core.validade.CalculadoraDeValidade
import br.com.saniflow.core.validade.DegrauDeAlerta
import br.com.saniflow.core.validade.RegraDeValidade
import br.com.saniflow.core.validade.ResumoDeValidades
import br.com.saniflow.core.validade.SituacaoDeValidade
import br.com.saniflow.core.validade.UnidadeDePrazo
import java.time.LocalDateTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ValidadeTest {

    private val manipulacao = LocalDateTime.of(2026, 8, 26, 14, 20)

    @Test
    fun `prazo em dias vence no fim do dia`() {
        val regra = RegraDeValidade(3, UnidadeDePrazo.DIAS)
        val resultado = CalculadoraDeValidade.calcular(manipulacao, Conservacao.RESFRIADO, regra)

        assertEquals(LocalDateTime.of(2026, 8, 29, 23, 59), resultado.venceEm)
    }

    @Test
    fun `prazo em horas vence na hora exata`() {
        val regra = RegraDeValidade(4, UnidadeDePrazo.HORAS)
        val resultado = CalculadoraDeValidade.calcular(manipulacao, Conservacao.AMBIENTE, regra)

        assertEquals(LocalDateTime.of(2026, 8, 26, 18, 20), resultado.venceEm)
    }

    @Test
    fun `sem regra cadastrada a sugestao do sistema entra marcada como sugerida`() {
        val resultado = CalculadoraDeValidade.calcular(manipulacao, Conservacao.CONGELADO, null)

        assertTrue(resultado.regraSugerida, "A tela precisa saber que a regra não foi confirmada")
        assertEquals(90, requireNotNull(resultado.regraAplicada).quantidade)
        assertEquals(LocalDateTime.of(2026, 11, 24, 23, 59), resultado.venceEm)
    }

    @Test
    fun `regra cadastrada pela unidade nao e marcada como sugerida`() {
        val regra = RegraDeValidade(60, UnidadeDePrazo.DIAS, normaReferencia = "Manual da unidade")
        val resultado = CalculadoraDeValidade.calcular(manipulacao, Conservacao.CONGELADO, regra)

        assertFalse(resultado.regraSugerida)
        assertEquals("Manual da unidade", requireNotNull(resultado.regraAplicada).normaReferencia)
    }

    @Test
    fun `descongelamento conta a partir do fim do processo e nao da manipulacao`() {
        val regra = RegraDeValidade.sugestaoPara(Conservacao.DESCONGELAMENTO)
        assertEquals(BaseDeContagem.FIM_DO_DESCONGELAMENTO, regra.base)

        val fimDoDescongelamento = LocalDateTime.of(2026, 8, 27, 8, 0)
        val resultado = CalculadoraDeValidade.calcular(
            fimDoDescongelamento, Conservacao.DESCONGELAMENTO, regra
        )
        assertEquals(LocalDateTime.of(2026, 8, 28, 8, 0), resultado.venceEm)
    }

    @Test
    fun `prazo zero ou negativo e recusado no cadastro`() {
        val erro = runCatching { RegraDeValidade(0, UnidadeDePrazo.DIAS) }.exceptionOrNull()
        assertTrue(erro is IllegalArgumentException)
    }

    @Test
    fun `semaforo separa as quatro faixas pelo tempo restante`() {
        val agora = LocalDateTime.of(2026, 8, 26, 12, 0)

        assertEquals(
            SituacaoDeValidade.VENCIDO,
            SituacaoDeValidade.de(agora.minusMinutes(1), agora)
        )
        assertEquals(
            SituacaoDeValidade.VENCE_EM_48H,
            SituacaoDeValidade.de(agora.plusHours(47), agora)
        )
        assertEquals(
            SituacaoDeValidade.VENCE_EM_7_DIAS,
            SituacaoDeValidade.de(agora.plusHours(49), agora)
        )
        assertEquals(
            SituacaoDeValidade.NO_PRAZO,
            SituacaoDeValidade.de(agora.plusDays(30), agora)
        )
    }

    @Test
    fun `vencimento exatamente agora conta como vencido`() {
        val agora = LocalDateTime.of(2026, 8, 26, 12, 0)
        assertEquals(SituacaoDeValidade.VENCIDO, SituacaoDeValidade.de(agora, agora))
    }

    @Test
    fun `resumo conta cada lote em uma unica faixa`() {
        val agora = LocalDateTime.of(2026, 8, 26, 12, 0)
        val resumo = ResumoDeValidades.de(
            listOf(
                agora.minusDays(1),
                agora.plusHours(10),
                agora.plusHours(30),
                agora.plusDays(4),
                agora.plusDays(60)
            ),
            agora
        )

        assertEquals(1, resumo.vencidos)
        assertEquals(2, resumo.vencemEm48h)
        assertEquals(1, resumo.vencemEm7Dias)
        assertEquals(1, resumo.noPrazo)
        assertEquals(5, resumo.total)
        assertEquals(3, resumo.criticos)
    }

    @Test
    fun `alerta escalonado dispara os degraus vencidos e nao repete o que ja foi enviado`() {
        val agora = LocalDateTime.of(2026, 8, 26, 8, 0)
        val vence = agora.plusDays(3)

        val pendentes = DegrauDeAlerta.pendentes(vence, agora)
        assertEquals(listOf(DegrauDeAlerta.D3, DegrauDeAlerta.D7), pendentes.sortedBy { it.name })

        val depois = DegrauDeAlerta.pendentes(vence, agora, jaEnviados = setOf(DegrauDeAlerta.D7))
        assertEquals(listOf(DegrauDeAlerta.D3), depois)
    }

    @Test
    fun `lote vencido cobra a baixa uma unica vez`() {
        val agora = LocalDateTime.of(2026, 8, 26, 8, 0)
        val vencido = agora.minusDays(2)

        assertEquals(listOf(DegrauDeAlerta.D0), DegrauDeAlerta.pendentes(vencido, agora))
        assertTrue(
            DegrauDeAlerta.pendentes(vencido, agora, jaEnviados = setOf(DegrauDeAlerta.D0)).isEmpty()
        )
    }
}
