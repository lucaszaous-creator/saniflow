package br.com.saniflow.core

import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.appcc.objetos
import br.com.saniflow.core.appcc.texto
import br.com.saniflow.core.appcc.textoOuNulo
import br.com.saniflow.core.appcc.textos
import br.com.saniflow.core.ocorrencia.CategoriaDeOcorrencia
import br.com.saniflow.core.ocorrencia.RegraDaOcorrencia
import br.com.saniflow.core.ocorrencia.SituacaoDaOcorrencia
import br.com.saniflow.core.painel.GravidadeDoAlerta
import br.com.saniflow.core.painel.PrecisaDeAtencao
import br.com.saniflow.core.painel.TipoDeAlerta
import java.time.LocalDateTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Ocorrências e reclamações (G8): a mesma tabela que o portal confere (api/test/ocorrencias.test.js). */
class OcorrenciaTest {

    @Suppress("UNCHECKED_CAST")
    private val arquivo = JsonSimples.ler(checkNotNull(javaClass.getResource("/ocorrencias-casos.json")).readText()) as Map<String, Any?>
    private val agora = (arquivo["agoraMillis"] as Double).toLong()

    @Test
    fun `registro novo segue os casos compartilhados`() {
        val casos = arquivo.objetos("registros")
        assertEquals(8, casos.size)
        for (caso in casos) {
            val motivo = RegraDaOcorrencia.erroNoRegistro(
                caso.textoOuNulo("categoria"), caso.texto("descricao"),
                (caso["ocorridoEmMillis"] as Double).toLong(), agora, caso.textos("lotes")
            )
            assertEquals(caso.textoOuNulo("motivo"), motivo, caso.texto("nome"))
        }
    }

    @Test
    fun `grafo de situacoes so da gestao e conclusao para encerrar`() {
        for (caso in arquivo.objetos("transicoes")) {
            val motivo = RegraDaOcorrencia.erroNaMudanca(
                SituacaoDaOcorrencia.valueOf(caso.texto("antes")), SituacaoDaOcorrencia.valueOf(caso.texto("depois")),
                caso["gestao"] as Boolean, caso.textoOuNulo("conclusao")
            )
            assertEquals(caso.textoOuNulo("motivo"), motivo, "${caso.texto("antes")} → ${caso.texto("depois")} gestão=${caso["gestao"]}")
        }
        for (caso in arquivo.objetos("proximas")) {
            assertEquals(caso.textos("situacoes"),
                RegraDaOcorrencia.proximas(SituacaoDaOcorrencia.valueOf(caso.texto("atual")), caso["gestao"] as Boolean).map { it.name })
        }
    }

    @Test
    fun `categorias e frases iguais as do portal`() {
        @Suppress("UNCHECKED_CAST")
        val categorias = arquivo["categorias"] as Map<String, Any?>
        assertEquals(categorias.keys.toList(), CategoriaDeOcorrencia.entries.map { it.name })
        CategoriaDeOcorrencia.entries.forEach { assertEquals(categorias[it.name], it.rotulo) }
        @Suppress("UNCHECKED_CAST")
        val mensagens = arquivo["mensagens"] as Map<String, Any?>
        mensagens.forEach { (motivo, frase) -> assertEquals(frase, RegraDaOcorrencia.mensagem(motivo), motivo) }
        assertTrue(CategoriaDeOcorrencia.SUSPEITA_DTA.grave && CategoriaDeOcorrencia.CORPO_ESTRANHO.grave)
        assertTrue(!CategoriaDeOcorrencia.FALTA_ENERGIA_AGUA.grave)
    }

    @Test
    fun `precisa de atencao conta as ocorrencias sem encerramento`() {
        val momento = LocalDateTime.of(2026, 10, 29, 9, 0)
        assertTrue(PrecisaDeAtencao.alertas(emptyList(), emptyList(), emptyList(), emptyList(), momento).isEmpty())
        val leve = PrecisaDeAtencao.alertas(emptyList(), emptyList(), emptyList(), emptyList(), momento,
            listOf(CategoriaDeOcorrencia.FALTA_ENERGIA_AGUA)).single()
        assertEquals(TipoDeAlerta.OCORRENCIAS, leve.tipo)
        assertEquals("1", leve.valor)
        assertEquals("ocorrência sem encerramento", leve.rotulo)
        assertEquals(GravidadeDoAlerta.ATENCAO, leve.gravidade)
        val grave = PrecisaDeAtencao.alertas(emptyList(), emptyList(), emptyList(), emptyList(), momento,
            listOf(CategoriaDeOcorrencia.OUTRO, CategoriaDeOcorrencia.SUSPEITA_DTA)).single()
        assertEquals("ocorrências sem encerramento", grave.rotulo)
        assertEquals(GravidadeDoAlerta.CRITICA, grave.gravidade)
    }
}
