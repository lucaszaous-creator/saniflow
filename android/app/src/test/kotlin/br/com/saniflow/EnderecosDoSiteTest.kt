package br.com.saniflow

import br.com.saniflow.dados.EnderecosDoSite
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class EnderecosDoSiteTest {

    @Test
    fun `producao tira o app do dominio`() {
        val e = EnderecosDoSite("https://app.bopra.com.br")
        assertEquals("https://bopra.com.br/guias/", e.guias)
        assertEquals("https://bopra.com.br/privacidade.html", e.privacidade)
        assertEquals("contato@bopra.com.br", e.emailDeSuporte)
    }

    @Test
    fun `portal local serve o site na mesma origem e nao inventa suporte`() {
        val e = EnderecosDoSite("http://10.0.2.2:4173/")
        assertEquals("http://10.0.2.2:4173/termos.html", e.termos)
        assertNull(e.emailDeSuporte)
        assertNull(e.mailtoDeSuporte)
    }

    @Test
    fun `dominio provisorio nao vira e-mail`() {
        assertNull(EnderecosDoSite("https://app.bopra.example").emailDeSuporte)
    }
}
