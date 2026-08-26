package br.com.saniflow

import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.validade.RegraDeValidade
import br.com.saniflow.core.validade.UnidadeDePrazo
import br.com.saniflow.dados.local.Conversores
import br.com.saniflow.dados.local.desserializarRegras
import br.com.saniflow.dados.local.serializar
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * Conversão entre o banco local e o domínio.
 *
 * São testes de ida e volta. O que está sendo protegido não é o código de
 * conversão em si, mas o dado gravado no aparelho de quem já usa o aplicativo:
 * uma mudança silenciosa aqui torna ilegível a fila de registros que ainda não
 * subiu.
 */
class ConversoresTest {

    private val conversores = Conversores()

    @Test
    fun `instante volta igual do banco`() {
        val agora = Instant.parse("2026-08-26T17:20:00Z")
        val gravado = conversores.instantParaLong(agora)

        assertEquals(agora, conversores.longParaInstant(gravado))
    }

    @Test
    fun `data e hora de parede nao muda com o fuso do aparelho`() {
        val manipulacao = LocalDateTime.of(2026, 8, 26, 14, 20)
        val gravado = conversores.dataHoraParaLong(manipulacao)

        assertEquals(manipulacao, conversores.longParaDataHora(gravado))
    }

    @Test
    fun `data sem hora volta igual`() {
        val prazo = LocalDate.of(2026, 8, 29)

        assertEquals(prazo, conversores.longParaData(conversores.dataParaLong(prazo)))
    }

    @Test
    fun `nulo continua nulo em todas as conversoes`() {
        assertNull(conversores.instantParaLong(null))
        assertNull(conversores.longParaInstant(null))
        assertNull(conversores.dataHoraParaLong(null))
        assertNull(conversores.longParaDataHora(null))
        assertNull(conversores.listaParaTexto(null))
        assertNull(conversores.textoParaLista(null))
    }

    @Test
    fun `lista vazia nao vira lista com um elemento vazio`() {
        val gravado = conversores.listaParaTexto(emptyList())

        assertEquals(emptyList<String>(), conversores.textoParaLista(gravado))
    }

    @Test
    fun `lista de identificadores volta na mesma ordem`() {
        val ids = listOf("unidade-1", "unidade-2", "unidade-3")

        assertEquals(ids, conversores.textoParaLista(conversores.listaParaTexto(ids)))
    }

    @Test
    fun `valor com o separador reservado falha na gravacao em vez de truncar`() {
        val erro = runCatching {
            conversores.listaParaTexto(listOf("com|separador"))
        }.exceptionOrNull()

        assertTrue(erro is IllegalArgumentException)
    }

    @Test
    fun `regra de validade volta igual do json`() {
        val regras = mapOf(
            Conservacao.CONGELADO to RegraDeValidade(
                90, UnidadeDePrazo.DIAS, normaReferencia = "Manual da unidade · rev. 4"
            ),
            Conservacao.AMBIENTE to RegraDeValidade(4, UnidadeDePrazo.HORAS)
        )

        val voltou = regras.serializar().desserializarRegras()

        assertEquals(regras, voltou)
    }

    @Test
    fun `json corrompido devolve regras vazias em vez de derrubar a tela`() {
        assertEquals(emptyMap<Conservacao, RegraDeValidade>(), "{ isso não é json".desserializarRegras())
    }
}
