package br.com.saniflow

import br.com.saniflow.core.modelo.Id
import br.com.saniflow.navegacao.Rotas
import org.junit.Assert.assertEquals
import org.junit.Test

/** Recolhimento (item 15): rota própria, aberta pelo Mais ou a partir de um lote, sem passar pela impressão. */
class RotasDoRecolhimentoTest {
    @Test fun recolhimentoAbrePeloMaisOuPorLote() {
        assertEquals("recolhimento", Rotas.recolhimento())
        assertEquals("recolhimento?loteId=lote-1", Rotas.recolhimento(Id("lote-1")))
        assertEquals("recolhimento?loteId={loteId}", Rotas.RECOLHIMENTO_COM_LOTE)
        assertEquals("recolhimento?loteId=lote-1", Rotas.rotaOperacional("recolhimento?loteId=lote-1"))
    }
}
