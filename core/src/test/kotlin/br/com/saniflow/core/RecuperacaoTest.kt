package br.com.saniflow.core

import br.com.saniflow.core.acesso.ErroDeRecuperacao
import br.com.saniflow.core.acesso.LinkDeRecuperacao
import br.com.saniflow.core.acesso.ValidacaoDeRecuperacao
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RecuperacaoTest {

    private val token = "a".repeat(43)

    @Test
    fun `email vazio e incompleto usam as frases da entrada`() {
        assertEquals(listOf(ErroDeRecuperacao.EMAIL_VAZIO), ValidacaoDeRecuperacao.validarEmail("  "))
        assertEquals(listOf(ErroDeRecuperacao.EMAIL_SEM_FORMATO), ValidacaoDeRecuperacao.validarEmail("ana@bopra"))
        assertTrue(ValidacaoDeRecuperacao.validarEmail(" Ana@Bopra.example ").isEmpty())
    }

    @Test
    fun `nova senha segue as regras da API`() {
        assertEquals(listOf(ErroDeRecuperacao.SENHA_CURTA), ValidacaoDeRecuperacao.validarNovaSenha("Curta1!", "Curta1!"))
        assertEquals(listOf(ErroDeRecuperacao.SENHA_FRACA), ValidacaoDeRecuperacao.validarNovaSenha("semmaiusculas123!", "semmaiusculas123!"))
        assertEquals(listOf(ErroDeRecuperacao.SENHA_FRACA), ValidacaoDeRecuperacao.validarNovaSenha("SemSimbolo1234", "SemSimbolo1234"))
        assertEquals(listOf(ErroDeRecuperacao.CONFIRMACAO_DIFERENTE), ValidacaoDeRecuperacao.validarNovaSenha("LocalNova123!", "LocalNova123?"))
        assertTrue(ValidacaoDeRecuperacao.validarNovaSenha("LocalNova123!", "LocalNova123!").isEmpty())
    }

    @Test
    fun `link de recuperacao entrega so o token do caminho certo`() {
        assertEquals(token, LinkDeRecuperacao.tokenDe("https://app.bopra.example/redefinir-senha/#recovery_token=$token"))
        assertEquals(token, LinkDeRecuperacao.tokenDe("https://app.bopra.example/redefinir-senha/#x=1&recovery_token=$token"))
        assertNull(LinkDeRecuperacao.tokenDe("https://app.bopra.example/portal/#recovery_token=$token"))
        assertNull(LinkDeRecuperacao.tokenDe("http://app.bopra.example/redefinir-senha/#recovery_token=$token"))
        assertNull(LinkDeRecuperacao.tokenDe("https://app.bopra.example/redefinir-senha/#recovery_token=curto"))
        assertNull(LinkDeRecuperacao.tokenDe("https://app.bopra.example/redefinir-senha/"))
    }
}
