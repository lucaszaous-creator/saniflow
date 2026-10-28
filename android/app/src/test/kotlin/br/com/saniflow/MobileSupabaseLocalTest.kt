package br.com.saniflow

import br.com.saniflow.core.acesso.PedidoDeEntrada
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.rede.enviarFoto
import br.com.saniflow.dados.rede.baixarFoto
import br.com.saniflow.dados.rede.hashDeAnexo
import br.com.saniflow.dados.rede.unidadeDoLoteNoContrato
import br.com.saniflow.dados.rede.PedidoDeFaixa
import br.com.saniflow.dados.rede.reservarFaixa
import br.com.saniflow.core.lote.GeradorDeLote
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID
import java.net.URI
import java.time.Instant
import java.util.Base64
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.put
import kotlinx.serialization.json.add
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assume.assumeTrue
import org.junit.Assert.*
import org.junit.Test

/** Opt-in: o runner mantém Fastify + GoTrue/PostgREST/Storage locais ativos durante este teste. */
class MobileSupabaseLocalTest {
    @Test fun jornadaDoClienteKtorContraStackRealLocal() = runBlocking {
        val base = System.getenv("SANIFLOW_LOCAL_API")
        assumeTrue("Requer runner Supabase localhost completo; não executado no JVM comum.", !base.isNullOrBlank())
        val url = URI(requireNotNull(base))
        require(url.scheme == "http" && url.host in setOf("localhost", "127.0.0.1", "[::1]") && url.userInfo == null && url.query == null && url.fragment == null)
        fun env(nome: String) = requireNotNull(System.getenv(nome)) { "Fixture local incompleta." }
        val api = ApiSaniflow(base)
        fun etapa(nome: String) { println("SANIFLOW_TEST_STAGE=$nome") }
        try {
            etapa("login")
            val senha = env("SANIFLOW_LOCAL_PASSWORD")
            val a = api.entrar(PedidoDeEntrada(env("SANIFLOW_LOCAL_EMAIL_A"), senha)).getOrThrow()
            val b = api.entrar(PedidoDeEntrada(env("SANIFLOW_LOCAL_EMAIL_B"), senha)).getOrThrow()
            val cliente = api.entrar(PedidoDeEntrada(env("SANIFLOW_LOCAL_EMAIL_CLIENT"), senha)).getOrThrow()
            etapa("snapshot")
            val carteira = api.baixarSnapshot(a.credencial).getOrThrow()
            val unit = carteira.unidades.single().id
            assertNotEquals(unit, api.baixarSnapshot(b.credencial).getOrThrow().unidades.single().id)
            val autor = Autoria(Id(a.credencial.profissionalId), a.nome, em = Instant.now())
            fun evento(entidade: Entidade, registro: String, corpo: String, tipo: TipoDeAlteracao = TipoDeAlteracao.CRIACAO, versao: Long? = 0) =
                AlteracaoPendente(entidade = entidade, registroId = Id(registro), tipo = tipo, corpo = corpo, criadaEm = Instant.now(), autoria = autor, versaoBase = versao)
            suspend fun enviar(vararg eventos: AlteracaoPendente) {
                val resultado = api.enviar(eventos.toList(), a.credencial).getOrThrow()
                assertTrue("A escrita móvel local foi recusada: ${resultado.recusados.map { it.motivo }}", resultado.recusados.isEmpty())
                assertEquals(eventos.map { it.id.valor }.toSet(), resultado.aceitos.toSet())
            }
            val produto = Id.novo().valor; val lote = Id.novo().valor; val movimento = Id.novo().valor
            val equipamento = Id.novo().valor; val medicao = Id.novo().valor; val visita = Id.novo().valor; val foto = Id.novo().valor
            etapa("produto")
            val criacao = evento(Entidade.PRODUTO, produto, buildJsonObject {
                put("unidadeId", unit); put("nome", "Produto Ktor local"); put("ativo", true); put("regras", buildJsonObject {})
            }.toString())
            enviar(criacao); enviar(criacao)
            etapa("lote_reserva")
            val dia = br.com.saniflow.dados.rede.dataDaUnidade(Instant.now(), carteira.unidades.single().timeZone)
            val pedidoFaixa = PedidoDeFaixa(unit, UUID.randomUUID().toString(), dia.toString(), UUID.randomUUID().toString())
            val faixa = api.reservarFaixa(pedidoFaixa, a.credencial)
            etapa("lote_replay")
            assertEquals(faixa, api.reservarFaixa(pedidoFaixa, a.credencial))
            val outroPedido = pedidoFaixa.copy(deviceId = UUID.randomUUID().toString(), requestId = UUID.randomUUID().toString())
            val outraFaixa = api.reservarFaixa(outroPedido, a.credencial)
            assertTrue(faixa.fim < outraFaixa.inicio || outraFaixa.fim < faixa.inicio)
            etapa("lote_permissao")
            assertTrue(runCatching { api.reservarFaixa(pedidoFaixa.copy(requestId = UUID.randomUUID().toString()), b.credencial) }.isFailure)
            assertTrue(runCatching { api.reservarFaixa(pedidoFaixa.copy(requestId = UUID.randomUUID().toString()), cliente.credencial) }.isFailure)
            etapa("lote_criacao")
            enviar(evento(Entidade.LOTE, lote, buildJsonObject {
                put("unidadeId", unit); put("produtoId", produto); put("nomeDoProduto", "Produto Ktor local")
                put("codigo", GeradorDeLote.gerar(dia, faixa.inicio)); put("reservaId", faixa.reservaId)
                put("manipuladoEmIso", dia.toString()); put("venceEmIso", dia.plusDays(1).toString()); put("conservacao", "RESFRIADO")
                put("quantidade", 1); put("unidadeDeMedida", unidadeDoLoteNoContrato("un.")); put("regraSugerida", false)
                put("regra", buildJsonObject { put("quantidade",1); put("unidade","DIAS"); put("base","MANIPULACAO"); put("venceNoFimDoDia",false) })
                put("autorId", autor.profissionalId.valor); put("autorNome", autor.nome); put("criadoEmMillis", Instant.now().toEpochMilli())
            }.toString()), evento(Entidade.MOVIMENTO_DE_LOTE, movimento, buildJsonObject {
                put("unidadeId", unit); put("loteId", lote); put("tipo", "ETIQUETA_EMITIDA"); put("detalhe", "Jornada móvel local")
                put("autorId", autor.profissionalId.valor); put("autorNome", autor.nome); put("emMillis", Instant.now().toEpochMilli())
            }.toString()))
            val segundoLote = Id.novo().valor
            val segundoCorpo = buildJsonObject {
                put("unidadeId", unit); put("produtoId", produto); put("nomeDoProduto", "Produto Ktor local")
                put("codigo", GeradorDeLote.gerar(dia, outraFaixa.inicio)); put("reservaId", outraFaixa.reservaId)
                put("manipuladoEmIso", dia.toString()); put("venceEmIso", dia.plusDays(1).toString()); put("conservacao", "RESFRIADO")
                put("quantidade", 1); put("unidadeDeMedida", "UNIDADE"); put("autorId", autor.profissionalId.valor)
                put("regraSugerida",false)
                put("regra",buildJsonObject { put("quantidade",1);put("unidade","DIAS");put("base","MANIPULACAO");put("venceNoFimDoDia",false) })
                put("autorNome", autor.nome); put("criadoEmMillis", Instant.now().toEpochMilli())
            }.toString()
            etapa("lote_segundo")
            enviar(evento(Entidade.LOTE, segundoLote, segundoCorpo))
            etapa("lote_duplicado")
            val duplicado = evento(Entidade.LOTE, Id.novo().valor, segundoCorpo)
            assertTrue(api.enviar(listOf(duplicado), a.credencial).getOrThrow().recusados.isNotEmpty())
            etapa("lote_baixa")
            val antesDaBaixa = api.baixarSnapshot(a.credencial).getOrThrow().registros.getValue("lote").first { it.id == lote }
            enviar(evento(Entidade.LOTE,lote,buildJsonObject {
                put("unidadeId",unit);put("baixaMotivo","CONSUMO");put("baixaQuantidade",1)
                put("baixaEmMillis",Instant.now().toEpochMilli());put("baixaAutorId",autor.profissionalId.valor);put("baixaAutorNome",autor.nome)
            }.toString(),TipoDeAlteracao.ATUALIZACAO,antesDaBaixa.versao))
            val depoisDaBaixa = api.baixarSnapshot(a.credencial).getOrThrow().registros.getValue("lote").first { it.id == lote }
            assertEquals(antesDaBaixa.id,depoisDaBaixa.id);assertEquals(antesDaBaixa.timeZone,depoisDaBaixa.timeZone)
            for(chave in listOf("codigo","reservaId","manipuladoEmIso","venceEmIso","autorId","regra")) assertEquals(antesDaBaixa.corpo[chave],depoisDaBaixa.corpo[chave])
            assertEquals("CONSUMO",depoisDaBaixa.corpo["baixaMotivo"]!!.jsonPrimitive.content)
            etapa("medicao")
            enviar(evento(Entidade.EQUIPAMENTO, equipamento, buildJsonObject {
                put("unidadeId", unit); put("nome", "Câmara Ktor local"); put("ativo", true); put("minimo", 0); put("maximo", 5); put("turnos", buildJsonArray { add("MANHA") })
            }.toString()), evento(Entidade.MEDICAO, medicao, buildJsonObject {
                put("unidadeId", unit); put("equipamentoId", equipamento); put("nomeDoEquipamento", "Câmara Ktor local")
                put("leitura", 4); put("minimo", 0); put("maximo", 5); put("dentroDaFaixa", true); put("turno", "MANHA")
                put("autorId", autor.profissionalId.valor); put("autorNome", autor.nome); put("emMillis", Instant.now().toEpochMilli())
            }.toString()))
            etapa("visita")
            val inicio = Instant.now()
            enviar(evento(Entidade.VISITA, visita, buildJsonObject {
                put("id", visita); put("unidadeId", unit); put("roteiroId", "roteiro-rdc216"); put("donoId", autor.profissionalId.valor)
                put("iniciadaEmMillis", inicio.toEpochMilli()); put("situacao", "EM_ANDAMENTO")
                // Corpo atual da visita: versão do modelo usada e lista de itens extras.
                put("nomeDoRoteiro", "Boas práticas · RDC 216/2004"); put("roteiroVersao", 1); put("itensExtras", buildJsonArray {})
            }.toString()))
            // JPEG RGB 8×8 gerado pelo mesmo jpeg-js usado na validação local da API.
            val bytes = Base64.getDecoder().decode("/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx4BBQUFBwYHDggIDh4UERQeHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHv/AABEIAAgACAMBEQACEQEDEQH/xAGiAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgsQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+gEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoLEQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/AOSoA//Z")
            etapa("jpeg")
            val aprovado = api.enviarFoto(foto, unit, visita, Instant.now(), bytes, a.credencial)
            assertEquals(hashDeAnexo(bytes), aprovado.sha256)
            assertArrayEquals(bytes, api.baixarFoto(foto, aprovado.sha256, a.credencial))
            assertTrue(runCatching { api.baixarFoto(foto, aprovado.sha256, b.credencial) }.isFailure)
            etapa("vinculo")
            enviar(evento(Entidade.RESPOSTA_DE_VISITA, "rdc216-01", buildJsonObject {
                put("unidadeId", unit); put("visitaId", visita); put("itemId", "rdc216-01"); put("resposta", "CONFORME")
                put("comentario", "JPEG aprovado"); put("valor", kotlinx.serialization.json.JsonNull); put("anexos", buildJsonArray { add(foto) }); put("respondidoEmMillis", Instant.now().toEpochMilli())
            }.toString()))
            assertArrayEquals(bytes, api.baixarFoto(foto, aprovado.sha256, cliente.credencial))
            val snapshot = api.baixarSnapshot(a.credencial).getOrThrow()
            assertTrue(listOf(produto, lote, movimento, equipamento, medicao, visita, foto).all { id -> snapshot.registros.values.flatten().any { it.id == id } })
            val conflito = evento(Entidade.PRODUTO, produto, """{"unidadeId":"$unit","nome":"Base antiga"}""", TipoDeAlteracao.ATUALIZACAO, 99)
            assertTrue(api.enviar(listOf(conflito), a.credencial).getOrThrow().recusados.any { it.motivo == "VERSAO_CONFLITANTE" })
            etapa("pdf")
            val documento = env("SANIFLOW_LOCAL_DOCUMENT_ID")
            val caminho = snapshot.registros.getValue("documento").first { it.id == documento }.corpo.getValue("arquivoCaminho").jsonPrimitive.content
            assertTrue(api.baixarPdfDocumento(documento, hashDeAnexo(caminho.toByteArray()), a.credencial).isNotEmpty())
            assertTrue(runCatching { api.baixarPdfDocumento(documento, hashDeAnexo(caminho.toByteArray()), b.credencial) }.isFailure)
            etapa("refresh")
            val renovada = api.renovar(a.credencial).getOrThrow()
            assertEquals(a.credencial.profissionalId, renovada.profissionalId)
            assertTrue(api.baixarSnapshot(renovada).isSuccess)
            etapa("logout")
            api.sair(renovada).getOrThrow()
            assertTrue(api.baixarSnapshot(renovada).isFailure)
            api.sair(b.credencial).getOrThrow(); api.sair(cliente.credencial).getOrThrow()
        } finally { api.fechar() }
    }
}
