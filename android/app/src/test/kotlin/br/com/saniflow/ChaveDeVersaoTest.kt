package br.com.saniflow

import br.com.saniflow.dados.local.ChaveDeVersao
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class ChaveDeVersaoTest {
    @Test fun respostaTemVersaoDaVisitaSemUsarIdCanonicoDoSnapshot() {
        val corpo = """{"visitaId":"visita-a","itemId":"rdc216-01"}"""
        assertEquals("visita-a:rdc216-01", ChaveDeVersao.registro("resposta_de_visita", "uuid-servidor", corpo))
        assertEquals(ChaveDeVersao.registro("resposta_de_visita", "uuid-servidor", corpo),
            ChaveDeVersao.registro("RESPOSTA_DE_VISITA", "rdc216-01", corpo))
        assertNotEquals(ChaveDeVersao.registro("RESPOSTA_DE_VISITA", "rdc216-01", corpo),
            ChaveDeVersao.registro("RESPOSTA_DE_VISITA", "rdc216-01", corpo.replace("visita-a", "visita-b")))
    }

    /** Modelo da organização usa UUID no item: a chave continua sendo visita mais item. */
    @Test fun respostaDeItemDeModeloComUuidTemChaveDaVisita() {
        val item = "6f1c2d3e-0000-4000-8000-000000000001"
        val corpo = """{"visitaId":"visita-a","itemId":"$item","resposta":"NAO_CONFORME","valor":"5.1"}"""
        assertEquals("visita-a:$item", ChaveDeVersao.registro("RESPOSTA_DE_VISITA", item, corpo))
        assertEquals("modelo-a", ChaveDeVersao.registro("ROTEIRO", "modelo-a", """{"id":"modelo-a"}"""))
    }

    @Test fun catalogoNaoMudaChaveEJsonInvalidoNaoBuscaVersaoDeOutraResposta() {
        assertEquals("produto", ChaveDeVersao.registro("PRODUTO", "produto", "{}"))
        assertEquals("item", ChaveDeVersao.registro("RESPOSTA_DE_VISITA", "item", "não é JSON"))
    }
}
