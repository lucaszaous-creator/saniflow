package br.com.saniflow.core

import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.appcc.obj
import br.com.saniflow.core.appcc.objetos
import br.com.saniflow.core.appcc.texto
import br.com.saniflow.core.appcc.textoOuNulo
import br.com.saniflow.core.appcc.textos
import br.com.saniflow.core.etiqueta.DadosDaEtiqueta
import br.com.saniflow.core.etiqueta.EtiquetaEmPdf
import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import br.com.saniflow.core.etiqueta.PrazoDaEtiqueta
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class EtiquetaEmPdfTest {

    private val arquivo = JsonSimples.ler(checkNotNull(javaClass.getResource("/etiqueta-casos.json")).readText()) as Map<String, Any?>

    /** A mesma tabela que o portal confere (api/test/etiquetas.test.js). */
    @Test
    fun `casos compartilhados com o portal`() {
        val casos = arquivo.objetos("casos")
        assertEquals(8, casos.size)
        for (caso in casos) {
            val d = caso.obj("dados")
            val dados = DadosDaEtiqueta(
                nomeDaUnidade = d.texto("nomeDaUnidade"),
                nomeDoProduto = d.texto("nomeDoProduto"),
                codigoDoLote = d.texto("codigoDoLote"),
                manipuladoEmIso = d.texto("manipuladoEmIso"),
                venceEmIso = d.texto("venceEmIso"),
                conservacao = d.texto("conservacao"),
                responsavelNome = d.texto("responsavelNome"),
                responsavelRegistro = d.textoOuNulo("responsavelRegistro"),
                alergenicos = d.textos("alergenicos"),
                podeConter = d.textos("podeConter"),
                normas = d.texto("normas"),
                aposDescongelar = (d["aposDescongelar"] as? Map<*, *>)?.let {
                    PrazoDaEtiqueta((it["quantidade"] as Double).toInt(), it["unidade"] as String)
                },
                congeladoEmIso = d.textoOuNulo("congeladoEmIso")
            )
            val conteudo = EtiquetaEmPdf.conteudo(dados, FormatoDeEtiqueta.valueOf(caso.texto("formato")))
            val esperado = caso.obj("conteudo")
            val nome = caso.texto("nome")
            assertEquals(esperado.texto("cabecalho"), conteudo.cabecalho, nome)
            assertEquals(esperado.textos("titulo"), conteudo.titulo, nome)
            @Suppress("UNCHECKED_CAST")
            val campos = (esperado["campos"] as List<List<String>>).map { it[0] to it[1] }
            assertEquals(campos, conteudo.campos.map { it.rotulo to it.valor }, nome)
            assertEquals(esperado.textos("alergicos"), conteudo.alergicos, nome)
            assertEquals(esperado.texto("rodape"), conteudo.rodape, nome)
            assertEquals(esperado.textos("avisos"), conteudo.avisos, nome)
        }
    }

    @Test
    fun `formatos iguais aos do portal e a folha cabe no A4`() {
        val formatos = arquivo.obj("formatos")
        assertEquals(FormatoDeEtiqueta.entries.map { it.name }, formatos.keys.toList())
        for (formato in FormatoDeEtiqueta.entries) {
            val f = formatos.obj(formato.name)
            assertEquals(f["larguraMm"] as Double, formato.larguraMm, formato.name)
            assertEquals(f["alturaMm"] as Double, formato.alturaMm, formato.name)
            assertEquals((f["colunas"] as Double).toInt(), formato.colunas, formato.name)
            assertEquals((f["linhas"] as Double).toInt(), formato.linhas, formato.name)
            assertEquals((f["limiteDoTitulo"] as Double).toInt(), formato.limiteDoTitulo, formato.name)
            assertEquals((f["limiteDaLinha"] as Double).toInt(), formato.limiteDaLinha, formato.name)
            if (formato.emFolhaA4) {
                val direita = formato.margemEsquerdaMm + (formato.colunas - 1) * formato.passoHorizontalMm + formato.larguraMm
                val base = formato.margemSuperiorMm + (formato.linhas - 1) * formato.passoVerticalMm + formato.alturaMm
                assertTrue(direita <= FormatoDeEtiqueta.LARGURA_A4_MM, "${formato.name} passa da largura do A4")
                assertTrue(base <= FormatoDeEtiqueta.ALTURA_A4_MM, "${formato.name} passa da altura do A4")
            }
        }
    }

    @Test
    fun `responsavel sai igual ao da etiqueta termica`() {
        val autoria = Autoria(Id("a"), "Ana Maria Ribeiro", "CRN-3 12345", Instant.EPOCH)
        assertEquals(autoria.rotuloEtiqueta(), EtiquetaEmPdf.rotuloDoResponsavel("Ana Maria Ribeiro", "CRN-3 12345"))
        assertEquals(Autoria(Id("a"), "Júlia", null, Instant.EPOCH).rotuloEtiqueta(), EtiquetaEmPdf.rotuloDoResponsavel("Júlia", null))
    }

    @Test
    fun `alergicos do produto vem das fichas vigentes e somem sem ficha`() {
        val insumos = mapOf(
            "leite" to EtiquetaEmPdf.InsumoDaEtiqueta(listOf("LEITE"), emptyList()),
            "farinha" to EtiquetaEmPdf.InsumoDaEtiqueta(listOf("TRIGO"), listOf("SOJA", "LEITE")),
            "ovo" to EtiquetaEmPdf.InsumoDaEtiqueta(listOf("OVOS"), emptyList())
        )
        val v1 = EtiquetaEmPdf.FichaDaEtiqueta("f1", null, listOf("leite", "ovo"))
        val v2 = EtiquetaEmPdf.FichaDaEtiqueta("f2", "f1", listOf("leite", "farinha"))
        assertEquals(listOf("LEITE", "TRIGO") to listOf("SOJA"), EtiquetaEmPdf.alergicosDoProduto(listOf(v1, v2), insumos))
        assertEquals(emptyList<String>() to emptyList(), EtiquetaEmPdf.alergicosDoProduto(emptyList(), insumos))
    }
}
