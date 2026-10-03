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

    @Test fun catalogoNaoMudaChaveEJsonInvalidoNaoBuscaVersaoDeOutraResposta() {
        assertEquals("produto", ChaveDeVersao.registro("PRODUTO", "produto", "{}"))
        assertEquals("item", ChaveDeVersao.registro("RESPOSTA_DE_VISITA", "item", "não é JSON"))
    }
}
