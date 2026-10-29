package br.com.saniflow.core

import br.com.saniflow.core.cadastro.CarteiraDeUnidades
import br.com.saniflow.core.cadastro.EstadoDaUnidade
import br.com.saniflow.core.cadastro.SituacaoDaUnidade
import br.com.saniflow.core.cadastro.VisitaEmCurso
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.core.painel.Carteira
import kotlin.test.Test
import kotlin.test.assertEquals

class SituacaoDaUnidadeTest {

    private fun unidade(nome: String, municipio: String = "São Paulo", segmento: Segmento = Segmento.RESTAURANTE) =
        Unidade(nome = nome, segmento = segmento, municipio = municipio)

    /** Unidade com visita encerrada recente e nota boa: nada pesa no risco. */
    private fun emDia(nome: String, emUso: Boolean = false) =
        SituacaoDaUnidade(unidade(nome), ultimoPercentual = 92, diasSemVisita = 5, emUso = emUso)

    @Test
    fun `estado segue visita, depois risco da carteira, depois em dia`() {
        assertEquals(EstadoDaUnidade.VISITA_EM_ANDAMENTO,
            emDia("A").copy(visita = VisitaEmCurso(Id.novo(), 3, 48), lotesVencidos = 2).estado)
        assertEquals(EstadoDaUnidade.ATENCAO, emDia("B").copy(naoConformidadesAbertas = 1).estado)
        assertEquals(EstadoDaUnidade.ATENCAO, emDia("C").copy(ultimoPercentual = 60).estado)
        assertEquals(EstadoDaUnidade.ATENCAO, emDia("D").copy(ultimoPercentual = null, diasSemVisita = null).estado)
        assertEquals(EstadoDaUnidade.EM_DIA, emDia("E").estado)
    }

    @Test
    fun `pendencias em frases com singular e plural, mais grave primeiro`() {
        val s = emDia("A").copy(lotesVencidos = 1, lotesVencemEm48h = 3, naoConformidadesAbertas = 2)
        assertEquals(listOf("1 lote vencido", "2 não conformidades abertas", "3 lotes vencem em 48 h"), s.pendencias.map { it.texto })
        assertEquals(SituacaoDaUnidade.Gravidade.CRITICA, s.pendencias.first().gravidade)
        assertEquals(listOf("Sem visita encerrada"), SituacaoDaUnidade(unidade("Nova")).pendencias.map { it.texto })
        assertEquals(listOf("Última nota 60%"), emDia("Baixa").copy(ultimoPercentual = 60).pendencias.map { it.texto })
    }

    @Test
    fun `ordem e a mesma da carteira do Inicio`() {
        val situacoes = listOf(
            emDia("Bom Prato").copy(visita = VisitaEmCurso(Id.novo(), 34, 48)),
            emDia("Leste").copy(lotesVencemEm48h = 5),
            emDia("Aurora", emUso = true),
            emDia("Vila").copy(lotesVencidos = 1),
            SituacaoDaUnidade(unidade("Nova"))
        )
        val ordem = CarteiraDeUnidades.ordenar(situacoes)
        assertEquals(Carteira.porRisco(situacoes.map { it.naCarteira() }).map { it.nome }, ordem.map { it.unidade.nome })
        assertEquals(listOf("Vila", "Leste", "Nova", "Aurora", "Bom Prato"), ordem.map { it.unidade.nome })
    }

    @Test
    fun `resumo conta quem pede atencao`() {
        val ok = emDia("A")
        val pede = emDia("B").copy(lotesVencidos = 1)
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
