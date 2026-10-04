package br.com.saniflow

import br.com.saniflow.navegacao.Rotas
import org.junit.Assert.assertEquals
import org.junit.Test

class RotasSemImpressaoTest {
    @Test fun notificacoesLegadasNaoAbremImpressao() {
        for (rota in listOf("nova-etiqueta", "impressoras", "impressao/trabalho-antigo")) {
            assertEquals(Rotas.INICIO, Rotas.rotaOperacional(rota))
        }
        assertEquals("rastreio/lote-existente", Rotas.rotaOperacional("rastreio/lote-existente"))
    }
}
