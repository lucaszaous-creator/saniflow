package br.com.saniflow

import br.com.saniflow.navegacao.Rotas
import org.junit.Assert.assertEquals
import org.junit.Test

class RotasSemImpressaoTest {
    @Test fun notificacoesLegadasNaoAbremImpressao() {
        for (rota in listOf("nova-etiqueta", "impressao/trabalho-antigo")) {
            assertEquals(Rotas.INICIO, Rotas.rotaOperacional(rota))
        }
        // Impressão direta (etapa 2): a tela de impressoras voltou e abre de verdade.
        assertEquals(Rotas.IMPRESSORAS, Rotas.rotaOperacional("impressoras"))
        assertEquals("rastreio/lote-existente", Rotas.rotaOperacional("rastreio/lote-existente"))
    }
}
