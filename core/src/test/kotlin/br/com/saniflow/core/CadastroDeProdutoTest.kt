package br.com.saniflow.core

import br.com.saniflow.core.cadastro.RascunhoDeProduto
import br.com.saniflow.core.cadastro.RascunhoDeRegra
import br.com.saniflow.core.cadastro.ValidacaoDeProduto
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.validade.UnidadeDePrazo
import java.time.LocalDateTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Cadastro de produto.
 *
 * É a tela que alimenta a etiqueta, e a etiqueta é o que a fiscalização lê. Um
 * prazo digitado errado aqui vira validade errada em todo lote impresso depois.
 */
class CadastroDeProdutoTest {

    private val unidade = Id("uni-1")

    private fun rascunhoValido() = RascunhoDeProduto(
        unidadeId = unidade,
        nome = "Purê de batata rústico",
        categoria = "Guarnição",
        regras = mapOf(Conservacao.RESFRIADO to RascunhoDeRegra("5", UnidadeDePrazo.DIAS))
    )

    @Test
    fun `rascunho completo vira produto`() {
        val produto = ValidacaoDeProduto.converter(rascunhoValido())
        assertNotNull(produto)
        assertEquals("Purê de batata rústico", produto.nome)
        assertEquals("Guarnição", produto.categoria)
        assertEquals(listOf(Conservacao.RESFRIADO), produto.conservacoesDisponiveis)
        assertEquals(5, produto.regraPara(Conservacao.RESFRIADO)?.quantidade)
    }

    @Test
    fun `a regra salva calcula a validade da etiqueta`() {
        val produto = assertNotNull(ValidacaoDeProduto.converter(rascunhoValido()))
        val regra = assertNotNull(produto.regraPara(Conservacao.RESFRIADO))
        val vence = regra.aplicar(LocalDateTime.of(2026, 8, 26, 9, 15))
        // Cinco dias, e prazo em dias vence no fim do dia.
        assertEquals(LocalDateTime.of(2026, 8, 31, 23, 59), vence)
    }

    @Test
    fun `nome vazio nao salva`() {
        val erros = ValidacaoDeProduto.validar(rascunhoValido().copy(nome = "   "))
        assertEquals(1, erros.size)
        assertTrue(erros.single().mensagem.contains("nome do produto"))
        assertNull(ValidacaoDeProduto.converter(rascunhoValido().copy(nome = "")))
    }

    @Test
    fun `nome longo demais nao cabe na etiqueta`() {
        val erros = ValidacaoDeProduto.validar(rascunhoValido().copy(nome = "a".repeat(81)))
        assertEquals(1, erros.size)
        assertTrue(erros.single().mensagem.contains("80"))
    }

    @Test
    fun `produto sem conservacao nao salva`() {
        val erros = ValidacaoDeProduto.validar(rascunhoValido().copy(regras = emptyMap()))
        assertEquals(1, erros.size)
        assertTrue(erros.single().mensagem.contains("conservação"))
    }

    @Test
    fun `prazo em branco e diferente de prazo zero`() {
        val emBranco = ValidacaoDeProduto.validar(
            rascunhoValido().copy(regras = mapOf(Conservacao.RESFRIADO to RascunhoDeRegra("", UnidadeDePrazo.DIAS)))
        )
        val zero = ValidacaoDeProduto.validar(
            rascunhoValido().copy(regras = mapOf(Conservacao.RESFRIADO to RascunhoDeRegra("0", UnidadeDePrazo.DIAS)))
        )
        assertTrue(emBranco.single().mensagem.contains("Informe o prazo"))
        assertTrue(zero.single().mensagem.contains("maior que zero"))
    }

    @Test
    fun `prazo que nao e numero nao salva`() {
        val erros = ValidacaoDeProduto.validar(
            rascunhoValido().copy(regras = mapOf(Conservacao.RESFRIADO to RascunhoDeRegra("cinco", UnidadeDePrazo.DIAS)))
        )
        assertTrue(erros.single().mensagem.contains("número inteiro"))
    }

    @Test
    fun `prazo absurdo sugere troca de unidade`() {
        // 400 dias de resfriado é digitação: quem quis dizer 400 horas trocou a unidade.
        val erros = ValidacaoDeProduto.validar(
            rascunhoValido().copy(regras = mapOf(Conservacao.RESFRIADO to RascunhoDeRegra("400", UnidadeDePrazo.DIAS)))
        )
        assertEquals(Conservacao.RESFRIADO, erros.single().conservacao)
        assertTrue(erros.single().mensagem.contains("trocar a unidade"))
    }

    @Test
    fun `o teto em horas e maior que o teto em dias`() {
        val seiscentasHoras = ValidacaoDeProduto.validar(
            rascunhoValido().copy(regras = mapOf(Conservacao.AMBIENTE to RascunhoDeRegra("600", UnidadeDePrazo.HORAS)))
        )
        assertTrue(seiscentasHoras.isEmpty())
    }

    @Test
    fun `cada conservacao errada aponta a propria linha`() {
        val erros = ValidacaoDeProduto.validar(
            rascunhoValido().copy(
                regras = mapOf(
                    Conservacao.RESFRIADO to RascunhoDeRegra("5", UnidadeDePrazo.DIAS),
                    Conservacao.CONGELADO to RascunhoDeRegra("", UnidadeDePrazo.DIAS),
                    Conservacao.AMBIENTE to RascunhoDeRegra("-3", UnidadeDePrazo.HORAS)
                )
            )
        )
        assertEquals(2, erros.size)
        assertEquals(
            setOf(Conservacao.CONGELADO, Conservacao.AMBIENTE),
            erros.mapNotNull { it.conservacao }.toSet()
        )
    }

    @Test
    fun `ligar e desligar conservacao preserva o que ja foi digitado`() {
        val comCongelado = rascunhoValido()
            .comConservacao(Conservacao.CONGELADO, true)
            .comRegra(Conservacao.CONGELADO, RascunhoDeRegra("120", UnidadeDePrazo.DIAS))

        assertEquals("120", comCongelado.regras[Conservacao.CONGELADO]?.quantidade)

        val religado = comCongelado
            .comConservacao(Conservacao.CONGELADO, false)
            .comConservacao(Conservacao.CONGELADO, true)

        // Desligar apaga: religar traz a sugestão, não o valor antigo. Manter o
        // valor escondido seria pior — a pessoa desligou justamente para trocar.
        assertEquals("90", religado.regras[Conservacao.CONGELADO]?.quantidade)
    }

    @Test
    fun `a tela nova ja abre com resfriado ligado`() {
        val novo = RascunhoDeProduto.novo(unidade)
        assertEquals(listOf(Conservacao.RESFRIADO), novo.regras.keys.toList())
        assertEquals("5", novo.regras[Conservacao.RESFRIADO]?.quantidade)
        assertTrue(!novo.edicao)
    }

    @Test
    fun `editar um produto existente preserva o id`() {
        val original = assertNotNull(ValidacaoDeProduto.converter(rascunhoValido()))
        val editado = assertNotNull(
            ValidacaoDeProduto.converter(
                RascunhoDeProduto.de(original).copy(nome = "Purê de batata")
            )
        )
        assertEquals(original.id, editado.id)
        assertEquals("Purê de batata", editado.nome)
        assertTrue(RascunhoDeProduto.de(original).edicao)
    }

    @Test
    fun `categoria em branco vira nula, e nao texto vazio`() {
        val produto = assertNotNull(ValidacaoDeProduto.converter(rascunhoValido().copy(categoria = "  ")))
        assertNull(produto.categoria)
    }
}
