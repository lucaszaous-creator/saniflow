package br.com.saniflow.core

import br.com.saniflow.core.sync.MotivoDeRecusa
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class MotivoDeRecusaTest {

    @Test
    fun `assinatura vencida explica que nada se perdeu`() {
        val texto = MotivoDeRecusa.mensagem("ASSINATURA_NECESSARIA")
        assertTrue("vigente" in texto && "continua no aparelho" in texto)
        assertTrue(MotivoDeRecusa.ehDeAssinatura(" ASSINATURA_NECESSARIA "))
    }

    @Test
    fun `codigo desconhecido nao aparece cru`() {
        val texto = MotivoDeRecusa.mensagem("ALGO_NOVO_DO_SERVIDOR")
        assertFalse("ALGO_NOVO" in texto)
    }

    @Test
    fun `texto ja legivel passa como veio`() {
        assertEquals("Falha de rede", MotivoDeRecusa.mensagem("Falha de rede"))
        assertEquals("O servidor respondeu 503", MotivoDeRecusa.mensagem("O servidor respondeu 503"))
    }

    @Test
    fun `vazio vira orientacao`() {
        assertTrue("continua no aparelho" in MotivoDeRecusa.mensagem(null))
        assertFalse(MotivoDeRecusa.ehDeAssinatura(null))
    }
}
