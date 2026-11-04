package br.com.saniflow

import br.com.saniflow.impressao.RepositorioDeImpressao
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Impressora de rede (etapa 2): IP com porta 9100 por padrão, ou a porta escrita depois de dois pontos. */
class EnderecoDaImpressoraTest {
    @Test fun portaPadraoE9100() {
        assertEquals("192.168.0.50" to 9100, RepositorioDeImpressao.hostEPorta("192.168.0.50"))
        assertEquals("192.168.0.50" to 6101, RepositorioDeImpressao.hostEPorta(" 192.168.0.50:6101 "))
        assertEquals("192.168.0.50" to 9100, RepositorioDeImpressao.hostEPorta("192.168.0.50:99999"))
    }

    @Test fun aceitaIpENomeDeRedeERecusaOResto() {
        assertTrue(RepositorioDeImpressao.enderecoDeRedeValido("192.168.0.50"))
        assertTrue(RepositorioDeImpressao.enderecoDeRedeValido("10.0.0.7:9100"))
        assertTrue(RepositorioDeImpressao.enderecoDeRedeValido("impressora-cozinha.local"))
        assertFalse(RepositorioDeImpressao.enderecoDeRedeValido("192.168.0.500"))
        assertFalse(RepositorioDeImpressao.enderecoDeRedeValido("192.168.0"))
        assertFalse(RepositorioDeImpressao.enderecoDeRedeValido("http://192.168.0.50"))
        assertFalse(RepositorioDeImpressao.enderecoDeRedeValido(""))
    }
}
