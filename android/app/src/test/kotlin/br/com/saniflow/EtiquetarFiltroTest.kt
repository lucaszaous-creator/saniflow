package br.com.saniflow

import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.validade.RegraDeValidade
import br.com.saniflow.core.validade.UnidadeDePrazo
import br.com.saniflow.telas.ModeloDeEtiquetar
import org.junit.Assert.assertEquals
import org.junit.Test

/** Filtro e lista do Etiquetar, sem tela: o estado decide o que aparece. */
class EtiquetarFiltroTest {
    private val unidade = Id("unidade-1")
    private val tresDias = RegraDeValidade(3, UnidadeDePrazo.DIAS)
    private fun produto(nome: String, categoria: String?, vararg conservacoes: Conservacao) =
        Produto(id = Id(nome), unidadeId = unidade, nome = nome, categoria = categoria, regras = conservacoes.associateWith { tresDias })

    private val molho = produto("Molho", "Molhos", Conservacao.RESFRIADO, Conservacao.CONGELADO)
    private val arroz = produto("Arroz", "Guarnições", Conservacao.RESFRIADO)
    private val pao = produto("Pão", null, Conservacao.AMBIENTE)

    @Test fun categoriaQueSumiuVoltaParaMaisUsados() {
        // "Sopas" estava escolhida, mas o último produto da categoria saiu do catálogo.
        val estado = ModeloDeEtiquetar.Estado(produtos = listOf(molho, arroz), filtro = "Sopas")
        assertEquals(ModeloDeEtiquetar.MAIS_USADOS, estado.filtroEfetivo)
        assertEquals(listOf("Arroz", "Molho"), estado.visiveis.map { it.nome })
    }

    @Test fun categoriaFiltraEMaisUsadosOrdenaPeloUso() {
        val estado = ModeloDeEtiquetar.Estado(produtos = listOf(molho, arroz, pao), filtro = "Molhos")
        assertEquals(listOf("Molho"), estado.visiveis.map { it.nome })
        val usados = estado.copy(filtro = ModeloDeEtiquetar.MAIS_USADOS, usos = mapOf(arroz.id to 5, molho.id to 2))
        assertEquals(listOf("Arroz", "Molho"), usados.visiveis.map { it.nome })
        // A busca ignora o filtro e procura também na categoria.
        assertEquals(listOf("Arroz"), usados.copy(busca = "guarni").visiveis.map { it.nome })
    }

    @Test fun descongelamentoNaoEntraNaEtiquetaDeProducao() {
        val comDescongelamento = produto("Carne", "Carnes", Conservacao.CONGELADO, Conservacao.DESCONGELAMENTO)
        assertEquals(listOf(Conservacao.CONGELADO), ModeloDeEtiquetar.conservacoesDeEtiqueta(comDescongelamento))
    }

    @Test fun totalSomaAsEtiquetasDeCadaProduto() {
        val estado = ModeloDeEtiquetar.Estado(produtos = listOf(molho, arroz), escolhas = mapOf(
            molho.id to ModeloDeEtiquetar.Escolha(3, Conservacao.CONGELADO),
            arroz.id to ModeloDeEtiquetar.Escolha(1, Conservacao.RESFRIADO)))
        assertEquals(4, estado.total)
    }
}
