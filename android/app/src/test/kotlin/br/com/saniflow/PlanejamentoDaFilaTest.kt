package br.com.saniflow

import br.com.saniflow.dados.local.PlanejamentoDeVersao
import br.com.saniflow.dados.local.ConfirmacaoDaFila
import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Autoria
import java.time.Instant
import org.junit.Test
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull

class PlanejamentoDaFilaTest {
    @Test fun criacaoOfflineEEventosDeCampoRecebemSequenciaPropria() {
        assertEquals(0L, PlanejamentoDeVersao.proxima("CRIACAO", false, null, emptyList()))
        assertEquals(1L, PlanejamentoDeVersao.proxima("ATUALIZACAO", false, null, listOf(PlanejamentoDeVersao.Predecessora("CRIACAO", 0))))
        assertEquals(8L, PlanejamentoDeVersao.proxima("ATUALIZACAO", false, 7, listOf(PlanejamentoDeVersao.Predecessora("ATUALIZACAO", 7))))
    }
    @Test fun legadoSemBasePermaneceParaRevisaoMesmoComVersaoRemotaNova() {
        assertNull(PlanejamentoDeVersao.proxima("ATUALIZACAO", false, 99, listOf(PlanejamentoDeVersao.Predecessora("ATUALIZACAO", null))))
        assertNull(PlanejamentoDeVersao.proxima("ATUALIZACAO", true, 99, listOf(PlanejamentoDeVersao.Predecessora("ATUALIZACAO", null))))
    }
    @Test fun cadastroColapsadoContinuaComAVersaoLidaEExclusaoSegueASequencia() {
        val anterior = listOf(PlanejamentoDeVersao.Predecessora("ATUALIZACAO", 7))
        assertEquals(7L, PlanejamentoDeVersao.proxima("ATUALIZACAO", true, 99, anterior))
        assertEquals(8L, PlanejamentoDeVersao.proxima("EXCLUSAO", true, 7, anterior))
    }
    @Test fun aceiteDoCadastroRemoveSomenteSubsumidosDaMesmaContaENuncaAlteracaoFutura() {
        val antes = item("antes", Entidade.PRODUTO, 1)
        val enviada = item("enviada", Entidade.PRODUTO, 2)
        val futura = item("futura", Entidade.PRODUTO, 3)
        val outraConta = item("outra", Entidade.PRODUTO, 1, "b")
        assertEquals(listOf("antes", "enviada"), ConfirmacaoDaFila.ids(listOf("enviada"), listOf(enviada), listOf(antes, enviada, futura, outraConta)))
        assertEquals(emptyList<String>(), ConfirmacaoDaFila.ids(listOf("estrangeiro"), listOf(enviada), listOf(antes, enviada)))
    }
    @Test fun aceiteDeCampoNuncaApagaEventoAnterior() {
        val antes = item("antes", Entidade.LOTE, 1)
        val enviada = item("enviada", Entidade.LOTE, 2)
        assertEquals(listOf("enviada"), ConfirmacaoDaFila.ids(listOf("enviada"), listOf(enviada), listOf(antes, enviada)))
    }
    private fun item(id: String, entidade: Entidade, segundo: Long, autor: String = "a") = AlteracaoPendente(
        Id(id), entidade, Id("registro"), TipoDeAlteracao.ATUALIZACAO, "{}", Instant.ofEpochSecond(segundo), Autoria(Id(autor), autor, em = Instant.ofEpochSecond(segundo)), versaoBase = 7)
}
