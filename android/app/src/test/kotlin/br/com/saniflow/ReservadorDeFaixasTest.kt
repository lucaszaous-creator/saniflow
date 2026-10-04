package br.com.saniflow

import br.com.saniflow.dados.local.FaixaDeSequencialEntidade
import br.com.saniflow.dados.rede.PedidoDeFaixa
import br.com.saniflow.dados.rede.ReservaDeFaixa
import br.com.saniflow.dados.repositorio.ReservadorDeFaixas
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
import java.util.UUID

class ReservadorDeFaixasTest {
    @Test fun faixaConfirmadaMantemFusoImutavelSemRede() = runBlocking {
        val disco = Disco(); val aparelho = UUID.randomUUID().toString()
        servico(disco, aparelho) { resposta(it).copy(timeZone = "America/Manaus") }.garantir(unidade, data)
        disco.linha = disco.linha!!.copy(proximo = 7)
        servico(disco, aparelho) { error("Reserva antiga válida não deve consultar o fuso novo") }.garantir(unidade, data)
        assertEquals("America/Manaus", disco.linha!!.timeZone); assertEquals(7, disco.linha!!.proximo)
    }
    @Test fun loteLegadoESuasDependenciasFicamPreservadosForaDoEnvio() {
        val autor = br.com.saniflow.core.modelo.Autoria(br.com.saniflow.core.modelo.Id(UUID.randomUUID().toString()), "A", em = java.time.Instant.now())
        fun item(entidade: br.com.saniflow.core.sync.Entidade, registro: String, corpo: String,
                 tipo: br.com.saniflow.core.sync.TipoDeAlteracao = br.com.saniflow.core.sync.TipoDeAlteracao.CRIACAO) =
            br.com.saniflow.core.sync.AlteracaoPendente(entidade = entidade, registroId = br.com.saniflow.core.modelo.Id(registro),
                tipo = tipo, corpo = corpo, autoria = autor, criadaEm = java.time.Instant.now(), versaoBase = 7)
        val legado = item(br.com.saniflow.core.sync.Entidade.LOTE, "legado", """{"codigo":"L-0310-01"}""")
        val movimento = item(br.com.saniflow.core.sync.Entidade.MOVIMENTO_DE_LOTE, "mov", """{"loteId":"legado"}""")
        val historico = item(br.com.saniflow.core.sync.Entidade.LOTE, "historico", "{}", br.com.saniflow.core.sync.TipoDeAlteracao.ATUALIZACAO)
        val aprovado = item(br.com.saniflow.core.sync.Entidade.LOTE, "novo", """{"reservaId":"${UUID.randomUUID()}"}""")
        val fila = listOf(legado, movimento, historico, aprovado)
        assertEquals(setOf(legado.id.valor, movimento.id.valor), br.com.saniflow.dados.repositorio.bloqueiosDeLotesSemReserva(fila))
        assertEquals("""{"codigo":"L-0310-01"}""", legado.corpo); assertEquals(7L, legado.versaoBase)
    }
    @Test fun dataDaUnidadeIgnoraFusoDoAparelhoNaMeiaNoite() {
        val instante = java.time.Instant.parse("2026-10-03T00:30:00Z")
        assertEquals(LocalDate.of(2026, 10, 2), br.com.saniflow.dados.rede.dataDaUnidade(instante, "America/Sao_Paulo"))
        assertEquals(LocalDate.of(2026, 10, 2), br.com.saniflow.dados.rede.dataDaUnidade(instante, "America/Manaus"))
        assertEquals(LocalDate.of(2026, 10, 3), br.com.saniflow.dados.rede.dataDaUnidade(instante, "Asia/Tokyo"))
    }
    private val unidade = UUID.randomUUID().toString()
    private val data = LocalDate.of(2026, 10, 3)
    private class Disco { var linha: FaixaDeSequencialEntidade? = null }
    private fun servico(disco: Disco, aparelho: String = UUID.randomUUID().toString(), ativa: suspend () -> Unit = {},
                        servidor: suspend (PedidoDeFaixa) -> ReservaDeFaixa) = ReservadorDeFaixas(
        { aparelho }, { _, _ -> disco.linha }, { disco.linha = it }, servidor, ativa)
    private fun resposta(pedido: PedidoDeFaixa, inicio: Int = 1, fim: Int = inicio + 98) =
        ReservaDeFaixa(UUID.randomUUID().toString(), pedido.unidadeId, pedido.data, inicio, fim, "America/Sao_Paulo")

    @Test fun doisAparelhosRecebemFaixasDistintasSemUsarMaximoLocal() = runBlocking {
        val primeiro = Disco(); val segundo = Disco(); var proximo = 1
        val servidor: suspend (PedidoDeFaixa) -> ReservaDeFaixa = { pedido -> resposta(pedido, proximo).also { proximo += 99 } }
        servico(primeiro, servidor = servidor).garantir(unidade, data)
        servico(segundo, servidor = servidor).garantir(unidade, data)
        assertEquals(1, primeiro.linha!!.proximo); assertEquals(100, segundo.linha!!.proximo)
        assertTrue(primeiro.linha!!.fim < segundo.linha!!.inicio)
    }

    @Test fun respostaPerdidaReusaPedidoPersistidoAposReabrirServico() = runBlocking {
        val disco = Disco(); val aparelho = UUID.randomUUID().toString(); var pedidoOriginal: PedidoDeFaixa? = null
        try { servico(disco, aparelho) { pedido -> pedidoOriginal = pedido; error("Resposta perdida") }.garantir(unidade, data); fail() }
        catch (_: IllegalStateException) { }
        assertNull(disco.linha!!.reservaId); assertEquals(pedidoOriginal!!.requestId, disco.linha!!.requestId)
        servico(disco, aparelho) { pedido -> assertEquals(pedidoOriginal, pedido); resposta(pedido) }.garantir(unidade, data)
        assertNotNull(disco.linha!!.reservaId)
        disco.linha = disco.linha!!.copy(proximo = 4)
        servico(disco, aparelho) { error("Faixa confirmada não deve consultar rede") }.garantir(unidade, data)
        assertEquals(4, disco.linha!!.proximo)
    }

    @Test fun ackDeOutraUnidadeOuForaDoLimiteNaoLiberaFaixa() = runBlocking {
        for (tipo in 0..2) {
            val disco = Disco()
            try {
                servico(disco) { pedido -> when(tipo) {
                    0 -> resposta(pedido).copy(unidadeId = UUID.randomUUID().toString())
                    1 -> resposta(pedido).copy(fim = 1000)
                    else -> resposta(pedido).copy(inicio = 0)
                } }.garantir(unidade, data); fail()
            } catch (_: IllegalArgumentException) { }
            assertNull(disco.linha!!.reservaId); assertEquals(0, disco.linha!!.proximo)
        }
    }

    @Test fun esgotamentoMantemIntencaoEJamaisSintetizaCodigo() = runBlocking {
        val disco = Disco(); val aparelho = UUID.randomUUID().toString()
        disco.linha = FaixaDeSequencialEntidade("$unidade:$data", unidade, data, 991, 999, 1000,
            UUID.randomUUID().toString(), UUID.randomUUID().toString(), aparelho, "America/Sao_Paulo")
        try { servico(disco, aparelho) { error("999 reservados") }.garantir(unidade, data); fail() }
        catch (_: IllegalStateException) { }
        assertEquals(0, disco.linha!!.proximo); assertNull(disco.linha!!.reservaId)
        assertNotNull(disco.linha!!.requestId)
    }

    @Test fun faixaLegadaOuClonadaNaoEhConfiavel() = runBlocking {
        val disco = Disco()
        disco.linha = FaixaDeSequencialEntidade("$unidade:$data", unidade, data, 1, 99, 2)
        servico(disco) { resposta(it, 100) }.garantir(unidade, data)
        assertEquals(100, disco.linha!!.proximo); assertNotNull(disco.linha!!.reservaId)
        servico(disco) { resposta(it, 199) }.garantir(unidade, data)
        assertEquals(199, disco.linha!!.proximo)
    }

    @Test fun trocaDeContaDuranteRedeNaoGravaConfirmacao() = runBlocking {
        val disco = Disco(); var ativa = true
        try {
            servico(disco, ativa = { check(ativa) }) { ativa = false; resposta(it) }.garantir(unidade, data); fail()
        } catch (_: IllegalStateException) { }
        assertNull(disco.linha!!.reservaId)
    }
}
