package br.com.saniflow.core

import br.com.saniflow.core.appcc.CatalogoAppcc
import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.boaspraticas.CatalogoDeBoasPraticas
import br.com.saniflow.core.boaspraticas.EntradaBoasPraticas
import br.com.saniflow.core.boaspraticas.ManualDeBoasPraticas
import br.com.saniflow.core.ficha.Alergenico
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.IngredienteDaFicha
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.ficha.PassoDePreparo
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Dinheiro
import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.FaixaTemperatura
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Preco
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.TipoDocumento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.core.modelo.UnidadeDeMedida
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class ManualDeBoasPraticasTest {

    private val catalogo = CatalogoDeBoasPraticas.padrao

    // ── Casos compartilhados com o portal (api/test/boas-praticas.test.js) ──

    @Suppress("UNCHECKED_CAST")
    private fun m(v: Any?) = v as Map<String, Any?>

    @Suppress("UNCHECKED_CAST")
    private fun l(v: Any?) = (v as List<Any?>?) ?: emptyList()

    private fun s(v: Any?) = v as String?

    private fun entrada(e: Map<String, Any?>): EntradaBoasPraticas {
        val u = m(e["unidade"])
        val rt = e["responsavelTecnica"]?.let(::m)
        return EntradaBoasPraticas(
            unidade = EntradaBoasPraticas.Unidade(s(u["id"])!!, s(u["nome"])!!, s(u["cnpj"]), s(u["endereco"]), s(u["municipio"]), s(u["uf"]), s(u["segmento"]), s(u["responsavelLocal"])),
            responsavelTecnica = rt?.let { EntradaBoasPraticas.Responsavel(s(it["nome"]), s(it["registro"])) },
            consultoria = s(e["consultoria"]),
            equipamentos = l(e["equipamentos"]).map(::m).map {
                EntradaBoasPraticas.Equipamento(s(it["id"])!!, s(it["nome"])!!, it["minimo"] as Double?, it["maximo"] as Double?, l(it["turnos"]).map { t -> t as String }, it["ativo"] != false)
            },
            fornecedores = l(e["fornecedores"]).map(::m).map { f ->
                EntradaBoasPraticas.Fornecedor(s(f["id"])!!, s(f["nome"])!!, l(f["categorias"]).map { it as String },
                    l(f["documentos"]).map(::m).map { EntradaBoasPraticas.DocumentoDoFornecedor(s(it["tipo"])!!, s(it["validade"])) }, f["ativo"] != false)
            },
            fichas = l(e["fichas"]).map(::m).map {
                EntradaBoasPraticas.Ficha(s(it["id"])!!, s(it["nome"])!!, s(it["conservacao"]), l(it["passosCriticos"]).map { p -> p as String }, it["ativa"] != false)
            },
            insumos = l(e["insumos"]).map(::m).map { EntradaBoasPraticas.Insumo(s(it["id"])!!, s(it["nome"])!!, l(it["alergenicos"]).map { a -> a as String }) },
            documentos = l(e["documentos"]).map(::m).map {
                EntradaBoasPraticas.Documento(s(it["id"])!!, s(it["titulo"])!!, s(it["tipo"])!!, (it["versao"] as Double?)?.toInt() ?: 1,
                    s(it["emitidoEm"]), s(it["venceEm"]), it["substituido"] == true)
            },
            turnos = l(e["turnos"]).map { it as String },
            complementos = (e["complementos"]?.let(::m) ?: emptyMap()).mapValues { it.value as String }
        )
    }

    /** O mesmo recorte que o teste do portal compara. */
    private fun resumo(r: ManualDeBoasPraticas): Map<String, Any?> = mapOf(
        "normaSp" to r.normaSp,
        "normas" to r.normas.map { "${it.id} | ${it.rotulo} | ${it.situacao ?: ""}" },
        "pendencias" to r.pendencias.map { "${it.codigo} | ${it.tipo} | ${it.alvoTipo}:${it.alvoId ?: ""} | ${it.texto}" },
        "documentos" to r.documentos.map { d ->
            mapOf(
                "id" to d.id, "tipo" to d.tipo, "numero" to d.numero.toString(), "titulo" to d.titulo, "impressao" to d.impressao,
                "secoes" to d.secoes.map { s ->
                    mapOf(
                        "id" to s.id, "titulo" to s.titulo, "numerada" to s.numerada, "paragrafos" to s.paragrafos,
                        "tabela" to s.tabela?.let { t -> listOf(t.colunas.joinToString(" | ")) + t.linhas.map { it.joinToString(" | ") } + "vazio: ${t.vazio}" },
                        "complementos" to s.complementos.map { "${it.chave} | ${it.rotulo} | ${it.valor ?: ""}" }
                    )
                }
            )
        }
    )

    private fun casos(): List<Map<String, Any?>> {
        val arquivo = m(JsonSimples.ler(checkNotNull(javaClass.getResource("/boas-praticas-casos.json")).readText()))
        assertEquals(catalogo.versao, arquivo["catalogo"], "os casos foram gerados com outra versão dos modelos")
        return l(arquivo["casos"]).map(::m)
    }

    @Test
    fun `casos compartilhados com o portal dao o mesmo manual e os mesmos POPs`() {
        val casos = casos()
        assertEquals(4, casos.size)
        for (caso in casos) {
            val r = ManualDeBoasPraticas.gerar(entrada(m(caso["entrada"])), LocalDate.parse(caso["data"] as String), catalogo)
            val esperado = m(caso["esperado"])
            val obtido = resumo(r)
            for (chave in listOf("normaSp", "normas", "pendencias")) assertEquals(esperado[chave], obtido[chave], "${caso["nome"]}: $chave")
            // Documento a documento e seção a seção, para a falha apontar onde os dois geradores divergem.
            val docsEsperados = l(esperado["documentos"]).map(::m)
            @Suppress("UNCHECKED_CAST") val docsObtidos = obtido["documentos"] as List<Map<String, Any?>>
            assertEquals(docsEsperados.size, docsObtidos.size, "${caso["nome"]}: documentos")
            docsEsperados.zip(docsObtidos).forEach { (de, dob) ->
                for (k in listOf("id", "tipo", "numero", "titulo")) assertEquals(de[k], dob[k], "${caso["nome"]} / ${de["id"]}: $k")
                l(de["secoes"]).zip(l(dob["secoes"])).forEach { (se, so) -> assertEquals(se, so, "${caso["nome"]} / ${de["id"]} / ${m(se)["id"]}") }
                assertEquals(de["impressao"], dob["impressao"], "${caso["nome"]} / ${de["id"]}: impressao")
            }
        }
    }

    // ── Regras ──────────────────────────────────────────────────────────────

    private val hoje = LocalDate.of(2026, 10, 30)
    private fun casoSp() = entrada(m(casos().first()["entrada"]))

    @Test
    fun `manual e os 4 POPs obrigatorios da RDC 216 com os tipos de Documentos`() {
        val r = ManualDeBoasPraticas.gerar(casoSp(), hoje, catalogo)
        assertEquals("MANUAL_BOAS_PRATICAS", r.manual.tipo)
        assertEquals(14, r.manual.secoes.size)
        assertEquals(listOf(1, 2, 3, 4), r.pops.map { it.numero })
        assertTrue(r.pops.all { it.tipo == "POP" })
        val secoesDoPop = listOf("objetivo", "campo", "responsaveis", "frequencia", "procedimento", "monitoramento", "acaoCorretiva", "verificacao", "registros")
        r.pops.forEach { pop -> secoesDoPop.forEach { id -> assertTrue(pop.secoes.first { it.id == id }.paragrafos.isNotEmpty(), "${pop.id}: $id") } }
        assertTrue(r.pops.first().secoes.first { it.id == "procedimento" }.numerada)
    }

    @Test
    fun `SP muda com a vigencia da CVS 3 de 2026 e a capital soma a SMS 2619`() {
        val antes = ManualDeBoasPraticas.gerar(casoSp(), hoje, catalogo)
        assertEquals(listOf("RDC216", "CVS5", "CVS3"), antes.normas.map { it.id })
        assertEquals("a partir de 01/02/2027", antes.normas.first { it.id == "CVS3" }.situacao)
        val depois = ManualDeBoasPraticas.gerar(casoSp(), LocalDate.of(2027, 2, 1), catalogo)
        assertEquals(listOf("RDC216", "CVS3"), depois.normas.map { it.id }, "CVS 5/2013 deixa de valer em 01/02/2027")
        val capital = casoSp().let { it.copy(unidade = it.unidade.copy(municipio = "São Paulo")) }
        assertTrue(ManualDeBoasPraticas.gerar(capital, hoje, catalogo).normas.any { it.id == "SMS2619" })
        val fora = casoSp().let { it.copy(unidade = it.unidade.copy(uf = "RJ", municipio = "Rio de Janeiro")) }
        val textoFora = ManualDeBoasPraticas.gerar(fora, hoje, catalogo).documentos.flatMap { d -> d.secoes.flatMap { it.paragrafos } }.joinToString(" ")
        assertFalse("CVS" in textoFora || "SMS" in textoFora, "fora de SP, nada das portarias paulistas")
    }

    @Test
    fun `a impressao segue o cadastro e ignora a RT e o texto dela`() {
        val e = casoSp()
        val base = ManualDeBoasPraticas.gerar(e, hoje, catalogo)
        assertEquals(base, ManualDeBoasPraticas.gerar(e, hoje, catalogo))
        val outraRt = ManualDeBoasPraticas.gerar(e.copy(responsavelTecnica = EntradaBoasPraticas.Responsavel("Outra", "CRN-1 1"), complementos = emptyMap()), hoje, catalogo)
        assertEquals(base.documentos.map { it.impressao }, outraRt.documentos.map { it.impressao })
        val semFreezer = ManualDeBoasPraticas.gerar(e.copy(equipamentos = e.equipamentos.filter { it.id != "e2" }), hoje, catalogo)
        assertNotEquals(base.manual.impressao, semFreezer.manual.impressao)
        assertEquals(base.pops.first { it.numero == 2 }.impressao, semFreezer.pops.first { it.numero == 2 }.impressao, "o POP de pragas não usa os equipamentos")
    }

    @Test
    fun `cadastro do app vira manual com equipamentos, fichas e laudos`() {
        val u = Unidade(Id("u"), "Cozinha Central", Segmento.RESTAURANTE, cnpj = "11222333000181", municipio = "Belo Horizonte", uf = "MG", responsavelLocal = "Rita")
        val trigo = Insumo(Id("i1"), "Farinha", Preco(Dinheiro(500), Quantidade(1.0, UnidadeDeMedida.QUILO)), alergenicos = setOf(Alergenico.TRIGO))
        val ficha = FichaTecnica(
            id = Id("f1"), unidadeId = u.id, nome = "Bolo", porcoes = 10, rendimento = Quantidade(1.0, UnidadeDeMedida.QUILO), conservacao = Conservacao.AMBIENTE,
            ingredientes = listOf(IngredienteDaFicha(trigo.id, "Farinha", Quantidade(300.0, UnidadeDeMedida.GRAMA))),
            modoDePreparo = listOf(PassoDePreparo(2, "Asse por 40 minutos", pontoCritico = true), PassoDePreparo(1, "Misture tudo"))
        )
        val camara = Equipamento(Id("e1"), u.id, "Câmara fria", FaixaTemperatura(0.0, 5.0), setOf(Turno.TARDE, Turno.MANHA))
        val caixaAntiga = Documento(Id("d1"), u.id, "Caixa 2025", TipoDocumento.LAUDO_LIMPEZA_CAIXA, 1, LocalDate.of(2025, 1, 1), LocalDate.of(2025, 7, 1), null)
        val caixa = Documento(Id("d2"), u.id, "Caixa 2026", TipoDocumento.LAUDO_LIMPEZA_CAIXA, 2, LocalDate.of(2026, 9, 1), LocalDate.of(2027, 3, 1), null, substituiVersao = Id("d1"))
        val manualAntigo = Documento(Id("d3"), u.id, "Manual de Boas Práticas · Cozinha Central", TipoDocumento.MANUAL_BOAS_PRATICAS, 1, LocalDate.of(2026, 1, 1), null, null)
        val r = ManualDeBoasPraticas.gerar(u, listOf(camara), listOf(ficha), listOf(trigo), listOf(caixaAntiga, caixa, manualAntigo),
            fornecedores = emptyList(), responsavelTecnica = EntradaBoasPraticas.Responsavel("Ana", "CRN-9 1"), consultoria = null, data = hoje)

        val paragrafos = r.manual.secoes.flatMap { it.paragrafos }
        assertTrue(paragrafos.any { "nos turnos de manhã e tarde" in it })
        assertTrue(paragrafos.any { "«Caixa 2026»" in it && "válido até 01/03/2027" in it })
        assertTrue(paragrafos.any { "Alergênicos cadastrados nos insumos desta unidade: trigo." in it })
        assertEquals(listOf("Bolo", "Temperatura ambiente", "Asse por 40 minutos"), r.manual.secoes.first { it.id == "preparo" }.tabela!!.linhas.single())
        assertTrue(r.pendencias.none { it.codigo.startsWith("SEM_LIMPEZA") || it.codigo.startsWith("LIMPEZA") })
        assertTrue(r.pendencias.any { it.codigo == "SEM_FORNECEDORES" })
        val semFicha = ManualDeBoasPraticas.gerar(u, listOf(camara), listOf(ficha), listOf(trigo), emptyList(), emptyList(), null, null, hoje, fichasArquivadas = setOf("f1"))
        assertTrue(semFicha.pendencias.any { it.codigo == "SEM_FICHAS" })
        assertTrue(semFicha.pendencias.any { it.codigo == "RT_SEM_NOME" })
    }

    @Test
    fun `datas de SP num lugar so e iguais as do catalogo do APPCC`() {
        assertEquals(CatalogoAppcc.padrao.normas.getValue("CVS5").vigenteAte, catalogo.normas.getValue("CVS5").vigenteAte)
        assertEquals(CatalogoAppcc.padrao.normas.getValue("CVS3").vigenteDe, catalogo.normas.getValue("CVS3").vigenteDe)
        assertEquals(12, catalogo.mesesDeValidade)
    }

    @Test
    fun `utilidades iguais as do portal`() {
        assertEquals("11.222.333/0001-81", ManualDeBoasPraticas.cnpj(" 11222333000181 "))
        assertEquals("123", ManualDeBoasPraticas.cnpj("123"))
        assertEquals("a, b e c", ManualDeBoasPraticas.juntarE(listOf("a", "b", "c")))
        assertEquals("até 31/01/2027 e {x}", ManualDeBoasPraticas.preencher("até {cvs5Fim} e {x}", mapOf("cvs5Fim" to "31/01/2027")))
    }
}
