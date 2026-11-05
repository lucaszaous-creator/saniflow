package br.com.saniflow

import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import br.com.saniflow.core.etiqueta.MotivoDeReimpressao
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.validade.ValidadeCalculada
import br.com.saniflow.telas.ModeloDeValidades.Reimpressao
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDateTime

/**
 * Reimpressão em lote em Validades: a lista fica à vista com a barra fina, e os
 * detalhes (motivo, cópias, tamanho) abrem na folha só quando a pessoa pede.
 */
class ReimpressaoEmLoteTest {
    private val a = Id("lote-a")
    private val b = Id("lote-b")

    private fun lote(id: Id, etiquetas: Int) = Lote(
        id = id, unidadeId = Id("unidade-1"), produtoId = Id("produto-1"), nomeDoProduto = "Molho", codigo = id.valor,
        validade = ValidadeCalculada(LocalDateTime.of(2026, 11, 5, 8, 0), LocalDateTime.of(2026, 11, 8, 8, 0), null, Conservacao.RESFRIADO),
        quantidade = 1.0, autoria = Autoria(Id("prof-1"), "Ana", em = Instant.EPOCH), etiquetasImpressas = etiquetas
    )

    @Test fun barraSoApareceComLoteMarcadoEAFolhaSoAbreComABarra() {
        val selecionando = Reimpressao.iniciando(true, Reimpressao())
        assertFalse(selecionando.mostraBarra)
        // Sem lote marcado, pedir os detalhes não abre a folha.
        assertFalse(selecionando.abrindoDetalhes().detalhesAbertos)
        val comUm = selecionando.alternando(a)
        assertTrue(comUm.mostraBarra)
        // Marcar lotes não abre a folha sozinho: a lista continua à vista.
        assertFalse(comUm.detalhesAbertos)
        assertTrue(comUm.abrindoDetalhes().detalhesAbertos)
    }

    @Test fun desmarcarOUltimoFechaAFolha() {
        val aberta = Reimpressao.iniciando(true, Reimpressao()).alternando(a).alternando(b).abrindoDetalhes()
        val semB = aberta.alternando(b)
        assertTrue(semB.detalhesAbertos)
        assertEquals(setOf(a), semB.selecionados)
        val vazia = semB.alternando(a)
        assertFalse(vazia.detalhesAbertos)
        assertFalse(vazia.mostraBarra)
    }

    @Test fun enviandoNaoMudaASelecaoNemFechaAFolha() {
        val enviando = Reimpressao.iniciando(true, Reimpressao()).alternando(a).abrindoDetalhes().copy(enviando = true)
        assertSame(enviando, enviando.alternando(b))
        assertSame(enviando, enviando.fechandoDetalhes())
    }

    @Test fun copiasFormatoETotalDeEtiquetas() {
        val r = Reimpressao.iniciando(true, Reimpressao()).alternando(a).alternando(b)
            .comCopias(2).comCopias(-5).comCopias(3).comFormato(FormatoDeEtiqueta.ETIQUETA_100X50)
        assertEquals(4, r.copias)
        assertEquals(8, r.totalDeEtiquetas)
        assertEquals(FormatoDeEtiqueta.ETIQUETA_100X50, r.formato)
        assertEquals(ModeloDeValidadesMaximo, r.comCopias(1000).copias)
    }

    @Test fun motivoSoEPedidoQuandoAlgumLoteJaTeveEtiqueta() {
        val r = Reimpressao.iniciando(true, Reimpressao()).alternando(a).alternando(b)
        assertNull(r.conferida(listOf(lote(a, 0), lote(b, 0))))
        val falta = r.conferida(listOf(lote(a, 0), lote(b, 2)))
        assertNotNull(falta)
        assertEquals("Escolha o motivo da reimpressão.", falta!!.erro)
        // O aviso aparece na folha, aberta.
        assertTrue(falta.detalhesAbertos)
        assertNull(r.comMotivo(MotivoDeReimpressao.ETIQUETA_DESCOLOU).conferida(listOf(lote(b, 2))))
    }

    @Test fun sairDaSelecaoGuardaOAvisoEEntrarLimpa() {
        val comAviso = Reimpressao(aviso = "Enviando 2 etiquetas…")
        assertEquals("Enviando 2 etiquetas…", Reimpressao.iniciando(false, comAviso).aviso)
        assertNull(Reimpressao.iniciando(true, comAviso).aviso)
    }

    private companion object {
        const val ModeloDeValidadesMaximo = br.com.saniflow.telas.ModeloDeValidades.MAXIMO_DE_COPIAS
    }
}
