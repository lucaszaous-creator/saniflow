package br.com.saniflow.core

import br.com.saniflow.core.acesso.CampoDeEntrada
import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.acesso.ErroDeEntrada
import br.com.saniflow.core.acesso.PedidoDeEntrada
import br.com.saniflow.core.acesso.PermissaoDoAparelho
import br.com.saniflow.core.acesso.ResumoDoPreparo
import br.com.saniflow.core.acesso.SituacaoDaPermissao
import br.com.saniflow.core.acesso.ValidacaoDeEntrada
import java.time.Duration
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Entrada, credencial e permissões.
 *
 * A frase de erro é conteúdo verificado, e não detalhe de interface: é a
 * primeira coisa que alguém lê do produto, e precisa ser a mesma no iPhone e no
 * Android.
 */
class EntradaTest {

    @Test
    fun `email e senha corretos passam`() {
        val erros = ValidacaoDeEntrada.validar(PedidoDeEntrada("ana@saniflow.com.br", "senhaforte1"))
        assertTrue(erros.isEmpty())
    }

    @Test
    fun `espaco e maiuscula no email sao erro de digitacao, nao credencial diferente`() {
        val pedido = PedidoDeEntrada("  Ana@Saniflow.Com.BR ", "senhaforte1")
        assertEquals("ana@saniflow.com.br", pedido.normalizado().email)
        assertTrue(ValidacaoDeEntrada.validar(pedido).isEmpty())
    }

    @Test
    fun `email sem ponto no dominio nao passa`() {
        val erros = ValidacaoDeEntrada.validar(PedidoDeEntrada("ana@saniflow", "senhaforte1"))
        assertEquals(listOf(ErroDeEntrada.EMAIL_SEM_FORMATO), erros)
    }

    @Test
    fun `email sem arroba nao passa`() {
        val erros = ValidacaoDeEntrada.validar(PedidoDeEntrada("ana.saniflow.com.br", "senhaforte1"))
        assertEquals(listOf(ErroDeEntrada.EMAIL_SEM_FORMATO), erros)
    }

    @Test
    fun `endereco com mais e sinal continua valido`() {
        // Recusar `ana+cozinha@` é o erro clássico de validar e-mail por conta própria.
        assertTrue(ValidacaoDeEntrada.pareceEmail("ana+cozinha@saniflow.com.br"))
    }

    @Test
    fun `senha curta diz o minimo`() {
        val erros = ValidacaoDeEntrada.validar(PedidoDeEntrada("ana@saniflow.com.br", "1234567"))
        assertEquals(listOf(ErroDeEntrada.SENHA_CURTA), erros)
        assertEquals(CampoDeEntrada.SENHA, erros.single().campo)
    }

    @Test
    fun `os dois campos em branco devolvem os dois erros`() {
        val erros = ValidacaoDeEntrada.validar(PedidoDeEntrada("", ""))
        assertEquals(listOf(ErroDeEntrada.EMAIL_VAZIO, ErroDeEntrada.SENHA_VAZIA), erros)
    }

    @Test
    fun `nenhuma mensagem de erro fica sem instrucao`() {
        // "Inválido" obriga a pessoa a adivinhar. Toda mensagem termina com ponto
        // final e tem mais de uma palavra — o mínimo para dizer o que fazer.
        ErroDeEntrada.entries.forEach { erro ->
            assertTrue(erro.mensagem.endsWith("."), "${erro.name} não termina em ponto")
            assertTrue(erro.mensagem.split(" ").size >= 3, "${erro.name} é curta demais para orientar")
        }
    }
}

class CredencialTest {

    private val agora = Instant.parse("2026-08-27T12:00:00Z")

    @Test
    fun `credencial no prazo e valida`() {
        val c = Credencial("t", agora.plus(Duration.ofDays(30)), "prof-1")
        assertTrue(c.valida(agora))
        assertFalse(c.precisaRenovar(agora))
    }

    @Test
    fun `credencial vencida nao e valida`() {
        val c = Credencial("t", agora.minusSeconds(1), "prof-1")
        assertFalse(c.valida(agora))
    }

    @Test
    fun `renovacao e tentada com folga de dois dias`() {
        val dentroDaFolga = Credencial("t", agora.plus(Duration.ofDays(1)), "prof-1")
        assertTrue(dentroDaFolga.valida(agora))
        assertTrue(dentroDaFolga.precisaRenovar(agora))
    }
}

class PermissaoTest {

    @Test
    fun `so a notificacao e pedida no preparo`() {
        assertEquals(listOf(PermissaoDoAparelho.NOTIFICACAO), PermissaoDoAparelho.doPreparo)
    }

    @Test
    fun `camera e localizacao esperam a primeira foto`() {
        assertTrue(PermissaoDoAparelho.CAMERA in PermissaoDoAparelho.sobDemanda)
        assertTrue(PermissaoDoAparelho.LOCALIZACAO in PermissaoDoAparelho.sobDemanda)
    }

    @Test
    fun `toda permissao explica o porque e a consequencia`() {
        PermissaoDoAparelho.entries.forEach {
            assertTrue(it.porque.length > 40, "${it.name} não explica o suficiente")
            assertTrue(it.consequenciaSeRecusada.length > 40, "${it.name} não diz o que se perde")
        }
    }

    @Test
    fun `recusar a notificacao nao tranca a entrada`() {
        val resumo = ResumoDoPreparo(mapOf(PermissaoDoAparelho.NOTIFICACAO to SituacaoDaPermissao.RECUSADA))
        assertFalse(resumo.concluido)
        assertEquals(listOf(PermissaoDoAparelho.NOTIFICACAO), resumo.essenciaisRecusadas)
        assertTrue(resumo.podeSeguir)
    }

    @Test
    fun `permissao ainda nao pedida nao conta como recusa`() {
        val resumo = ResumoDoPreparo(mapOf(PermissaoDoAparelho.NOTIFICACAO to SituacaoDaPermissao.NAO_PEDIDA))
        assertTrue(resumo.essenciaisRecusadas.isEmpty())
        assertEquals(listOf(PermissaoDoAparelho.NOTIFICACAO), resumo.pendentes)
    }

    @Test
    fun `bloqueada nos ajustes nao pode ser pedida de novo`() {
        assertFalse(SituacaoDaPermissao.BLOQUEADA.podePedirDeNovo)
        assertTrue(SituacaoDaPermissao.RECUSADA.podePedirDeNovo)
        assertTrue(SituacaoDaPermissao.NAO_PEDIDA.podePedirDeNovo)
    }
}
