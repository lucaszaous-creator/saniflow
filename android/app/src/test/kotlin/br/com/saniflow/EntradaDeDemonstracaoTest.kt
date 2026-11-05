package br.com.saniflow

import br.com.bopra.BuildConfig
import br.com.saniflow.dados.EnderecosDoSite
import br.com.saniflow.dados.EntradaDeDemonstracao
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A versão da loja não oferece a demonstração (decisão de 05/11/2026); o debug,
 * por onde os testes instrumentados e as capturas entram, continua com ela.
 */
class EntradaDeDemonstracaoTest {

    /** O bloco `nome { ... }` de `buildTypes`, com as chaves equilibradas. */
    private fun bloco(gradle: String, nome: String): String {
        val tipos = gradle.substring(gradle.indexOf("buildTypes {"))
        val inicio = Regex("""\n\s*$nome\s*\{""").find(tipos)?.range?.last
            ?: error("buildTypes sem o bloco $nome")
        var profundidade = 1
        var i = inicio + 1
        while (profundidade > 0) {
            when (tipos[i]) { '{' -> profundidade++; '}' -> profundidade-- }
            i++
        }
        return tipos.substring(inicio, i)
    }

    @Test
    fun `o release declara a demonstracao desligada e o debug ligada por padrao`() {
        // Os testes de JVM rodam o debug; o release se confere pela configuração.
        val gradle = File("build.gradle.kts").readText()
        val campo = Regex("""buildConfigField\("boolean",\s*"DEMONSTRACAO",\s*"(true|false)"\)""")
        assertEquals(listOf("false"), campo.findAll(bloco(gradle, "release")).map { it.groupValues[1] }.toList())
        // O debug liga por padrão e só desliga por propriedade (apk-cliente.yml).
        val debug = bloco(gradle, "debug")
        assertTrue(Regex("""gradleProperty\("saniflow\.demonstracao"\)\.getOrElse\("true"\)""").containsMatchIn(debug))
        assertTrue(Regex("""buildConfigField\("boolean",\s*"DEMONSTRACAO",\s*demonstracaoNoDebug\)""").containsMatchIn(debug))
        assertFalse("A demonstração não pode ter valor padrão para todos os tipos de build.",
            campo.containsMatchIn(gradle.substringBefore("buildTypes {")))
    }

    @Test
    fun `fora do debug nao ha demonstracao`() {
        assertTrue(BuildConfig.DEBUG || !BuildConfig.DEMONSTRACAO)
        assertEquals(BuildConfig.DEMONSTRACAO, EntradaDeDemonstracao.disponivel)
    }

    @Test
    fun `sem demonstracao a sessao de demonstracao antiga e encerrada`() {
        assertTrue(EntradaDeDemonstracao.encerrarSessaoAntiga(emDemonstracao = true, disponivel = false))
        assertFalse(EntradaDeDemonstracao.encerrarSessaoAntiga(emDemonstracao = false, disponivel = false))
        assertFalse(EntradaDeDemonstracao.encerrarSessaoAntiga(emDemonstracao = true, disponivel = true))
    }

    @Test
    fun `quem nao tem conta vai ao formulario do site`() {
        val producao = EnderecosDoSite("https://app.bopra.com.br")
        assertEquals("https://bopra.com.br/#contato", producao.pedidoDeConta)
        assertEquals("bopra.com.br", producao.siteParaLer)
        assertEquals("http://10.0.2.2:4173/#contato", EnderecosDoSite("http://10.0.2.2:4173/").pedidoDeConta)
    }
}
