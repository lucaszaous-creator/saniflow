package br.com.saniflow.core

import br.com.saniflow.core.cadastro.CarteiraDeUnidades
import br.com.saniflow.core.cadastro.EstadoDaUnidade
import br.com.saniflow.core.cadastro.SituacaoDaUnidade
import br.com.saniflow.core.cadastro.VisitaEmCurso
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.Unidade
import kotlin.test.Test
import kotlin.test.assertEquals

class SituacaoDaUnidadeTest {

    private fun unidade(nome: String, municipio: String = "São Paulo", segmento: Segmento = Segmento.RESTAURANTE) =
        Unidade(nome = nome, segmento = segmento, municipio = municipio)

    @Test
    fun `estado segue visita, depois pendencia, depois em dia`() {
        assertEquals(EstadoDaUnidade.VISITA_EM_ANDAMENTO,
            SituacaoDaUnidade(unidade("A"), visita = VisitaEmCurso(Id.novo(), 3, 48), lotesVencidos = 2).estado)
        assertEquals(EstadoDaUnidade.ATENCAO, SituacaoDaUnidade(unidade("B"), naoConformidadesAbertas = 1).estado)
        assertEquals(EstadoDaUnidade.EM_DIA, SituacaoDaUnidade(unidade("C")).estado)
    }

    @Test
    fun `pendencias em frases com singular e plural, mais grave primeiro`() {
        val s = SituacaoDaUnidade(unidade("A"), lotesVencidos = 1, lotesVencemEm48h = 3, naoConformidadesAbertas = 2)
        assertEquals(listOf("1 lote vencido", "2 não conformidades abertas", "3 lotes vencem em 48 h"), s.pendencias.map { it.texto })
        assertEquals(SituacaoDaUnidade.Gravidade.CRITICA, s.pendencias.first().gravidade)
    }

    @Test
    fun `ordem por urgencia, em uso e nome no empate`() {
        val emDiaB = SituacaoDaUnidade(unidade("Bom Prato"))
        val emDiaA = SituacaoDaUnidade(unidade("Aurora"))
        val emUso = SituacaoDaUnidade(unidade("Zeta"), emUso = true)
        val vencido = SituacaoDaUnidade(unidade("Vila"), lotesVencidos = 1)
        val alerta = SituacaoDaUnidade(unidade("Leste"), lotesVencemEm48h = 5)
        val visita = SituacaoDaUnidade(unidade("Escola"), visita = VisitaEmCurso(Id.novo(), 1, 10))
        val ordem = CarteiraDeUnidades.ordenar(listOf(emDiaB, alerta, emDiaA, vencido, emUso, visita))
        assertEquals(listOf("Escola", "Vila", "Leste", "Zeta", "Aurora", "Bom Prato"), ordem.map { it.unidade.nome })
    }

    @Test
    fun `resumo conta quem pede atencao`() {
        val ok = SituacaoDaUnidade(unidade("A"))
        val pede = SituacaoDaUnidade(unidade("B"), lotesVencidos = 1)
        assertEquals("Tudo em dia nas 2 cozinhas", CarteiraDeUnidades.resumo(listOf(ok, ok)))
        assertEquals("1 pede atenção", CarteiraDeUnidades.resumo(listOf(ok, pede)))
        assertEquals("2 pedem atenção", CarteiraDeUnidades.resumo(listOf(pede, pede)))
    }

    @Test
    fun `busca ignora acento e caixa e olha nome, cidade e tipo`() {
        val lista = listOf(
            SituacaoDaUnidade(unidade("E.M. Aurora", segmento = Segmento.ALIMENTACAO_ESCOLAR)),
            SituacaoDaUnidade(unidade("Vila Nova", municipio = "Guarulhos"))
        )
        assertEquals(listOf("Vila Nova"), CarteiraDeUnidades.filtrar(lista, "GUARU").map { it.unidade.nome })
        assertEquals(listOf("E.M. Aurora"), CarteiraDeUnidades.filtrar(lista, "alimentacao").map { it.unidade.nome })
        assertEquals(2, CarteiraDeUnidades.filtrar(lista, "  ").size)
    }

    @Test
    fun `progresso da visita fica entre zero e um`() {
        assertEquals(0f, VisitaEmCurso(Id.novo(), 3, 0).progresso)
        assertEquals(0.5f, VisitaEmCurso(Id.novo(), 24, 48).progresso)
    }
}
