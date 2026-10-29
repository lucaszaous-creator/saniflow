package br.com.saniflow

import br.com.saniflow.core.rotinas.SituacaoDaRotina
import br.com.saniflow.dados.RotinasLocal
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant

/**
 * Rotinas da equipe no aparelho (G18): o corpo de `/v1/rotinas` vira a regra do
 * núcleo no fuso da unidade, e a visita aberta neste aparelho conta antes de subir.
 */
class RotinasNoAparelhoTest {

    private val json = Json { ignoreUnknownKeys = true }
    private val corpo = """
        {"rotinas":[{"id":"r1","unidadeId":"U1","unidadeNome":"Cozinha","unidadeFuso":"America/Manaus","roteiroId":"m2",
          "roteiroNome":"Checklist de abertura","roteiroIds":["m1","m2"],"nome":"Rotina de abertura",
          "horarios":[{"turno":"MANHA","inicio":"07:00"}],"dias":[1,2,3,4,5,6,7],"toleranciaMin":30,"ativa":true,
          "criadaEmMillis":${Instant.parse("2026-10-01T12:00:00Z").toEpochMilli()},"atualizadaPorNome":"Ana","versao":3}],
         "inicios":[{"unidadeId":"u1","roteiroId":"m9","iniciadaEmMillis":${Instant.parse("2026-10-29T11:05:00Z").toEpochMilli()}}]}
    """.trimIndent()

    @Test
    fun `pendencia no fuso da unidade e a visita local resolve`() {
        val dados = json.decodeFromString(RotinasLocal.RotinasJson.serializer(), corpo)
        // 11:40 UTC = 07:40 em Manaus: passou da tolerância de 30 min.
        val agora = Instant.parse("2026-10-29T11:40:00Z")
        val antes = RotinasLocal.ocorrencias(dados, "u1", emptyList(), agora)
        assertEquals(listOf(SituacaoDaRotina.ATRASADA), antes.map { it.situacao })
        assertEquals("Rotina de abertura não iniciada", antes.single().titulo)
        assertEquals("Manhã · prevista para 07:00 · tolerância de 30 min", antes.single().detalhe)
        // A visita aberta aqui às 07:10 de Manaus, com a versão 1 do modelo, ainda sem subir.
        val depois = RotinasLocal.ocorrencias(dados, "u1", listOf("M1" to Instant.parse("2026-10-29T11:10:00Z")), agora)
        assertEquals(listOf(SituacaoDaRotina.INICIADA), depois.map { it.situacao })
        assertEquals("Manhã · iniciada às 07:10", depois.single().detalhe)
        // Outra unidade não tem rotina.
        assertEquals(emptyList<Any>(), RotinasLocal.ocorrencias(dados, "u2", emptyList(), agora))
    }
}
