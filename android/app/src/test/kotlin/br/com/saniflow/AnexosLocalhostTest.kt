package br.com.saniflow

import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.rede.enviarFoto
import br.com.saniflow.dados.rede.baixarFoto
import br.com.saniflow.dados.rede.hashDeAnexo
import br.com.saniflow.dados.local.JsonDoAplicativo
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.coroutines.runBlocking
import java.net.ServerSocket
import java.net.InetSocketAddress
import java.net.SocketException
import java.time.Instant
import java.util.Base64
import java.util.Collections
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import org.junit.Test
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertArrayEquals

class AnexosLocalhostTest {
    private val id = "22222222-2222-4222-8222-222222222222"
    private val unidade = "33333333-3333-4333-8333-333333333333"
    private val visita = "44444444-4444-4444-8444-444444444444"
    private val foto = byteArrayOf(0xff.toByte(), 0xd8.toByte(), 0xff.toByte(), 0xd9.toByte())
    private val credencial = Credencial("token-apenas-local", Instant.now().plusSeconds(3600), "pessoa-a")

    @Test fun uploadConfirmaMesmosBytesHashEIdsSemCaminhoPrivado() = runBlocking {
        val hash = hashDeAnexo(foto)
        servidor(201, "application/json", """{"id":"$id","sha256":"$hash","caminho":"org/unit/file.jpg"}""".toByteArray()) { api, pedidos ->
            assertEquals(hash, api.enviarFoto(id, unidade, visita, Instant.ofEpochMilli(1000), foto, credencial).sha256)
            val b = JsonDoAplicativo.parseToJsonElement(pedidos.single()).jsonObject
            assertEquals(unidade, b["unidadeId"]!!.jsonPrimitive.contentOrNull)
            assertEquals(visita, b["visitaId"]!!.jsonPrimitive.contentOrNull)
            assertArrayEquals(foto, Base64.getDecoder().decode(b["conteudo"]!!.jsonPrimitive.contentOrNull))
            assertTrue("caminhoLocal" !in b && "urlRemota" !in b)
        }
    }
    @Test fun confirmacaoDeOutroHashNuncaConfirmaEnvio() = runBlocking {
        servidor(201, "application/json", """{"id":"$id","sha256":"${"0".repeat(64)}","caminho":"org/unit/file.jpg"}""".toByteArray()) { api, _ ->
            assertTrue(runCatching { api.enviarFoto(id, unidade, visita, Instant.now(), foto, credencial) }.isFailure)
        }
    }
    @Test fun downloadVerificaMimeHeaderEHashDosBytes() = runBlocking {
        val hash = hashDeAnexo(foto)
        servidor(200, "image/jpeg", foto, hash) { api, _ -> assertArrayEquals(foto, api.baixarFoto(id, hash, credencial)) }
        servidor(200, "application/octet-stream", foto, hash) { api, _ -> assertTrue(runCatching { api.baixarFoto(id, hash, credencial) }.isFailure) }
        servidor(200, "image/jpeg", foto, "0".repeat(64)) { api, _ -> assertTrue(runCatching { api.baixarFoto(id, hash, credencial) }.isFailure) }
    }
    @Test fun bytesAlteradosENegacaoDaOutraContaSaoRecusados() = runBlocking {
        val hash = hashDeAnexo(foto)
        servidor(200, "image/jpeg", foto + byteArrayOf(1), hash) { api, _ -> assertTrue(runCatching { api.baixarFoto(id, hash, credencial) }.isFailure) }
        servidor(404, "application/json", "{}".toByteArray()) { api, _ -> assertTrue(runCatching { api.baixarFoto(id, hash, credencial) }.isFailure) }
    }
    @Test fun sessaoExpiradaNaoEnviaBytesAoServidor() = runBlocking {
        servidor(200, "application/json", "{}".toByteArray()) { api, pedidos ->
            val expirada = credencial.copy(expiraEm = Instant.now().minusSeconds(1))
            assertTrue(runCatching { api.enviarFoto(id, unidade, visita, Instant.now(), foto, expirada) }.isFailure)
            assertTrue(pedidos.isEmpty())
        }
    }
    private suspend fun servidor(status: Int, tipo: String, resposta: ByteArray, hash: String? = null, teste: suspend (ApiSaniflow, MutableList<String>) -> Unit) {
        val pedidos = Collections.synchronizedList(mutableListOf<String>())
        val erro = AtomicReference<Throwable?>()
        val servidor = ServerSocket().apply { bind(InetSocketAddress("127.0.0.1", 0)) }
        val trabalho = thread(isDaemon = true, name = "anexo-localhost-test") {
            try {
                while (!servidor.isClosed) servidor.accept().use { socket ->
                    socket.soTimeout = 5000
                    val leitor = socket.getInputStream().bufferedReader()
                    val linhaInicial = leitor.readLine()
                    assertTrue(linhaInicial.contains("/v1/anexos/$id/arquivo"))
                    val headers = mutableMapOf<String, String>()
                    while (true) {
                        val linha = leitor.readLine() ?: break
                        if (linha.isEmpty()) break
                        val partes = linha.split(":", limit = 2)
                        if (partes.size == 2) headers[partes[0].lowercase()] = partes[1].trim()
                    }
                    assertEquals("Bearer ${credencial.token}", headers["authorization"])
                    val corpo = CharArray(headers["content-length"]?.toIntOrNull() ?: 0)
                    var lidos = 0
                    while (lidos < corpo.size) { val n = leitor.read(corpo, lidos, corpo.size - lidos); require(n > 0); lidos += n }
                    pedidos.add(String(corpo))
                    val revision = hash?.let { "X-Saniflow-File-Revision: $it\r\n" } ?: ""
                    socket.getOutputStream().apply {
                        write("HTTP/1.1 $status Test\r\nContent-Type: $tipo\r\n${revision}Content-Length: ${resposta.size}\r\nConnection: close\r\n\r\n".toByteArray())
                        write(resposta); flush()
                    }
                }
            } catch (falha: SocketException) { if (!servidor.isClosed) erro.set(falha) } catch (falha: Throwable) { erro.set(falha) }
        }
        val api = ApiSaniflow("http://127.0.0.1:${servidor.localPort}")
        try { teste(api, pedidos) } finally { api.fechar(); servidor.close(); trabalho.join(5000) }
        erro.get()?.let { throw it }
    }
}
