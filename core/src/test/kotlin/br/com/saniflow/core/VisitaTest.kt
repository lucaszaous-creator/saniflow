package br.com.saniflow.core

import br.com.saniflow.core.checklist.EncerramentoDaVisita
import br.com.saniflow.core.checklist.FaixaDeConformidade
import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Anexo
import br.com.saniflow.core.modelo.Assinatura
import br.com.saniflow.core.modelo.Coordenada
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.core.modelo.SituacaoDaVisita
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.core.relatorio.RelatorioDeVisita
import br.com.saniflow.core.sync.ResolucaoDeConflito
import java.time.Instant
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class VisitaTest {

    private val roteiro = RoteiroRdc216.roteiro()
    private val agora = Instant.parse("2026-08-26T18:00:00Z")
    private val ana = Id("prof-ana")
    private val marina = Id("prof-marina")

    @Test
    fun `roteiro rdc 216 tem quarenta e oito itens em doze blocos`() {
        assertEquals(48, roteiro.itens.size)
        assertEquals(12, roteiro.blocos.size)
        assertEquals(roteiro.itens.map { it.ordem }.distinct().size, roteiro.itens.size)
    }

    @Test
    fun `item nao se aplica sai do denominador do score`() {
        val score = ScoreDeConformidade.de(
            listOf(
                RespostaDeItem.CONFORME,
                RespostaDeItem.CONFORME,
                RespostaDeItem.NAO_CONFORME,
                RespostaDeItem.NAO_SE_APLICA,
                RespostaDeItem.NAO_SE_APLICA
            )
        )

        assertEquals(3, score.avaliados)
        assertEquals(5, score.respondidos)
        assertEquals(67, score.percentual)
    }

    @Test
    fun `roteiro so com nao se aplica devolve cem em vez de dividir por zero`() {
        val score = ScoreDeConformidade.de(listOf(RespostaDeItem.NAO_SE_APLICA))

        assertEquals(100, score.percentual)
    }

    @Test
    fun `score de noventa e dois por cento cai na faixa adequada`() {
        val score = ScoreDeConformidade(conformes = 44, naoConformes = 4, naoSeAplica = 0, naoRespondidos = 0)

        assertEquals(92, score.percentual)
        assertEquals(FaixaDeConformidade.ADEQUADA, score.faixa)
        assertEquals(14, score.variacaoContra(78))
    }

    @Test
    fun `faixas de conformidade separam risco por corte`() {
        assertEquals(FaixaDeConformidade.CRITICA, FaixaDeConformidade.de(61))
        assertEquals(FaixaDeConformidade.ATENCAO, FaixaDeConformidade.de(74))
        assertEquals(FaixaDeConformidade.ADEQUADA, FaixaDeConformidade.de(92))
        assertEquals(FaixaDeConformidade.EXCELENTE, FaixaDeConformidade.de(96))
    }

    @Test
    fun `contagem de respondidos acompanha o preenchimento em campo`() {
        val visita = visitaCom(respondidos = 34)
        val score = ScoreDeConformidade.de(visita, roteiro)

        assertEquals(34, score.respondidos)
        assertEquals(48, score.total)
        assertFalse(score.completo)
    }

    @Test
    fun `visita incompleta nao pode ser encerrada`() {
        val visita = visitaCom(respondidos = 34)
        val pendencias = EncerramentoDaVisita.pendenciasPara(visita, roteiro)

        assertFalse(EncerramentoDaVisita.podeEncerrar(visita, roteiro))
        assertEquals(14, pendencias.count { it.descricao.startsWith("Item sem resposta") })
    }

    @Test
    fun `nao conformidade sem foto barra o encerramento`() {
        val item = roteiro.itens.first()
        val visita = visitaCompleta().let { completa ->
            completa.copy(
                respostas = completa.respostas + (
                    item.id to RespostaDeVisita(
                        itemId = item.id,
                        resposta = RespostaDeItem.NAO_CONFORME,
                        respondidoEm = agora
                    )
                    )
            )
        }

        val pendencias = EncerramentoDaVisita.pendenciasPara(visita, roteiro)
        assertTrue(pendencias.any { it.descricao.startsWith("Não conformidade sem foto") })
    }

    @Test
    fun `nao conformidade com foto anexada libera o encerramento`() {
        val item = roteiro.itens.first()
        val visita = visitaCompleta().let { completa ->
            completa.copy(
                respostas = completa.respostas + (
                    item.id to RespostaDeVisita(
                        itemId = item.id,
                        resposta = RespostaDeItem.NAO_CONFORME,
                        anexos = listOf(
                            Anexo(
                                caminhoLocal = "/dados/foto.jpg",
                                capturadoEm = agora,
                                onde = Coordenada(-23.5505, -46.6333)
                            )
                        ),
                        respondidoEm = agora
                    )
                    )
            )
        }

        assertTrue(EncerramentoDaVisita.podeEncerrar(visita, roteiro))
    }

    @Test
    fun `sem assinatura nao ha encerramento`() {
        val visita = visitaCompleta().copy(assinatura = null)

        assertTrue(
            EncerramentoDaVisita.pendenciasPara(visita, roteiro)
                .any { it.descricao.contains("Assinatura") }
        )
    }

    @Test
    fun `prazo sugerido acompanha a gravidade`() {
        val hoje = LocalDate.of(2026, 8, 26)

        assertEquals(LocalDate.of(2026, 8, 29), EncerramentoDaVisita.prazoSugerido(Gravidade.ALTA, hoje))
        assertEquals(LocalDate.of(2026, 9, 10), EncerramentoDaVisita.prazoSugerido(Gravidade.MEDIA, hoje))
        assertEquals(LocalDate.of(2026, 9, 25), EncerramentoDaVisita.prazoSugerido(Gravidade.BAIXA, hoje))
    }

    @Test
    fun `apontamento fora do prazo aparece como atrasado`() {
        val apontamento = NaoConformidade(
            visitaId = Id("v"),
            itemId = null,
            descricao = "Sabonete líquido ausente na pia de higienização",
            gravidade = Gravidade.ALTA,
            prazo = LocalDate.of(2026, 8, 29),
            responsavel = "Gerente da unidade",
            abertaEm = Instant.parse("2026-08-23T12:00:00Z")
        )

        assertTrue(apontamento.atrasada(LocalDate.of(2026, 8, 30)))
        assertFalse(apontamento.atrasada(LocalDate.of(2026, 8, 28)))
        assertEquals(3, apontamento.idadeEmDias(LocalDate.of(2026, 8, 26)))
    }

    // ── Trava por profissional ────────────────────────────────────────────

    @Test
    fun `so o dono escreve na visita`() {
        val visita = visitaCom(respondidos = 5)

        assertTrue(visita.podeEditar(ana))
        assertFalse(visita.podeEditar(marina))
    }

    @Test
    fun `visita encerrada nao aceita mais escrita nem do dono`() {
        val visita = visitaCom(respondidos = 48).copy(situacao = SituacaoDaVisita.ENCERRADA)

        assertFalse(visita.podeEditar(ana))
    }

    @Test
    fun `conflito de dono nao mescla respostas em silencio`() {
        val local = visitaCom(respondidos = 10)
        val noServidor = local.copy(donoId = marina)

        val decisao = ResolucaoDeConflito.paraVisita(local, noServidor)
        assertTrue(decisao is ResolucaoDeConflito.Decisao.PerguntarAoUsuario)
    }

    @Test
    fun `visita ja encerrada no servidor descarta a versao local`() {
        val local = visitaCom(respondidos = 10)
        val noServidor = local.copy(donoId = marina, situacao = SituacaoDaVisita.ENCERRADA)

        val decisao = ResolucaoDeConflito.paraVisita(local, noServidor)
        assertTrue(decisao is ResolucaoDeConflito.Decisao.DescartarLocal)
    }

    @Test
    fun `mesmo dono sobe sem perguntar nada`() {
        val local = visitaCom(respondidos = 10)

        assertEquals(
            ResolucaoDeConflito.Decisao.Aceitar,
            ResolucaoDeConflito.paraVisita(local, local.copy(respostas = emptyMap()))
        )
    }

    // ── Relatório ─────────────────────────────────────────────────────────

    @Test
    fun `relatorio agrupa por bloco e calcula score de cada um`() {
        val relatorio = RelatorioDeVisita.montar(
            visitaCompleta(), roteiro, "Ana Paula Ribeiro", "CRN-3 12345"
        )

        assertEquals(12, relatorio.blocos.size)
        assertEquals(48, relatorio.blocos.sumOf { it.itens.size })
        assertEquals(100, relatorio.score.percentual)
    }

    @Test
    fun `relatorio compara com a visita anterior`() {
        val relatorio = RelatorioDeVisita.montar(
            visitaCom(respondidos = 48, conformes = 44).copy(scoreAnterior = 78),
            roteiro, "Ana Paula Ribeiro", "CRN-3 12345"
        )

        assertEquals(92, relatorio.score.percentual)
        assertEquals("+14 pontos", relatorio.variacao())
    }

    @Test
    fun `primeira visita nao inventa comparacao`() {
        val relatorio = RelatorioDeVisita.montar(
            visitaCompleta(), roteiro, "Ana Paula Ribeiro", null
        )

        assertEquals("primeira visita", relatorio.variacao())
    }

    // ── Apoio ─────────────────────────────────────────────────────────────

    private fun visitaCom(respondidos: Int, conformes: Int = respondidos): Visita {
        val respostas = roteiro.itens.take(respondidos).mapIndexed { indice, item ->
            item.id to RespostaDeVisita(
                itemId = item.id,
                resposta = if (indice < conformes) RespostaDeItem.CONFORME else RespostaDeItem.NAO_CONFORME,
                respondidoEm = agora
            )
        }.toMap()

        return Visita(
            id = Id("visita-1"),
            unidadeId = Id("unidade-bom-prato"),
            nomeDaUnidade = "Restaurante Bom Prato",
            roteiroId = roteiro.id,
            nomeDoRoteiro = roteiro.nome,
            donoId = ana,
            iniciadaEm = agora,
            respostas = respostas
        )
    }

    private fun visitaCompleta(): Visita = visitaCom(respondidos = 48).copy(
        assinatura = Assinatura(
            nomeDeQuemRecebeu = "C. Nogueira",
            cargo = "Gerente",
            tracadoPng = byteArrayOf(1, 2, 3),
            coletadaEm = agora
        )
    )
}
