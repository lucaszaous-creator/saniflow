package br.com.saniflow.core

import br.com.saniflow.core.appcc.CatalogoAppcc
import br.com.saniflow.core.appcc.EntradaAppcc
import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.appcc.PlanoAppcc
import br.com.saniflow.core.ficha.Alergenico
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.IngredienteDaFicha
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.ficha.PassoDePreparo
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Dinheiro
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.FaixaTemperatura
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Preco
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.core.modelo.UnidadeDeMedida
import br.com.saniflow.core.validade.RegraDeValidade
import br.com.saniflow.core.validade.UnidadeDePrazo
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PlanoAppccTest {

    private val catalogo = CatalogoAppcc.padrao

    // ── Casos compartilhados com o portal (api/test/appcc.test.js) ────────

    @Suppress("UNCHECKED_CAST")
    private fun m(v: Any?) = v as Map<String, Any?>

    @Suppress("UNCHECKED_CAST")
    private fun l(v: Any?) = (v as List<Any?>)

    private fun entrada(e: Map<String, Any?>): EntradaAppcc {
        val u = m(e["unidade"])
        return EntradaAppcc(
            unidade = EntradaAppcc.Unidade(u["id"] as String, u["nome"] as String, u["uf"] as String?, u["segmento"] as String?),
            fichas = l(e["fichas"]).map(::m).map { f ->
                EntradaAppcc.Ficha(
                    id = f["id"] as String, nome = f["nome"] as String, conservacao = f["conservacao"] as String?,
                    validadeEmDias = (f["validadeEmDias"] as Double?)?.toInt(),
                    passos = l(f["passos"]).map(::m).map { EntradaAppcc.Passo(it["descricao"] as String, it["critico"] == true) },
                    ingredientes = l(f["ingredientes"]).map(::m).map { EntradaAppcc.Ingrediente(it["nome"] as String, it["insumoId"] as String?) },
                    ativa = f["ativa"] != false
                )
            },
            insumos = l(e["insumos"]).map(::m).map { EntradaAppcc.Insumo(it["id"] as String, it["nome"] as String, l(it["alergenicos"]).map { a -> a as String }) },
            equipamentos = l(e["equipamentos"]).map(::m).map {
                EntradaAppcc.Equipamento(it["id"] as String, it["nome"] as String, it["minimo"] as Double?, it["maximo"] as Double?, l(it["turnos"]).map { t -> t as String }, it["ativo"] != false)
            },
            produtos = l(e["produtos"]).map(::m).map { p ->
                EntradaAppcc.Produto(
                    p["id"] as String, p["nome"] as String, p["fichaId"] as String?,
                    m(p["regras"]).mapValues { (_, r) -> EntradaAppcc.Regra((m(r)["quantidade"] as Double).toInt(), m(r)["unidade"] as String) },
                    p["ativo"] != false
                )
            }
        )
    }

    /** O mesmo recorte que o teste do portal compara. */
    private fun resumo(p: PlanoAppcc): Map<String, Any?> = mapOf(
        "normaSp" to p.normaSp,
        "impressao" to p.impressao,
        "etapas" to p.etapas.map { e ->
            mapOf(
                "id" to e.id, "numero" to e.numero, "produtos" to e.produtos, "equipamentos" to e.equipamentos,
                "respostas" to e.decisao.respostas, "noBopra" to e.monitoramento.noBopra,
                "limites" to e.limites.map { "${it.valor} | ${it.fonte}${it.aPartirDe?.let { d -> " | a partir de $d" } ?: ""}" },
                "alergenicos" to e.perigos.filter { it.alergenico }.joinToString("") { it.descricao }
            )
        },
        "produtos" to p.produtos.map {
            mapOf("nome" to it.nome, "tipo" to it.tipo, "familia" to it.familia, "servico" to it.servico, "alergenicos" to it.alergenicos,
                "fatos" to it.fatos, "passosCriticos" to it.passosCriticos, "fluxo" to it.fluxo)
        },
        "familias" to p.familias.map { mapOf("chave" to it.chave, "produtos" to it.produtos, "fluxo" to it.fluxo) },
        "equipamentos" to p.equipamentos.map { "${it.nome} | ${it.faixa} | ${it.uso ?: "-"} | ${it.turnos}" },
        "pendencias" to p.pendencias.map { "${it.codigo} | ${it.tipo} | ${it.alvoTipo}:${it.alvoId ?: ""} | ${it.texto}" }
    )

    @Test
    fun `casos compartilhados com o portal dao o mesmo plano`() {
        val arquivo = m(JsonSimples.ler(checkNotNull(javaClass.getResource("/appcc-casos.json")).readText()))
        assertEquals(catalogo.versao, arquivo["catalogo"], "os casos foram gerados com outra versão do catálogo")
        val casos = l(arquivo["casos"]).map(::m)
        assertEquals(5, casos.size)
        for (caso in casos) {
            val plano = PlanoAppcc.gerar(entrada(m(caso["entrada"])), LocalDate.parse(caso["data"] as String), catalogo)
            val esperado = m(caso["esperado"])
            val obtido = resumo(plano)
            // Campo a campo, para a falha apontar onde os dois geradores divergem.
            for (chave in esperado.keys) assertEquals(esperado[chave], obtido[chave], "${caso["nome"]}: $chave")
        }
    }

    // ── Regras do plano ───────────────────────────────────────────────────

    private val hoje = LocalDate.of(2026, 10, 28)
    private fun casoSp(): EntradaAppcc {
        val arquivo = m(JsonSimples.ler(checkNotNull(javaClass.getResource("/appcc-casos.json")).readText()))
        return entrada(m(m(l(arquivo["casos"]).first())["entrada"]))
    }

    @Test
    fun `etapas que eliminam o perigo sao PCC pela P2 e a guarda de pronto para consumo pela P4`() {
        val plano = PlanoAppcc.gerar(casoSp(), hoje, catalogo)
        val por = plano.etapas.associateBy { it.id }
        listOf("coccao", "resfriamento", "reaquecimento", "higienizacao_hortifruti").forEach {
            assertTrue(por.getValue(it).pcc, it)
            assertTrue(por.getValue(it).decisao.respostas.startsWith("P1 sim: há medida de controle. P2 sim"), it)
        }
        assertFalse(por.getValue("porcionamento").pcc, "porcionamento fica nos pré-requisitos")
        assertFalse(por.getValue("armazenamento_congelado").pcc, "congelado não multiplica: P3 não")
        val guarda = por.getValue("armazenamento_refrigerado")
        assertTrue(guarda.pcc)
        assertTrue("Mousse de maracujá" in guarda.decisao.respostas, "a mousse não passa por etapa que elimine o perigo")
        assertEquals((1..plano.pccs.size).map { "PCC $it" }, plano.pccs.map { it.numero })
    }

    @Test
    fun `limites de SP seguem a vigencia da CVS 3 de 2026`() {
        val antes = PlanoAppcc.gerar(casoSp(), hoje, catalogo).etapas.first { it.id == "coccao" }.limites
        assertTrue(antes.any { it.valor == "74 °C ou mais" && it.aPartirDe == null })
        assertTrue(antes.any { it.valor == "75 °C ou mais" && it.aPartirDe == "01/02/2027" })
        val depois = PlanoAppcc.gerar(casoSp(), LocalDate.of(2027, 2, 1), catalogo).etapas.first { it.id == "coccao" }.limites
        assertFalse(depois.any { it.valor == "74 °C ou mais" }, "CVS 5/2013 deixa de valer em 01/02/2027")
        assertTrue(depois.any { it.valor == "75 °C ou mais" && it.aPartirDe == null })
    }

    @Test
    fun `mesma entrada da o mesmo plano e a impressao acompanha o cadastro`() {
        val e = casoSp()
        assertEquals(PlanoAppcc.gerar(e, hoje, catalogo), PlanoAppcc.gerar(e, hoje, catalogo))
        val sem = e.copy(fichas = e.fichas.filter { it.id != "f-salada" })
        assertNotEquals(PlanoAppcc.gerar(e, hoje, catalogo).impressao, PlanoAppcc.gerar(sem, hoje, catalogo).impressao)
    }

    @Test
    fun `utilidades iguais as do portal`() {
        assertEquals("cozinhe ate 75 c sirva quente", PlanoAppcc.normalizar("  Cozinhe até 75 °C, SIRVA-QUENTE!  "))
        assertTrue(PlanoAppcc.casa(listOf("cozinh*"), PlanoAppcc.normalizar("Cozinhe o arroz")))
        assertFalse(PlanoAppcc.casa(listOf("asse"), PlanoAppcc.normalizar("Passe a massa")))
        assertEquals("811c9dc5", PlanoAppcc.fnv1a(""))
        assertEquals("-18", PlanoAppcc.numero(-18.0))
        assertEquals("2,5", PlanoAppcc.numero(2.5))
        assertEquals("mínimo 60 °C", PlanoAppcc.faixa(60.0, null))
    }

    // ── A partir do cadastro do app (tipos do domínio) ────────────────────

    @Test
    fun `cadastro do app vira plano com a rotina de medicao do equipamento`() {
        val u = Unidade(Id("u"), "Cozinha Central", Segmento.RESTAURANTE, uf = "MG")
        val farinha = Insumo(Id("i-farinha"), "Farinha", Preco(Dinheiro(500), Quantidade(1.0, UnidadeDeMedida.QUILO)), alergenicos = setOf(Alergenico.TRIGO))
        val ficha = FichaTecnica(
            id = Id("f-bolo"), unidadeId = u.id, nome = "Bolo de cenoura", porcoes = 10, rendimento = Quantidade(1.0, UnidadeDeMedida.QUILO),
            conservacao = Conservacao.AMBIENTE,
            ingredientes = listOf(IngredienteDaFicha(farinha.id, "Farinha", Quantidade(300.0, UnidadeDeMedida.GRAMA))),
            modoDePreparo = listOf(PassoDePreparo(2, "Asse por 40 minutos", pontoCritico = true), PassoDePreparo(1, "Misture tudo"))
        )
        val camara = Equipamento(Id("e1"), u.id, "Câmara fria", FaixaTemperatura(0.0, 5.0), setOf(Turno.TARDE, Turno.MANHA))
        val produto = Produto(Id("p1"), u.id, "Requeijão", regras = mapOf(Conservacao.RESFRIADO to RegraDeValidade(7, UnidadeDePrazo.DIAS)))
        val plano = PlanoAppcc.gerar(u, listOf(ficha), listOf(camara), listOf(produto), listOf(farinha), hoje)

        assertNull(plano.normaSp)
        val bolo = plano.produtos.first { it.nome == "Bolo de cenoura" }
        assertEquals(listOf("trigo"), bolo.alergenicos)
        assertEquals(listOf("Asse por 40 minutos"), bolo.passosCriticos)
        assertEquals("quente", bolo.servico)
        assertTrue(plano.etapas.first { it.id == "coccao" }.pcc)
        assertEquals(
            "Medição de temperatura no Bopra: Câmara fria (0 a 5 °C; manhã e tarde).",
            plano.etapas.first { it.id == "armazenamento_refrigerado" }.monitoramento.noBopra
        )
        assertTrue(plano.pendencias.any { it.codigo == "VALIDADE_ACIMA_DO_LIMITE" && it.alvoId == "p1" })
        val arquivada = PlanoAppcc.gerar(u, listOf(ficha), listOf(camara), emptyList(), listOf(farinha), hoje, fichasArquivadas = setOf("f-bolo"))
        assertTrue(arquivada.pendencias.any { it.codigo == "SEM_FICHAS" })
    }

    @Test
    fun `catalogo empacotado traz as 16 etapas e a virada de SP num lugar so`() {
        assertEquals(16, catalogo.etapas.size)
        assertEquals("2027-01-31", catalogo.normas.getValue("CVS5").vigenteAte)
        assertEquals("2027-02-01", catalogo.normas.getValue("CVS3").vigenteDe)
        assertEquals(12, catalogo.mesesDeValidade)
    }
}
