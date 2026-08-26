package br.com.saniflow.core

import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.EsperaDeReenvio
import br.com.saniflow.core.sync.EventoDeTrilha
import br.com.saniflow.core.sync.FilaDeSaida
import br.com.saniflow.core.sync.ResolucaoDeConflito
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.core.sync.Trilha
import java.time.Duration
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class SincronizacaoTest {

    private val agora = Instant.parse("2026-08-26T18:00:00Z")

    private val ana = Autoria(
        profissionalId = Id("prof-ana"),
        nome = "Ana Paula Ribeiro",
        registroProfissional = "CRN-3 12345",
        em = agora
    )

    private fun pendente(
        entidade: Entidade,
        criadaEm: Instant = agora,
        tentativas: Int = 0,
        ultimaTentativaEm: Instant? = null,
        tipo: TipoDeAlteracao = TipoDeAlteracao.CRIACAO,
        registroId: Id = Id.novo()
    ) = AlteracaoPendente(
        entidade = entidade,
        registroId = registroId,
        tipo = tipo,
        corpo = "{}",
        criadaEm = criadaEm,
        autoria = ana,
        tentativas = tentativas,
        ultimaTentativaEm = ultimaTentativaEm
    )

    @Test
    fun `pai sobe antes de filho para o servidor nao recusar por chave estrangeira`() {
        val fila = listOf(
            pendente(Entidade.RESPOSTA_DE_VISITA),
            pendente(Entidade.ANEXO),
            pendente(Entidade.VISITA),
            pendente(Entidade.UNIDADE)
        )

        assertEquals(
            listOf(Entidade.UNIDADE, Entidade.VISITA, Entidade.RESPOSTA_DE_VISITA, Entidade.ANEXO),
            FilaDeSaida.ordenar(fila).map { it.entidade }
        )
    }

    @Test
    fun `dentro do mesmo nivel a mais antiga sobe primeiro`() {
        val antiga = pendente(Entidade.LOTE, criadaEm = agora.minusSeconds(600))
        val nova = pendente(Entidade.LOTE, criadaEm = agora)

        assertEquals(listOf(antiga, nova), FilaDeSaida.ordenar(listOf(nova, antiga)))
    }

    @Test
    fun `espera entre tentativas cresce e para no teto de cinco minutos`() {
        assertEquals(Duration.ZERO, EsperaDeReenvio.proxima(0))
        assertEquals(Duration.ofSeconds(2), EsperaDeReenvio.proxima(1))
        assertEquals(Duration.ofSeconds(4), EsperaDeReenvio.proxima(2))
        assertEquals(Duration.ofSeconds(64), EsperaDeReenvio.proxima(6))
        assertEquals(Duration.ofMinutes(5), EsperaDeReenvio.proxima(12))
        assertEquals(Duration.ofMinutes(5), EsperaDeReenvio.proxima(30))
    }

    @Test
    fun `alteracao que acabou de falhar nao volta ao proximo lote na hora`() {
        val recemFalhada = pendente(
            Entidade.LOTE, tentativas = 3, ultimaTentativaEm = agora.minusSeconds(1)
        )

        assertFalse(EsperaDeReenvio.podeTentar(recemFalhada, agora))
        assertTrue(EsperaDeReenvio.podeTentar(recemFalhada, agora.plusSeconds(10)))
    }

    @Test
    fun `alteracao bloqueada sai da fila de envio e vira erro visivel`() {
        val bloqueada = pendente(Entidade.LOTE, tentativas = AlteracaoPendente.MAXIMO_DE_TENTATIVAS)

        assertTrue(bloqueada.bloqueada)
        assertTrue(FilaDeSaida.proximoLote(listOf(bloqueada), agora).isEmpty())

        val estado = FilaDeSaida.estado(listOf(bloqueada), ultimaSincronizacao = null)
        assertEquals(1, estado.bloqueadas)
        assertEquals("1 registro com erro", estado.rotulo(agora))
    }

    @Test
    fun `estado da fila descreve a situacao para o cabecalho do aplicativo`() {
        assertEquals(
            "Nunca sincronizado",
            FilaDeSaida.estado(emptyList(), null).rotulo(agora)
        )
        assertEquals(
            "Sincronizado agora",
            FilaDeSaida.estado(emptyList(), agora.minusSeconds(20)).rotulo(agora)
        )
        assertEquals(
            "Sincronizado há 3h",
            FilaDeSaida.estado(emptyList(), agora.minusSeconds(3 * 3600)).rotulo(agora)
        )
        assertEquals(
            "2 registros aguardando sinal",
            FilaDeSaida.estado(
                listOf(pendente(Entidade.LOTE), pendente(Entidade.LOTE)), agora
            ).rotulo(agora)
        )
    }

    @Test
    fun `fila em dia quando nao ha nada pendente`() {
        assertTrue(FilaDeSaida.estado(emptyList(), agora).emDia)
    }

    @Test
    fun `edicao repetida de cadastro colapsa na ultima versao`() {
        val produto = Id("produto-1")
        val fila = listOf(
            pendente(Entidade.PRODUTO, agora.minusSeconds(300), tipo = TipoDeAlteracao.ATUALIZACAO, registroId = produto),
            pendente(Entidade.PRODUTO, agora.minusSeconds(200), tipo = TipoDeAlteracao.ATUALIZACAO, registroId = produto),
            pendente(Entidade.PRODUTO, agora.minusSeconds(100), tipo = TipoDeAlteracao.ATUALIZACAO, registroId = produto)
        )

        val colapsada = FilaDeSaida.colapsarCadastros(fila)

        assertEquals(1, colapsada.size)
        assertEquals(agora.minusSeconds(100), colapsada.single().criadaEm)
    }

    @Test
    fun `registro de campo nunca colapsa porque a sequencia e o proprio dado`() {
        val resfriamento = Id("resfriamento-1")
        val fila = listOf(
            pendente(Entidade.RESFRIAMENTO, agora.minusSeconds(300), tipo = TipoDeAlteracao.ATUALIZACAO, registroId = resfriamento),
            pendente(Entidade.RESFRIAMENTO, agora.minusSeconds(200), tipo = TipoDeAlteracao.ATUALIZACAO, registroId = resfriamento),
            pendente(Entidade.RESFRIAMENTO, agora.minusSeconds(100), tipo = TipoDeAlteracao.ATUALIZACAO, registroId = resfriamento)
        )

        assertEquals(3, FilaDeSaida.colapsarCadastros(fila).size)
    }

    @Test
    fun `lote de envio respeita o tamanho pedido`() {
        val fila = List(120) { pendente(Entidade.LOTE, agora.minusSeconds(it.toLong())) }

        assertEquals(50, FilaDeSaida.proximoLote(fila, agora).size)
        assertEquals(10, FilaDeSaida.proximoLote(fila, agora, tamanho = 10).size)
    }

    // ── Trilha ────────────────────────────────────────────────────────────

    @Test
    fun `correcao preserva o evento anterior em vez de sobrescrever`() {
        val registro = Id("medicao-1")
        val original = EventoDeTrilha(
            id = Id("evento-1"),
            entidade = Entidade.MEDICAO,
            registroId = registro,
            acao = AcaoDeTrilha.CRIACAO,
            descricao = "Temperatura · Câmara 2",
            autoria = ana,
            valorNovo = "8",
            registradoEm = agora
        )

        val trilha = Trilha().registrar(original)
            .corrigir(original, valorNovo = "4", descricao = "Correção de digitação", autoria = ana, em = agora.plusSeconds(60))

        assertEquals(2, trilha.de(registro).size)
        assertEquals("4", trilha.vigente(registro)?.valorNovo)
        assertEquals("8", trilha.vigente(registro)?.valorAnterior)
        assertTrue(trilha.vigente(registro)!!.ehCorrecao)
    }

    @Test
    fun `evento corrigido continua consultavel no historico`() {
        val registro = Id("medicao-1")
        val original = EventoDeTrilha(
            id = Id("evento-1"),
            entidade = Entidade.MEDICAO,
            registroId = registro,
            acao = AcaoDeTrilha.CRIACAO,
            descricao = "Temperatura",
            autoria = ana,
            valorNovo = "8",
            registradoEm = agora
        )
        val trilha = Trilha().registrar(original)
            .corrigir(original, "4", "Correção", ana, agora.plusSeconds(60))

        assertNotNull(trilha.de(registro).firstOrNull { it.id == original.id })
    }

    @Test
    fun `trilha do dia devolve a linha do tempo da unidade`() {
        val trilha = Trilha()
        listOf(
            Instant.parse("2026-08-26T17:20:00Z"),
            Instant.parse("2026-08-26T18:05:00Z"),
            Instant.parse("2026-08-25T12:00:00Z")
        ).forEachIndexed { indice, quando ->
            trilha.registrar(
                EventoDeTrilha(
                    entidade = Entidade.LOTE,
                    registroId = Id("l$indice"),
                    acao = AcaoDeTrilha.CRIACAO,
                    descricao = "Etiqueta emitida",
                    autoria = ana,
                    registradoEm = quando
                )
            )
        }

        val doDia = trilha.doDia(java.time.LocalDate.of(2026, 8, 26), java.time.ZoneOffset.UTC)
        assertEquals(2, doDia.size)
        assertTrue(doDia.first().registradoEm.isBefore(doDia.last().registradoEm))
    }

    // ── Conflito de cadastro ──────────────────────────────────────────────

    @Test
    fun `cadastro alterado no servidor depois da leitura vai para decisao da pessoa`() {
        val decisao = ResolucaoDeConflito.paraCadastro(versaoBaseLocal = 3, versaoNoServidor = 5)

        assertTrue(decisao is ResolucaoDeConflito.Decisao.PerguntarAoUsuario)
    }

    @Test
    fun `cadastro em dia sobe sem perguntar`() {
        assertEquals(
            ResolucaoDeConflito.Decisao.Aceitar,
            ResolucaoDeConflito.paraCadastro(versaoBaseLocal = 5, versaoNoServidor = 5)
        )
        assertEquals(
            ResolucaoDeConflito.Decisao.Aceitar,
            ResolucaoDeConflito.paraCadastro(versaoBaseLocal = null, versaoNoServidor = 9)
        )
    }

    @Test
    fun `registro de campo nunca conflita`() {
        assertEquals(
            ResolucaoDeConflito.Decisao.Aceitar,
            ResolucaoDeConflito.paraRegistroDeCampo()
        )
    }
}
