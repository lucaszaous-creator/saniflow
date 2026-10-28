package br.com.saniflow

import br.com.saniflow.core.cadastro.RascunhoDeRoteiro
import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.core.modelo.FaixaNumerica
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.OpcaoDeEscolha
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.SituacaoDaVisita
import br.com.saniflow.core.modelo.SituacaoDoRoteiro
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.dados.local.ImportadorDeSnapshot
import br.com.saniflow.dados.local.JsonDoAplicativo
import br.com.saniflow.dados.local.RoteiroEntidade
import br.com.saniflow.dados.local.RoteiroJson
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.local.paraEntidade
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.repositorio.RegrasDeModelo
import br.com.saniflow.dados.repositorio.RepositorioDeModelos
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/**
 * Modelos de visita no aparelho: o formato do contrato na ida e na volta, o
 * importador do snapshot e as regras que impedem enfileirar o que o servidor
 * recusaria.
 */
class ModelosDeVisitaNoAparelhoTest {

    private val agora = Instant.parse("2026-10-28T12:00:00Z")

    private fun item(ordem: Int, tipo: TipoDeItem, bloco: String = "Equipamentos") = ItemDeRoteiro(
        id = Id("item-$ordem"), ordem = ordem, bloco = bloco, titulo = "Item $ordem", texto = "Texto $ordem",
        tipo = tipo,
        gravidadePadrao = Gravidade.ALTA,
        naoConformeQuandoSim = tipo == TipoDeItem.SIM_NAO,
        faixa = if (tipo == TipoDeItem.NUMERO) FaixaNumerica(0.0, 5.0, "°C") else null,
        opcoes = if (tipo == TipoDeItem.MULTIPLA_ESCOLHA) listOf(OpcaoDeEscolha("Funcionando", true), OpcaoDeEscolha("Desligado", false)) else emptyList()
    )

    private val modelo = Roteiro(
        id = Id("modelo-a"), nome = "Abertura", segmento = Segmento.RESTAURANTE, versao = 2,
        substituiVersao = Id("modelo-a-v1"), situacao = SituacaoDoRoteiro.PUBLICADO,
        itens = TipoDeItem.entries.mapIndexed { i, tipo -> item(i + 1, tipo) }
    )

    @Test
    fun `item de cada tipo volta igual do formato do contrato`() {
        val texto = RoteiroJson.itensParaTexto(modelo.itens)
        assertEquals(modelo.itens, RoteiroJson.itensDeTexto(texto))
    }

    @Test
    fun `campos de tipo so aparecem no tipo que os usa`() {
        val porTipo = RoteiroJson.itensParaJson(modelo.itens).associateBy { it.jsonObject["tipo"]!!.jsonPrimitive.content }
        assertEquals("sim", porTipo.getValue("sim_nao").jsonObject["naoConformeQuando"]!!.jsonPrimitive.content)
        assertNull(porTipo.getValue("conformidade").jsonObject["faixa"])
        assertNull(porTipo.getValue("conformidade").jsonObject["opcoes"])
        assertNull(porTipo.getValue("numero").jsonObject["naoConformeQuando"])
        assertEquals(2, porTipo.getValue("multipla_escolha").jsonObject["opcoes"]!!.jsonArray.size)
    }

    @Test
    fun `tipo ausente e lido como conformidade`() {
        val antigo = """[{"id":"rdc216-01","ordem":1,"bloco":"B","titulo":"T","texto":"X","exigeFotoQuandoNaoConforme":true,"gravidadePadrao":"MEDIA","normaReferencia":null,"permiteNaoSeAplica":true}]"""
        val itens = RoteiroJson.itensDeTexto(antigo)
        assertEquals(TipoDeItem.CONFORMIDADE, itens.single().tipo)
    }

    @Test
    fun `item numerico sem faixa e recusado em vez de virar conformidade`() {
        val quebrado = """[{"id":"x","ordem":1,"bloco":"B","titulo":"T","texto":"X","tipo":"numero"}]"""
        assertTrue(runCatching { RoteiroJson.itensDeTexto(quebrado) }.isFailure)
    }

    @Test
    fun `entidade ilegivel nao cai mais na RDC 216`() {
        val linha = RoteiroEntidade("modelo-x", "Quebrado", null, 1, "não é json", agora)
        assertNull(linha.paraDominio())
    }

    @Test
    fun `modelo vai e volta pelo Room com situacao e versao`() {
        val entidade = modelo.paraEntidade(agora, pendente = true, versaoNoServidor = 7)
        assertEquals("publicado", entidade.situacao)
        assertEquals("modelo-a-v1", entidade.substituiVersao)
        assertTrue(entidade.pendente)
        assertEquals(modelo, entidade.paraDominio())
    }

    @Test
    fun `importador le o modelo do snapshot e guarda a versao do servidor`() {
        val corpo = RoteiroJson.corpo(modelo)
        val linha = ImportadorDeSnapshot.roteiroDoSnapshot(
            ApiSaniflow.RoteiroDoSnapshot("modelo-a", 4, "2026-10-28T10:00:00Z", corpo), agora)
        assertEquals(4L, linha.versaoNoServidor)
        assertFalse(linha.pendente)
        assertEquals(Instant.parse("2026-10-28T10:00:00Z"), linha.atualizadoEm)
        assertEquals(modelo, linha.paraDominio())
    }

    @Test
    fun `importador recusa modelo com id divergente ou sem itens`() {
        val corpo = RoteiroJson.corpo(modelo)
        assertTrue(runCatching {
            ImportadorDeSnapshot.roteiroDoSnapshot(ApiSaniflow.RoteiroDoSnapshot("outro", 1, "2026-10-28T10:00:00Z", corpo), agora)
        }.isFailure)
        val vazio = JsonObject(corpo + ("itens" to kotlinx.serialization.json.JsonArray(emptyList())))
        assertTrue(runCatching {
            ImportadorDeSnapshot.roteiroDoSnapshot(ApiSaniflow.RoteiroDoSnapshot("modelo-a", 1, "2026-10-28T10:00:00Z", vazio), agora)
        }.isFailure)
    }

    @Test
    fun `RDC 216 do sistema passa pelo mesmo formato`() {
        val rdc = RoteiroRdc216.roteiro()
        val volta = RoteiroJson.deCorpo(rdc.id.valor, RoteiroJson.corpo(rdc))
        assertTrue(volta.doSistema)
        assertEquals(48, volta.itens.size)
        assertEquals(rdc.itens, volta.itens)
    }

    @Test
    fun `snapshot sem a chave roteiros continua legivel`() {
        val json = Json { ignoreUnknownKeys = true }
        val antigo = json.decodeFromString(ApiSaniflow.RespostaDeSnapshot.serializer(), """{"geradoEm":"2026-10-28T12:00:00Z"}""")
        assertNull(antigo.roteiros)
        val novo = json.decodeFromString(ApiSaniflow.RespostaDeSnapshot.serializer(),
            """{"geradoEm":"2026-10-28T12:00:00Z","roteiros":[{"id":"roteiro-rdc216","versao":3,"atualizadoEm":"2026-10-28T12:00:00Z","corpo":{"nome":"RDC"}}]}""")
        assertEquals(3L, novo.roteiros!!.single().versao)
    }

    @Test
    fun `visita guarda versao do modelo e itens extras`() {
        val extra = ItemDeRoteiro(id = Id("extra-1"), ordem = 1, bloco = "Itens extras", titulo = "Ralo", texto = "Ralo sem tampa",
            permiteNaoSeAplica = false, tipo = TipoDeItem.TEXTO)
        val visita = Visita(
            id = Id("visita-a"), unidadeId = Id("u"), nomeDaUnidade = "U", roteiroId = Id("modelo-a"), nomeDoRoteiro = "Abertura",
            donoId = Id("p"), iniciadaEm = agora, situacao = SituacaoDaVisita.EM_ANDAMENTO, roteiroVersao = 2, itensExtras = listOf(extra)
        )
        val volta = visita.paraEntidade().paraDominio()
        assertEquals(2, volta.roteiroVersao)
        assertEquals(listOf(extra), volta.itensExtras)
    }

    @Test
    fun `resposta tipada grava e le o valor`() {
        val resposta = RespostaDeVisita(itemId = Id("item-3"), resposta = RespostaDeItem.NAO_CONFORME, valor = "5.1", respondidoEm = agora)
        val entidade = resposta.paraEntidade(Id("visita-a"))
        assertEquals("5.1", entidade.valor)
        assertEquals(resposta, entidade.paraDominio())
        val registrada = resposta.copy(resposta = RespostaDeItem.REGISTRADO, valor = "texto livre")
        assertEquals(RespostaDeItem.REGISTRADO, registrada.paraEntidade(Id("visita-a")).paraDominio().resposta)
    }

    @Test
    fun `publicado nao muda e nova versao precisa ser a seguinte da ultima publicada`() {
        val publicado = modelo.copy(id = Id("v1"), versao = 1, substituiVersao = null)
        assertNotNull(RegrasDeModelo.conferirGravacao(RascunhoDeRoteiro.editar(publicado), publicado, listOf(publicado)))

        val versao2 = RascunhoDeRoteiro.novaVersao(publicado)
        assertNull(RegrasDeModelo.conferirGravacao(versao2, null, listOf(publicado)))

        val jaSubstituido = listOf(publicado, publicado.copy(id = Id("v2"), versao = 2, substituiVersao = publicado.id))
        assertNotNull(RegrasDeModelo.conferirGravacao(versao2, null, jaSubstituido))

        val pulando = versao2.copy(versao = 3)
        assertNotNull(RegrasDeModelo.conferirGravacao(pulando, null, listOf(publicado)))
    }

    @Test
    fun `rascunho salvo pode ser editado e o modelo do sistema nao`() {
        val rascunho = modelo.copy(id = Id("r"), versao = 1, substituiVersao = null, situacao = SituacaoDoRoteiro.RASCUNHO)
        assertNull(RegrasDeModelo.conferirGravacao(RascunhoDeRoteiro.editar(rascunho), rascunho, listOf(rascunho)))
        val rdc = RoteiroRdc216.roteiro()
        assertNotNull(RegrasDeModelo.conferirGravacao(RascunhoDeRoteiro.editar(rdc), rdc, listOf(rdc)))
        assertNotNull(RegrasDeModelo.conferirMudanca(rdc, SituacaoDoRoteiro.ARQUIVADO))
        assertNull(RegrasDeModelo.conferirMudanca(rascunho, SituacaoDoRoteiro.PUBLICADO))
        assertNotNull(RegrasDeModelo.conferirMudanca(rascunho, SituacaoDoRoteiro.ARQUIVADO))
    }

    @Test
    fun `corpo enviado segue o contrato e leva a unidade em uso`() {
        val corpo = JsonDoAplicativo.parseToJsonElement(RepositorioDeModelos.corpoParaEnvio(modelo, Id("unidade-a"))).jsonObject
        assertEquals("publicado", corpo["situacao"]!!.jsonPrimitive.content)
        assertEquals("modelo-a-v1", corpo["substituiVersao"]!!.jsonPrimitive.content)
        assertEquals(JsonPrimitive("unidade-a"), corpo["unidadeId"])
        assertEquals(modelo, RoteiroJson.deCorpo("modelo-a", corpo))
    }
}
