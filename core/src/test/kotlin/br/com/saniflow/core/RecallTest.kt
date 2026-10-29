package br.com.saniflow.core

import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.appcc.obj
import br.com.saniflow.core.appcc.objetos
import br.com.saniflow.core.appcc.texto
import br.com.saniflow.core.appcc.textoOuNulo
import br.com.saniflow.core.appcc.textos
import br.com.saniflow.core.recall.FichaNoRecall
import br.com.saniflow.core.recall.InsumoNoRecall
import br.com.saniflow.core.recall.LoteNoRecall
import br.com.saniflow.core.recall.Recall
import br.com.saniflow.core.recall.SituacaoNoRecall
import br.com.saniflow.core.validade.MotivoDeBaixa
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RecallTest {

    private val arquivo = JsonSimples.ler(checkNotNull(javaClass.getResource("/recall-casos.json")).readText()) as Map<String, Any?>
    private val hoje = LocalDate.parse(arquivo.texto("hoje"))
    private val insumos = arquivo.objetos("insumos").map { InsumoNoRecall(it.texto("id"), it.texto("unidadeId"), it.texto("nome")) }
    private val fichas = arquivo.objetos("fichas").map {
        FichaNoRecall(it.texto("id"), it.texto("unidadeId"), it.textoOuNulo("produtoId"), it.texto("nome"),
            (it["versao"] as Double).toInt(), it.textos("insumoIds"))
    }
    private val lotes = arquivo.objetos("lotes").map {
        LoteNoRecall(it.texto("id"), it.texto("unidadeId"), it.texto("nomeDaUnidade"), it.texto("produtoId"), it.texto("nomeDoProduto"),
            it.texto("codigo"), LocalDate.parse(it.texto("manipuladoEm")), LocalDate.parse(it.texto("venceEm")), it.textoOuNulo("baixaMotivo"))
    }

    /** A mesma tabela que o portal confere (api/test/recall.test.js). */
    @Test
    fun `casos compartilhados com o portal`() {
        val casos = arquivo.objetos("casos")
        assertEquals(5, casos.size)
        for (caso in casos) {
            val atingidos = Recall.porInsumo(caso.texto("insumo"), caso.textoOuNulo("de")?.let(LocalDate::parse),
                caso.textoOuNulo("ate")?.let(LocalDate::parse), lotes, fichas, insumos, hoje)
            val esperado = caso.objetos("atingidos").map { Triple(it.texto("codigo"), it.texto("situacao"), it.textos("fichas")) }
            assertEquals(esperado, atingidos.map { Triple(it.lote.codigo, it.situacao.name, it.fichas) }, caso.texto("nome"))
        }
        for (c in arquivo.objetos("composicoes")) {
            val composicao = Recall.composicao(lotes.first { it.id == c.texto("lote") }, fichas, insumos)
            assertEquals(c.textos("fichas"), composicao.fichas, c.texto("lote"))
            assertEquals(c.textos("insumos"), composicao.insumos, c.texto("lote"))
        }
        assertEquals(arquivo.textos("rastreaveis"), Recall.insumosRastreaveis(fichas, insumos))
        val o = arquivo.obj("observacao")
        assertEquals(o.texto("texto"), Recall.observacaoDaBaixa(o.texto("referencia"), o.texto("insumo"), o.texto("fornecedor"), o.texto("motivo")))
    }

    @Test
    fun `so lote sem baixa pode ser recolhido e o motivo existe no contrato`() {
        assertEquals(setOf(SituacaoNoRecall.ATIVO, SituacaoNoRecall.VENCIDO), SituacaoNoRecall.entries.filter { it.selecionavel }.toSet())
        assertEquals(Recall.MOTIVO, MotivoDeBaixa.RECOLHIMENTO.name)
        assertTrue(MotivoDeBaixa.RECOLHIMENTO.contaComoPerda)
        assertEquals("R-20261028-0905", Recall.referencia(LocalDate.of(2026, 10, 28), 9, 5))
    }

    @Test
    fun `nome vazio nao recolhe nada`() {
        assertEquals(emptyList(), Recall.porInsumo("   ", null, null, lotes, fichas, insumos, hoje))
    }
}
