package br.com.saniflow.core

import br.com.saniflow.core.acesso.ErroDoPin
import br.com.saniflow.core.acesso.RegraDoPin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class RegraDoPinTest {

    /**
     * A mesma tabela que a API confere (api/test/pin.test.js). Lida com
     * expressão regular para não trazer biblioteca de JSON ao núcleo.
     */
    @Test
    fun `casos compartilhados com a API`() {
        val texto = checkNotNull(javaClass.getResource("/regra-do-pin-casos.json")).readText(Charsets.UTF_8)
        val casos = Regex("""\{ "pin": "([^"]*)", "erro": (null|"(\w+)") \}""").findAll(texto).toList()
        assertEquals(20, casos.size)
        for (caso in casos) {
            val pin = caso.groupValues[1]
            val esperado = caso.groupValues[3].ifEmpty { null }?.let(ErroDoPin::valueOf)
            assertEquals(esperado, RegraDoPin.validar(pin), "PIN \"$pin\"")
        }
    }

    @Test
    fun `confirmacao diferente so aparece depois da regra`() {
        assertEquals(ErroDoPin.CONFIRMACAO_DIFERENTE, RegraDoPin.validar("482915", "482916"))
        assertEquals(ErroDoPin.SEQUENCIA, RegraDoPin.validar("123456", "000000"))
        assertNull(RegraDoPin.validar("482915", "482915"))
    }
}
