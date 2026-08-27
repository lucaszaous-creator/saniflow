package br.com.saniflow.core

import br.com.saniflow.core.acesso.CampoDeEntrada
import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.acesso.ErroDeEntrada
import br.com.saniflow.core.acesso.PedidoDeEntrada
import br.com.saniflow.core.acesso.PermissaoDoAparelho
import br.com.saniflow.core.acesso.Plano
import br.com.saniflow.core.acesso.ResumoDoPreparo
import br.com.saniflow.core.acesso.SituacaoDaPermissao
import br.com.saniflow.core.acesso.UsoDoPlano
import br.com.saniflow.core.acesso.ValidacaoDeEntrada
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Modulo
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.modelo.Profissional
import java.time.Duration
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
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

/**
 * Os dois perfis de trabalho e o de leitura.
 *
 * O que estes testes protegem não é a lista de permissões: é a separação entre
 * quem aponta e quem encerra. Um único `||` a mais em [Perfil.encerraNaoConformidade]
 * faria a cozinha dar por resolvido o próprio apontamento, e o relatório sairia
 * dizendo que a vigilância pode ficar tranquila.
 */
class PerfilTest {

    @Test
    fun `so a nutricionista conduz visita, ve custo e abre unidade`() {
        assertTrue(Perfil.NUTRICIONISTA.conduzVisita)
        assertTrue(Perfil.NUTRICIONISTA.veCusto)
        assertTrue(Perfil.NUTRICIONISTA.cadastraUnidade)

        assertFalse(Perfil.ESTABELECIMENTO.conduzVisita)
        assertFalse(Perfil.ESTABELECIMENTO.veCusto)
        assertFalse(Perfil.ESTABELECIMENTO.cadastraUnidade)
    }

    @Test
    fun `o estabelecimento imprime etiqueta e cadastra o proprio produto`() {
        assertTrue(Perfil.ESTABELECIMENTO.imprimeEtiqueta)
        assertTrue(Perfil.ESTABELECIMENTO.editaCadastro)
    }

    @Test
    fun `quem responde a nao conformidade nao e quem a encerra`() {
        assertTrue(Perfil.ESTABELECIMENTO.respondeNaoConformidade)
        assertFalse(Perfil.ESTABELECIMENTO.encerraNaoConformidade)
        assertTrue(Perfil.NUTRICIONISTA.encerraNaoConformidade)
    }

    @Test
    fun `o portal do cliente nao escreve nada`() {
        assertTrue(Perfil.CLIENTE.somenteLeitura)
        assertFalse(Perfil.CLIENTE.editaCadastro)
        assertFalse(Perfil.CLIENTE.imprimeEtiqueta)
        assertFalse(Perfil.CLIENTE.respondeNaoConformidade)
    }

    @Test
    fun `os nomes antigos do servidor continuam entrando`() {
        // Quem já usava o produto tem `EQUIPE_COZINHA` gravado no aparelho e
        // chegando do servidor. Cair para somente leitura ali seria tirar a
        // impressora da cozinha na primeira abertura depois da atualização.
        assertEquals(Perfil.NUTRICIONISTA, Perfil.de("RESPONSAVEL_TECNICA"))
        assertEquals(Perfil.NUTRICIONISTA, Perfil.de("responsavelTecnica"))
        assertEquals(Perfil.ESTABELECIMENTO, Perfil.de("EQUIPE_COZINHA"))
        assertEquals(Perfil.ESTABELECIMENTO, Perfil.de("equipeCozinha"))
    }

    @Test
    fun `o nome do Kotlin e o do Swift levam ao mesmo perfil`() {
        // O Kotlin grava `NUTRICIONISTA` e o Swift grava `nutricionista` para o
        // mesmo perfil. Sem normalizar, a mesma resposta do servidor virava
        // acesso diferente conforme o aparelho.
        Perfil.entries.forEach { perfil ->
            assertEquals(perfil, Perfil.de(perfil.name))
            assertEquals(perfil, Perfil.de(perfil.name.lowercase().replace("_", "")))
        }
    }

    @Test
    fun `perfil desconhecido cai em somente leitura`() {
        assertEquals(Perfil.CLIENTE, Perfil.de("auditor_externo"))
        assertEquals(Perfil.CLIENTE, Perfil.de(""))
        assertEquals(Perfil.CLIENTE, Perfil.de(null))
        assertTrue(Perfil.de("perfil que ainda nao existe").somenteLeitura)
    }

    @Test
    fun `ninguem alcanca a carteira inteira por causa do perfil`() {
        val vilaNova = Id("uni-1")
        val bomPrato = Id("uni-2")
        val ana = Profissional(
            nome = "Ana Paula Ribeiro",
            email = "ana@saniflow.com.br",
            perfil = Perfil.NUTRICIONISTA,
            unidades = setOf(vilaNova)
        )

        assertTrue(ana.podeVer(vilaNova))
        assertFalse(ana.podeVer(bomPrato))
        assertTrue(ana.podeEscreverEm(vilaNova, Modulo.VISITAS))
        assertFalse(ana.podeEscreverEm(bomPrato, Modulo.VISITAS))
    }

    @Test
    fun `o portal do cliente ve a unidade e nao escreve nela`() {
        val unidade = Id("uni-1")
        val cliente = Profissional(
            nome = "Diretoria Vila Nova",
            email = "diretoria@vilanova.com.br",
            perfil = Perfil.CLIENTE,
            unidades = setOf(unidade)
        )

        assertTrue(cliente.podeVer(unidade))
        assertFalse(cliente.podeEscreverEm(unidade, Modulo.VISITAS))
    }
}

/**
 * O teto do plano.
 *
 * Os números vêm da página de planos do site — `ferramentas/conferir-promessas.py`
 * confere que continuam os mesmos nos dois lugares. Aqui o que se verifica é a
 * conta e, principalmente, a frase: a recusa é lida por quem estava tentando
 * contratar mais, e "limite atingido" não diz nem qual plano nem o que fazer.
 */
class PlanoTest {

    @Test
    fun `os tetos sao os que o site vende`() {
        assertEquals(10, Plano.ESSENCIAL.maximoDeUnidades)
        assertEquals(1, Plano.ESSENCIAL.maximoDeProfissionais)
        assertEquals(60, Plano.PROFISSIONAL.maximoDeUnidades)
        assertEquals(5, Plano.PROFISSIONAL.maximoDeProfissionais)
        assertNull(Plano.REDE.maximoDeUnidades)
        assertNull(Plano.REDE.maximoDeProfissionais)
    }

    @Test
    fun `plano desconhecido cai no menor`() {
        // Errar para cima libera cadastro que a assinatura não cobre, e a
        // conversa sobre isso acontece depois, na fatura.
        assertEquals(Plano.ESSENCIAL, Plano.de("plano_novo_do_comercial"))
        assertEquals(Plano.ESSENCIAL, Plano.de(null))
        assertEquals(Plano.PROFISSIONAL, Plano.de("PROFISSIONAL"))
        assertEquals(Plano.REDE, Plano.de("rede"))
    }

    @Test
    fun `dentro do teto nao ha motivo para recusar`() {
        val uso = UsoDoPlano(Plano.ESSENCIAL, unidadesAtivas = 9, profissionaisAtivos = 0)
        assertTrue(uso.podeCadastrarUnidade)
        assertTrue(uso.podeCadastrarProfissional)
        assertNull(uso.motivoParaNovaUnidade())
    }

    @Test
    fun `no teto a recusa diz o plano, quanto cabe e o que fazer`() {
        val uso = UsoDoPlano(Plano.ESSENCIAL, unidadesAtivas = 10, profissionaisAtivos = 1)

        assertFalse(uso.podeCadastrarUnidade)
        assertEquals(
            "O plano Essencial vai até 10 unidades e você já tem 10. Mude de plano para incluir outra.",
            uso.motivoParaNovaUnidade()
        )
        assertEquals(
            "O plano Essencial vai até 1 profissional e você já tem 1. Mude de plano para incluir outro.",
            uso.motivoParaNovoProfissional()
        )
    }

    @Test
    fun `acima do teto tambem recusa, e nao so exatamente nele`() {
        // Unidade importada em lote ou plano rebaixado deixa a conta acima do
        // teto. Comparar por igualdade deixaria o cadastro aberto justamente aí.
        val uso = UsoDoPlano(Plano.PROFISSIONAL, unidadesAtivas = 61, profissionaisAtivos = 7)
        assertFalse(uso.podeCadastrarUnidade)
        assertFalse(uso.podeCadastrarProfissional)
        assertNotNull(uso.motivoParaNovaUnidade())
    }

    @Test
    fun `o plano sem teto nunca recusa`() {
        val uso = UsoDoPlano(Plano.REDE, unidadesAtivas = 1040, profissionaisAtivos = 90)
        assertTrue(uso.podeCadastrarUnidade)
        assertTrue(uso.podeCadastrarProfissional)
        assertNull(uso.motivoParaNovaUnidade())
        assertNull(uso.motivoParaNovoProfissional())
    }

    @Test
    fun `o teto de profissionais conta assento de nutricionista, nao login`() {
        // Uma nutricionista no Essencial com dez estabelecimentos: se cada
        // acesso de bancada ocupasse assento, o plano estouraria no primeiro
        // cliente que quisesse imprimir a própria etiqueta — a função pela qual
        // ele assinou.
        val equipe = listOf(Perfil.NUTRICIONISTA) + List(10) { Perfil.ESTABELECIMENTO } +
            listOf(Perfil.CLIENTE, Perfil.CLIENTE)
        val uso = UsoDoPlano.de(Plano.ESSENCIAL, equipe, unidadesAtivas = 10)

        assertEquals(1, uso.profissionaisAtivos)
        assertFalse(uso.podeCadastrarProfissional)
        assertFalse(uso.podeCadastrarUnidade)
    }

    @Test
    fun `o rotulo de uso mostra o teto, e some quando nao ha teto`() {
        val comTeto = UsoDoPlano(Plano.PROFISSIONAL, unidadesAtivas = 7, profissionaisAtivos = 1)
        assertEquals("7 de 60 unidades", comTeto.rotuloDeUnidades())
        assertEquals("1 de 5 profissionais", comTeto.rotuloDeProfissionais())

        val semTeto = UsoDoPlano(Plano.REDE, unidadesAtivas = 104, profissionaisAtivos = 1)
        assertEquals("104 unidades", semTeto.rotuloDeUnidades())
        assertEquals("1 profissional", semTeto.rotuloDeProfissionais())
    }
}
