package br.com.saniflow.core

import br.com.saniflow.core.cadastro.RascunhoDeItem
import br.com.saniflow.core.cadastro.RascunhoDeRoteiro
import br.com.saniflow.core.cadastro.ValidacaoDeRoteiro
import br.com.saniflow.core.checklist.Comparativo
import br.com.saniflow.core.checklist.EncerramentoDaVisita
import br.com.saniflow.core.checklist.ModelosDeVisita
import br.com.saniflow.core.checklist.RespostaTipada
import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.FaixaNumerica
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.OpcaoDeEscolha
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.SituacaoDoRoteiro
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.core.relatorio.BLOCO_DE_EXTRAS
import br.com.saniflow.core.relatorio.RelatorioDeVisita
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ModelosDeVisitaTest {

    private val agora = Instant.parse("2026-10-28T12:00:00Z")

    private fun item(ordem: Int, tipo: TipoDeItem = TipoDeItem.CONFORMIDADE, bloco: String = "Geral") = ItemDeRoteiro(
        id = Id("item-$ordem"), ordem = ordem, bloco = bloco, titulo = "Item $ordem", texto = "Texto $ordem", tipo = tipo
    )

    private fun visita(roteiro: Roteiro, respostas: Map<String, RespostaDeItem>, encerrada: Instant? = agora) = Visita(
        unidadeId = Id("u"), nomeDaUnidade = "Unidade", roteiroId = roteiro.id, nomeDoRoteiro = roteiro.nome,
        donoId = Id("p"), iniciadaEm = agora, encerradaEm = encerrada,
        respostas = respostas.entries.associate { (id, r) -> Id(id) to RespostaDeVisita(Id(id), r, respondidoEm = agora) }
    )

    @Test
    fun `rdc 216 e modelo do sistema, publicado e vigente`() {
        val rdc = RoteiroRdc216.roteiro()
        assertTrue(rdc.doSistema)
        assertEquals(SituacaoDoRoteiro.PUBLICADO, rdc.situacao)
        assertEquals(listOf(rdc), ModelosDeVisita.vigentes(listOf(rdc)))
        assertFalse(ModelosDeVisita.podeMudar(rdc, SituacaoDoRoteiro.ARQUIVADO))
        assertFalse(ModelosDeVisita.podeCriarNovaVersao(rdc, listOf(rdc)))
    }

    @Test
    fun `duplicar a rdc 216 gera ids novos e guarda a origem`() {
        val rdc = RoteiroRdc216.roteiro()
        val copia = RascunhoDeRoteiro.duplicar(rdc)
        assertEquals(1, copia.versao)
        assertNull(copia.substituiVersao)
        assertEquals(rdc.id, copia.origemId)
        assertEquals(48, copia.itens.size)
        assertTrue(copia.itens.none { it.id.valor.startsWith("rdc216-") })
        val convertido = assertNotNull(ValidacaoDeRoteiro.converter(copia))
        assertEquals(SituacaoDoRoteiro.RASCUNHO, convertido.situacao)
        assertEquals(rdc.blocos, convertido.blocos)
    }

    @Test
    fun `nova versao mantem ids dos itens e aponta para a anterior`() {
        val v1 = Roteiro(id = Id("v1"), nome = "Escolas", segmento = null, itens = listOf(item(1), item(2)))
        val v2 = assertNotNull(ValidacaoDeRoteiro.converter(RascunhoDeRoteiro.novaVersao(v1)))
        assertEquals(2, v2.versao)
        assertEquals(v1.id, v2.substituiVersao)
        assertEquals(v1.itens.map { it.id }, v2.itens.map { it.id })
        assertTrue(ModelosDeVisita.podeCriarNovaVersao(v1, listOf(v1)))
        assertFalse(ModelosDeVisita.podeCriarNovaVersao(v1, listOf(v1, v2)))
    }

    @Test
    fun `vigente e o ultimo publicado da linhagem`() {
        val v1 = Roteiro(id = Id("v1"), nome = "A", segmento = null, itens = listOf(item(1)))
        val v2rascunho = v1.copy(id = Id("v2"), versao = 2, substituiVersao = v1.id, situacao = SituacaoDoRoteiro.RASCUNHO)
        assertEquals(listOf(v1), ModelosDeVisita.vigentes(listOf(v1, v2rascunho)))
        val v2 = v2rascunho.copy(situacao = SituacaoDoRoteiro.PUBLICADO)
        assertEquals(listOf(v2), ModelosDeVisita.vigentes(listOf(v1, v2)))
        assertEquals(setOf(v1.id, v2.id), ModelosDeVisita.linhagem(v1, listOf(v1, v2)))
        assertEquals(v1.id, ModelosDeVisita.raiz(v2.id, listOf(v1, v2)))
        val arquivado = v2.copy(situacao = SituacaoDoRoteiro.ARQUIVADO)
        assertTrue(ModelosDeVisita.vigentes(listOf(v1, arquivado)).contains(v1))
    }

    @Test
    fun `publicado so arquiva e arquivado volta a publicado`() {
        val r = Roteiro(nome = "A", segmento = null, itens = listOf(item(1)))
        assertTrue(ModelosDeVisita.podeMudar(r, SituacaoDoRoteiro.ARQUIVADO))
        assertFalse(ModelosDeVisita.podeMudar(r, SituacaoDoRoteiro.RASCUNHO))
        assertFalse(ModelosDeVisita.podeEditarItens(r))
        val arquivado = r.copy(situacao = SituacaoDoRoteiro.ARQUIVADO)
        assertTrue(ModelosDeVisita.podeMudar(arquivado, SituacaoDoRoteiro.PUBLICADO))
        assertTrue(ModelosDeVisita.podeEditarItens(r.copy(situacao = SituacaoDoRoteiro.RASCUNHO)))
    }

    @Test
    fun `validacao recusa faixa invertida, opcoes insuficientes e titulo repetido`() {
        val rascunho = RascunhoDeRoteiro(
            nome = "Câmaras",
            itens = listOf(
                RascunhoDeItem(bloco = "Frio", titulo = "Câmara 1", tipo = TipoDeItem.NUMERO, minimo = "5", maximo = "0"),
                RascunhoDeItem(bloco = "Frio", titulo = "Câmara 1"),
                RascunhoDeItem(bloco = "Frio", titulo = "Porta", tipo = TipoDeItem.MULTIPLA_ESCOLHA, opcoes = "Fechada"),
                RascunhoDeItem(bloco = "Frio", titulo = "Sonda", tipo = TipoDeItem.NUMERO)
            )
        )
        val campos = ValidacaoDeRoteiro.validar(rascunho).map { it.campo }
        assertEquals(listOf("item:0:faixa", "item:1:titulo", "item:2:opcoes", "item:3:faixa"), campos)
    }

    @Test
    fun `converter le faixa com virgula e opcoes marcadas com asterisco`() {
        val roteiro = assertNotNull(
            ValidacaoDeRoteiro.converter(
                RascunhoDeRoteiro(
                    nome = "Equipamentos",
                    itens = listOf(
                        RascunhoDeItem(bloco = "Frio", titulo = "Geladeira", tipo = TipoDeItem.NUMERO, maximo = "5,0", unidade = "°C"),
                        RascunhoDeItem(bloco = "Frio", titulo = "Câmara", tipo = TipoDeItem.MULTIPLA_ESCOLHA, opcoes = "Funcionando\nDesligada *")
                    )
                )
            )
        )
        assertEquals(FaixaNumerica(null, 5.0, "°C"), roteiro.itens[0].faixa)
        assertEquals("até 5 °C", roteiro.itens[0].faixa?.rotulo())
        assertEquals(listOf(OpcaoDeEscolha("Funcionando", true), OpcaoDeEscolha("Desligada", false)), roteiro.itens[1].opcoes)
        assertEquals(listOf(1, 2), roteiro.itens.map { it.ordem })
        val volta = RascunhoDeRoteiro.editar(roteiro)
        assertEquals("Funcionando\nDesligada *", volta.itens[1].opcoes)
        assertEquals("5", volta.itens[0].maximo)
    }

    @Test
    fun `resposta tipada classifica cada tipo`() {
        val numero = item(1, TipoDeItem.NUMERO).copy(faixa = FaixaNumerica(0.0, 5.0, "°C"))
        assertEquals(RespostaTipada.Resultado.Valida(RespostaDeItem.CONFORME, "5"), RespostaTipada.classificar(numero, "5,0"))
        assertEquals(RespostaTipada.Resultado.Valida(RespostaDeItem.NAO_CONFORME, "5.1"), RespostaTipada.classificar(numero, "5,1"))
        assertIs<RespostaTipada.Resultado.Invalida>(RespostaTipada.classificar(numero, "frio"))
        assertEquals("5,1 °C", RespostaTipada.rotuloDoValor(numero, "5.1"))

        val simNao = item(2, TipoDeItem.SIM_NAO)
        assertEquals(RespostaDeItem.NAO_CONFORME, (RespostaTipada.classificar(simNao, "nao") as RespostaTipada.Resultado.Valida).resposta)
        val simRuim = simNao.copy(naoConformeQuandoSim = true)
        assertEquals(RespostaDeItem.NAO_CONFORME, (RespostaTipada.classificar(simRuim, "sim") as RespostaTipada.Resultado.Valida).resposta)

        val escolha = item(3, TipoDeItem.MULTIPLA_ESCOLHA).copy(opcoes = listOf(OpcaoDeEscolha("Ok", true), OpcaoDeEscolha("Quebrado", false)))
        assertEquals(RespostaDeItem.NAO_CONFORME, (RespostaTipada.classificar(escolha, "Quebrado") as RespostaTipada.Resultado.Valida).resposta)
        assertIs<RespostaTipada.Resultado.Invalida>(RespostaTipada.classificar(escolha, "Outro"))

        val texto = item(4, TipoDeItem.TEXTO)
        assertEquals(RespostaTipada.Resultado.Valida(RespostaDeItem.REGISTRADO, "Tudo limpo"), RespostaTipada.classificar(texto, " Tudo limpo "))
        assertIs<RespostaTipada.Resultado.Invalida>(RespostaTipada.classificar(texto, " "))

        assertTrue(RespostaTipada.coerente(numero, RespostaDeItem.NAO_CONFORME, "7"))
        assertFalse(RespostaTipada.coerente(numero, RespostaDeItem.CONFORME, "7"))
        assertTrue(RespostaTipada.coerente(numero, RespostaDeItem.NAO_SE_APLICA, null))
        assertFalse(RespostaTipada.coerente(item(5), RespostaDeItem.REGISTRADO, null))
    }

    @Test
    fun `itens informativos ficam fora da nota mas contam como respondidos`() {
        val roteiro = Roteiro(nome = "A", segmento = null, itens = listOf(item(1), item(2), item(3, TipoDeItem.TEXTO)))
        val score = ScoreDeConformidade.de(
            visita(roteiro, mapOf("item-1" to RespostaDeItem.CONFORME, "item-2" to RespostaDeItem.NAO_CONFORME, "item-3" to RespostaDeItem.REGISTRADO)),
            roteiro
        )
        assertEquals(50, score.percentual)
        assertEquals(3, score.respondidos)
        assertTrue(score.completo)
    }

    @Test
    fun `item de foto sem anexo e item extra sem resposta impedem o encerramento`() {
        val roteiro = Roteiro(nome = "A", segmento = null, itens = listOf(item(1, TipoDeItem.FOTO)))
        val extra = item(9).copy(id = Id("extra-1"), bloco = BLOCO_DE_EXTRAS)
        val v = visita(roteiro, mapOf("item-1" to RespostaDeItem.REGISTRADO), encerrada = null).copy(itensExtras = listOf(extra))
        val pendencias = EncerramentoDaVisita.pendenciasPara(v, roteiro).map { it.itemId?.valor }
        assertTrue("item-1" in pendencias)
        assertTrue("extra-1" in pendencias)
    }

    @Test
    fun `item extra aparece no relatorio sem mudar a nota`() {
        val roteiro = Roteiro(nome = "A", segmento = null, itens = listOf(item(1)))
        val extra = item(1).copy(id = Id("extra-1"), bloco = BLOCO_DE_EXTRAS)
        val v = visita(roteiro, mapOf("item-1" to RespostaDeItem.CONFORME, "extra-1" to RespostaDeItem.NAO_CONFORME))
            .copy(itensExtras = listOf(extra))
        val relatorio = RelatorioDeVisita.montar(v, roteiro, "Ana", null)
        assertEquals(100, relatorio.score.percentual)
        val ultimo = relatorio.blocos.last()
        assertTrue(ultimo.extra)
        assertEquals(BLOCO_DE_EXTRAS, ultimo.nome)
    }

    @Test
    fun `nota da visita antiga nao muda com nova versao do modelo`() {
        val v1 = Roteiro(id = Id("v1"), nome = "A", segmento = null, itens = listOf(item(1), item(2)))
        val v2 = v1.copy(id = Id("v2"), versao = 2, substituiVersao = v1.id, itens = listOf(item(1), item(2), item(3)))
        val antiga = visita(v1, mapOf("item-1" to RespostaDeItem.CONFORME, "item-2" to RespostaDeItem.CONFORME))
        val modelos = listOf(v1, v2).associateBy { it.id }
        assertEquals(100, ScoreDeConformidade.de(antiga, modelos.getValue(antiga.roteiroId)).percentual)
    }

    @Test
    fun `comparativo entre versoes so compara itens em comum`() {
        val v1 = Roteiro(id = Id("v1"), nome = "A", segmento = null, itens = listOf(item(1), item(2)))
        val v2 = v1.copy(id = Id("v2"), versao = 2, substituiVersao = v1.id, itens = listOf(item(1), item(3, bloco = "Novo")))
        val antes = visita(v1, mapOf("item-1" to RespostaDeItem.NAO_CONFORME, "item-2" to RespostaDeItem.NAO_CONFORME))
        val depois = visita(v2, mapOf("item-1" to RespostaDeItem.NAO_CONFORME, "item-3" to RespostaDeItem.CONFORME))
        val comparativo = Comparativo.entre(antes, v1, depois, v2)
        assertEquals(listOf("item-1"), comparativo.reincidentes.map { it.itemId.valor })
        assertTrue(comparativo.resolvidos.isEmpty())
        assertNull(comparativo.blocos.first { it.bloco == "Novo" }.antes)

        val serie = Comparativo.serie(listOf(antes, depois), { mapOf(v1.id to v1, v2.id to v2)[it.roteiroId] })
        assertEquals(listOf(0, 50), serie.map { it.percentual })
    }
}
