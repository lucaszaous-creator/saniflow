package br.com.saniflow.core

import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.appcc.objetos
import br.com.saniflow.core.appcc.texto
import br.com.saniflow.core.appcc.textoOuNulo
import br.com.saniflow.core.appcc.textos
import br.com.saniflow.core.cadastro.RascunhoDeRoteiro
import br.com.saniflow.core.cadastro.ValidacaoDeRoteiro
import br.com.saniflow.core.checklist.CondicoesDoRoteiro
import br.com.saniflow.core.checklist.EncerramentoDaVisita
import br.com.saniflow.core.checklist.FaixaDeConformidade
import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Anexo
import br.com.saniflow.core.modelo.CondicaoDoItem
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.core.relatorio.RelatorioDeVisita
import java.time.Instant
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * G1 (peso e item crítico) e G2 (regras nos modelos). As tabelas de
 * `nota-da-visita-casos.json` e `condicoes-casos.json` são as mesmas que a API
 * e o portal conferem (api/test/nota-da-visita.test.js).
 */
class NotaDaVisitaTest {

    private val agora = Instant.parse("2026-10-28T12:00:00Z")

    @Suppress("UNCHECKED_CAST")
    private fun arquivo(nome: String) = JsonSimples.ler(checkNotNull(javaClass.getResource(nome)).readText(Charsets.UTF_8)) as Map<String, Any?>

    /** Item no formato do contrato do modelo, como o app lê do snapshot. */
    @Suppress("UNCHECKED_CAST")
    private fun item(json: Map<String, Any?>) = ItemDeRoteiro(
        id = Id(json.texto("id")),
        ordem = (json["ordem"] as Double).toInt(),
        bloco = "Geral",
        titulo = "Item ${json.texto("id")}",
        texto = "Texto",
        tipo = TipoDeItem.deCodigo(json.textoOuNulo("tipo")),
        peso = (json["peso"] as? Double)?.toInt() ?: 1,
        critico = json["critico"] == true,
        condicoes = json.objetos("condicoes").map { c ->
            val quando = c["quando"] as Map<String, Any?>
            val entao = c["entao"] as Map<String, Any?>
            CondicaoDoItem(
                quando = RespostaDeItem.valueOf(quando.texto("resposta")),
                exigirFoto = entao["exigirFoto"] == true,
                exigirComentario = entao["exigirComentario"] == true,
                exigirAcao = entao["exigirAcao"] == true,
                mostrarItens = entao.textos("mostrarItens").map(::Id)
            )
        }
    )

    @Suppress("UNCHECKED_CAST")
    private fun respostas(caso: Map<String, Any?>) =
        (caso["respostas"] as Map<String, Any?>).entries.associate { (id, r) -> Id(id) to RespostaDeItem.valueOf(r as String) }

    @Test
    @Suppress("UNCHECKED_CAST")
    fun `nota com peso e item critico igual a da API e do portal`() {
        val casos = arquivo("/nota-da-visita-casos.json").objetos("casos")
        assertEquals(14, casos.size)
        for (caso in casos) {
            val nome = caso.texto("nome")
            val score = ScoreDeConformidade.de(caso.objetos("itens").map(::item), respostas(caso))
            val e = caso["esperado"] as Map<String, Any?>
            fun n(chave: String) = (e[chave] as Double).toInt()
            assertEquals(n("percentual"), score.percentual, nome)
            assertEquals(e.texto("faixa"), score.faixa.name, nome)
            assertEquals(n("conformes"), score.conformes, nome)
            assertEquals(n("naoConformes"), score.naoConformes, nome)
            assertEquals(n("naoSeAplica"), score.naoSeAplica, nome)
            assertEquals(n("naoRespondidos"), score.naoRespondidos, nome)
            assertEquals(n("registrados"), score.registrados, nome)
            assertEquals(n("ocultos"), score.ocultos, nome)
            assertEquals(e["ponderado"], score.ponderado, nome)
            assertEquals(e.textos("itensCriticosReprovados"), score.itensCriticosReprovados.map { it.id.valor }, nome)
        }
    }

    @Test
    @Suppress("UNCHECKED_CAST")
    fun `regras avaliadas igual a API e ao portal`() {
        val arquivo = arquivo("/condicoes-casos.json")
        val avaliacoes = arquivo.objetos("avaliacoes")
        assertEquals(9, avaliacoes.size)
        for (caso in avaliacoes) {
            val nome = caso.texto("nome")
            val a = CondicoesDoRoteiro.avaliar(caso.objetos("itens").map(::item), respostas(caso))
            assertEquals(caso.textos("visiveis"), a.visiveis.map { it.valor }, nome)
            assertEquals(caso.textos("ocultos").toSet(), a.ocultos.map { it.valor }.toSet(), nome)
            val exigencias = (caso["exigencias"] as Map<String, Any?>).mapValues { (_, v) ->
                val m = v as Map<String, Any?>
                CondicoesDoRoteiro.Exigencias(m["foto"] == true, m["comentario"] == true, m["acao"] == true)
            }
            assertEquals(exigencias, a.exigencias.mapKeys { it.key.valor }, nome)
            val abertoPor = (caso["abertoPor"] as Map<String, Any?>).mapValues { (_, v) -> (v as List<Any?>).map { it as String } }
            assertEquals(abertoPor, a.abertoPor.entries.associate { (k, v) -> k.valor to v.map { it.valor } }, nome)
        }
        val validacoes = arquivo.objetos("validacoes")
        assertEquals(12, validacoes.size)
        for (caso in validacoes) {
            val codigos = CondicoesDoRoteiro.problemas(caso.objetos("itens").map(::item)).map { it.codigo }.toSet()
            assertEquals(caso.textos("codigos").toSet(), codigos, caso.texto("nome"))
        }
    }

    // ── Comportamento em volta da tabela ───────────────────────────────────

    private fun conformidade(id: String, ordem: Int, titulo: String = "Item $id", peso: Int = 1, critico: Boolean = false,
                             condicoes: List<CondicaoDoItem> = emptyList()) =
        ItemDeRoteiro(id = Id(id), ordem = ordem, bloco = "Geral", titulo = titulo, texto = "Texto $id",
            exigeFotoQuandoNaoConforme = false, peso = peso, critico = critico, condicoes = condicoes)

    private fun visita(roteiro: Roteiro, respostas: Map<String, RespostaDeVisita>, apontamentos: List<NaoConformidade> = emptyList()) = Visita(
        unidadeId = Id("u"), nomeDaUnidade = "Unidade", roteiroId = roteiro.id, nomeDoRoteiro = roteiro.nome,
        donoId = Id("p"), iniciadaEm = agora, respostas = respostas.mapKeys { Id(it.key) }, naoConformidades = apontamentos
    )

    private fun resposta(id: String, r: RespostaDeItem, comentario: String? = null, fotos: Int = 0) =
        RespostaDeVisita(Id(id), r, comentario = comentario, respondidoEm = agora,
            anexos = (1..fotos).map { Anexo(id = Id("foto-$id-$it"), caminhoLocal = "/tmp/$id-$it.jpg", capturadoEm = agora) })

    @Test
    fun `rdc 216 e modelo antigo seguem com a nota de antes`() {
        val rdc = RoteiroRdc216.roteiro()
        assertTrue(rdc.itens.all { it.peso == 1 && !it.critico && it.condicoes.isEmpty() })
        val respostas = rdc.itens.mapIndexed { i, item -> item.id to if (i % 7 == 0) RespostaDeItem.NAO_CONFORME else RespostaDeItem.CONFORME }.toMap()
        val antiga = ScoreDeConformidade.de(rdc.itens.map { respostas[it.id] })
        val nova = ScoreDeConformidade.de(rdc.itens, respostas)
        assertEquals(antiga.percentual, nova.percentual)
        assertEquals(antiga.faixa, nova.faixa)
        assertFalse(nova.ponderado)
        assertNull(nova.motivoDaReprovacao())
    }

    @Test
    fun `item critico explica a reprovacao`() {
        val itens = listOf(conformidade("a", 1, "Potabilidade da água", critico = true), conformidade("b", 2, peso = 5))
        val score = ScoreDeConformidade.de(itens, mapOf(Id("a") to RespostaDeItem.NAO_CONFORME, Id("b") to RespostaDeItem.CONFORME))
        assertEquals(83, score.percentual)
        assertEquals(FaixaDeConformidade.CRITICA, score.faixa)
        assertNotEquals(FaixaDeConformidade.CRITICA, FaixaDeConformidade.de(score.percentual))
        assertEquals("Reprovada por item crítico: Potabilidade da água", score.motivoDaReprovacao())
    }

    @Test
    fun `encerramento cobra a evidencia que a regra pede e ignora sub-item fechado`() {
        val regra = CondicaoDoItem(RespostaDeItem.NAO_CONFORME, exigirFoto = true, exigirComentario = true, exigirAcao = true, mostrarItens = listOf(Id("b")))
        val roteiro = Roteiro(id = Id("r"), nome = "Câmaras", segmento = null,
            itens = listOf(conformidade("a", 1, "Câmara fria", condicoes = listOf(regra)), conformidade("b", 2, "Termômetro calibrado")))

        // Conforme: a regra não dispara, o sub-item fica fechado e não pede resposta.
        val conforme = visita(roteiro, mapOf("a" to resposta("a", RespostaDeItem.CONFORME)))
        assertTrue(EncerramentoDaVisita.pendenciasPara(conforme, roteiro).none { it.itemId != null })

        // Não conforme sem nada: sub-item aberto, foto, comentário e apontamento pendentes.
        val semEvidencia = visita(roteiro, mapOf("a" to resposta("a", RespostaDeItem.NAO_CONFORME)))
        val pendencias = EncerramentoDaVisita.pendenciasPara(semEvidencia, roteiro).filter { it.itemId != null }.map { it.descricao }
        assertEquals(listOf(
            "Item sem resposta: Texto b",
            "Foto exigida pela regra do item: Câmara fria",
            "Comentário exigido pela regra do item: Câmara fria",
            "Apontamento exigido pela regra do item: Câmara fria"
        ), pendencias)

        val apontamento = NaoConformidade(visitaId = Id("v"), itemId = Id("a"), descricao = "Câmara a 9 °C", gravidade = Gravidade.ALTA,
            prazo = LocalDate.of(2026, 10, 31), responsavel = "Gerente", abertaEm = agora)
        val completa = visita(roteiro, mapOf(
            "a" to resposta("a", RespostaDeItem.NAO_CONFORME, comentario = "Porta sem vedação", fotos = 1),
            "b" to resposta("b", RespostaDeItem.CONFORME)
        ), listOf(apontamento))
        assertTrue(EncerramentoDaVisita.pendenciasPara(completa, roteiro).none { it.itemId != null })
    }

    @Test
    fun `foto exigida pela regra nao duplica a pendencia de foto da nao conformidade`() {
        val regra = CondicaoDoItem(RespostaDeItem.NAO_CONFORME, exigirFoto = true)
        val item = conformidade("a", 1, "Bancada").copy(exigeFotoQuandoNaoConforme = true, condicoes = listOf(regra))
        val roteiro = Roteiro(id = Id("r"), nome = "A", segmento = null, itens = listOf(item))
        val pendencias = EncerramentoDaVisita.pendenciasPara(visita(roteiro, mapOf("a" to resposta("a", RespostaDeItem.NAO_CONFORME))), roteiro)
        assertEquals(1, pendencias.count { it.itemId == Id("a") })
    }

    @Test
    fun `relatorio mostra so os itens visiveis e marca o critico`() {
        val regra = CondicaoDoItem(RespostaDeItem.NAO_CONFORME, mostrarItens = listOf(Id("b")))
        val roteiro = Roteiro(id = Id("r"), nome = "A", segmento = null,
            itens = listOf(conformidade("a", 1, critico = true, condicoes = listOf(regra)), conformidade("b", 2), conformidade("c", 3, peso = 2)))
        val v = visita(roteiro, mapOf("a" to resposta("a", RespostaDeItem.CONFORME), "c" to resposta("c", RespostaDeItem.NAO_CONFORME)))
            .copy(assinatura = null)
        val relatorio = RelatorioDeVisita.montar(v, roteiro, "Ana", null)
        assertEquals(listOf("Item a", "Item c"), relatorio.blocos.single().itens.map { it.titulo })
        assertTrue(relatorio.blocos.single().itens.first().critico)
        assertEquals(33, relatorio.score.percentual)
        assertEquals(33, relatorio.blocos.single().score.percentual)
    }

    @Test
    fun `duplicar no app leva peso, critico e regras com os ids novos`() {
        val regra = CondicaoDoItem(RespostaDeItem.NAO_CONFORME, exigirFoto = true, mostrarItens = listOf(Id("b")))
        val roteiro = Roteiro(id = Id("r"), nome = "Câmaras frias", segmento = null,
            itens = listOf(conformidade("a", 1, peso = 4, critico = true, condicoes = listOf(regra)), conformidade("b", 2)))
        val copia = checkNotNull(ValidacaoDeRoteiro.converter(RascunhoDeRoteiro.duplicar(roteiro)))
        val (a, b) = copia.itens
        assertEquals(4, a.peso)
        assertTrue(a.critico)
        assertEquals(listOf(b.id), a.condicoes.single().mostrarItens)
        assertNotEquals(Id("b"), b.id)

        // Remover o sub-item no editor deixa a regra órfã: o app não deixa salvar.
        val semSubItem = RascunhoDeRoteiro.editar(roteiro).let { it.copy(itens = it.itens.take(1)) }
        assertTrue(ValidacaoDeRoteiro.validar(semSubItem).any { it.campo == "regras" })
    }

    @Test
    fun `exigencias viram frase curta`() {
        assertEquals("foto, comentário e apontamento", CondicoesDoRoteiro.Exigencias(true, true, true).rotulo())
        assertEquals("foto e comentário", CondicoesDoRoteiro.Exigencias(foto = true, comentario = true).rotulo())
        assertEquals("apontamento", CondicoesDoRoteiro.Exigencias(acao = true).rotulo())
        // A mesma frase que o portal mostra (api/test/nota-da-visita.test.js).
        val termometro = conformidade("b", 2, "Termômetro")
        val camara = conformidade("a", 1, "Câmara fria").copy(tipo = TipoDeItem.NUMERO, condicoes = listOf(
            CondicaoDoItem(RespostaDeItem.NAO_CONFORME, exigirFoto = true, exigirComentario = true, mostrarItens = listOf(Id("b")))))
        assertEquals(listOf("Se o valor ficar fora da faixa: exige foto e comentário; mostra Termômetro."),
            CondicoesDoRoteiro.descrever(camara, listOf(camara, termometro)))
    }
}
