package br.com.saniflow

import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.LeituraDeResfriamento
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.notificacao.AvisoDeResfriamento
import br.com.saniflow.notificacao.AvisoDeResfriamento.Estagio
import br.com.saniflow.notificacao.PrazoDeValidade
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * Os textos da Live Update do resfriamento.
 *
 * O mesmo cenário das capturas (`CapturasDoAvisoTest`) e da Live Activity do
 * iOS (`PainelDeResfriamentoTests`): frango desfiado, de 65 °C a 4 °C em duas
 * horas, começando às 14:30 de Brasília.
 */
class AvisoDeResfriamentoTest {

    private val fuso = ZoneId.of("America/Sao_Paulo")
    private val inicio = Instant.parse("2026-11-05T17:30:00Z") // 14:30 em Brasília
    private fun as_(hora: Int, minuto: Int): Instant =
        inicio.plus(Duration.ofMinutes(((hora - 14) * 60 + minuto - 30).toLong()))

    private fun resfriamento(
        vararg leituras: Pair<Instant, Double>,
        concluidoEm: Instant? = null
    ) = Resfriamento(
        id = Id("resf-1"),
        unidadeId = Id("unidade-1"),
        loteId = Id("lote-1"),
        nomeDoProduto = "Frango desfiado",
        codigoDoLote = "L-2511-04",
        iniciadoEm = inicio,
        temperaturaInicial = 65.0,
        temperaturaAlvo = 4.0,
        limiteEmHoras = 2,
        leituras = leituras.map { LeituraDeResfriamento(it.first, it.second) },
        concluidoEm = concluidoEm,
        autoria = Autoria(Id("prof-1"), "Carla", null, inicio)
    )

    @Test
    fun `no prazo diz ate quando, quanto falta e o lote`() {
        val aviso = AvisoDeResfriamento.de(resfriamento(as_(15, 43) to 21.0), as_(15, 43), fuso)

        assertEquals(Estagio.NO_PRAZO, aviso.estagio)
        assertEquals("Frango desfiado · 21 °C", aviso.titulo)
        assertEquals("Chegar a 4 °C até 16:30 · faltam 47 min · L-2511-04", aviso.texto)
        assertEquals("Resfriamento · no prazo", aviso.subtexto)
        assertEquals("47 min", aviso.pastilha)
        assertEquals(72, aviso.progresso)
        assertEquals("Registrar medição", aviso.acao)
    }

    @Test
    fun `ritmo lento avisa antes do prazo, com a previsao`() {
        val aviso = AvisoDeResfriamento.de(resfriamento(as_(16, 5) to 30.0), as_(16, 5), fuso)

        assertEquals(Estagio.PERTO_DO_LIMITE, aviso.estagio)
        assertEquals(
            "No ritmo atual chega a 4 °C às 17:15, depois do prazo de 16:30 · L-2511-04",
            aviso.texto
        )
        assertEquals("25 min", aviso.pastilha)
    }

    @Test
    fun `meia hora antes do prazo muda de estagio mesmo no ritmo certo`() {
        // Caindo rápido o bastante para chegar a tempo, mas com 20 min de prazo.
        val aviso = AvisoDeResfriamento.de(resfriamento(as_(16, 10) to 6.0), as_(16, 10), fuso)

        assertEquals(Estagio.PERTO_DO_LIMITE, aviso.estagio)
        assertEquals("Chegar a 4 °C até 16:30 · faltam 20 min · L-2511-04", aviso.texto)
    }

    @Test
    fun `prazo estourado diz desde quando e o que fazer`() {
        val aviso = AvisoDeResfriamento.de(resfriamento(as_(16, 5) to 30.0), as_(16, 42), fuso)

        assertEquals(Estagio.FORA_DO_PRAZO, aviso.estagio)
        assertEquals("Prazo de 16:30 passou há 12 min · meça e registre · L-2511-04", aviso.texto)
        assertEquals("+12 min", aviso.pastilha)
        assertEquals("Resfriamento · fora do prazo", aviso.subtexto)
        assertEquals("Registrar medição", aviso.acao)
    }

    @Test
    fun `concluido mostra a temperatura final e sai sem botao`() {
        val fim = as_(16, 18)
        val aviso = AvisoDeResfriamento.de(
            resfriamento(as_(15, 43) to 21.0, fim to 3.8, concluidoEm = fim), as_(16, 19), fuso
        )

        assertEquals(Estagio.CONCLUIDO_NO_PRAZO, aviso.estagio)
        assertEquals("Frango desfiado · 3,8 °C", aviso.titulo)
        assertEquals("Chegou a 3,8 °C às 16:18, dentro do prazo de 16:30 · L-2511-04", aviso.texto)
        assertEquals("Concluído no prazo", aviso.subtexto)
        assertEquals("3,8 °C", aviso.pastilha)
        assertEquals(100, aviso.progresso)
        assertNull(aviso.acao)
    }

    @Test
    fun `concluido depois do prazo fica registrado como tal`() {
        val fim = as_(16, 50)
        val aviso = AvisoDeResfriamento.de(resfriamento(fim to 4.0, concluidoEm = fim), as_(16, 51), fuso)

        assertEquals(Estagio.CONCLUIDO_FORA_DO_PRAZO, aviso.estagio)
        assertEquals("Chegou a 4 °C às 16:50, depois do prazo de 16:30 · L-2511-04", aviso.texto)
    }

    @Test
    fun `outros resfriamentos aparecem como contagem`() {
        val um = AvisoDeResfriamento.de(resfriamento(), as_(14, 40), fuso, outrosEmAndamento = 1)
        val dois = AvisoDeResfriamento.de(resfriamento(), as_(14, 40), fuso, outrosEmAndamento = 2)

        assertTrue(um.texto.endsWith(" · +1 resfriamento em andamento"))
        assertTrue(dois.texto.endsWith(" · +2 resfriamentos em andamento"))
        assertEquals("1 h 50", um.pastilha)
    }

    @Test
    fun `a pastilha cabe em sete caracteres`() {
        val casos = listOf(
            AvisoDeResfriamento.de(resfriamento(), as_(14, 30), fuso),
            AvisoDeResfriamento.de(resfriamento(), as_(14, 31), fuso),
            AvisoDeResfriamento.de(resfriamento(), as_(16, 29), fuso),
            AvisoDeResfriamento.de(resfriamento(), as_(17, 35), fuso),
            AvisoDeResfriamento.de(resfriamento(), as_(19, 0), fuso)
        )
        casos.forEach { assertTrue("'${it.pastilha}' não cabe", it.pastilha.length <= 7) }
        assertEquals("2 h", casos[0].pastilha)
        assertEquals("+1 h 05", casos[3].pastilha)
    }

    @Test
    fun `temperatura com virgula, menos tipografico e espaco`() {
        assertEquals("21 °C", AvisoDeResfriamento.temperatura(21.0))
        assertEquals("7,8 °C", AvisoDeResfriamento.temperatura(7.84))
        assertEquals("−18 °C", AvisoDeResfriamento.temperatura(-18.0))
        assertEquals("0 °C", AvisoDeResfriamento.temperatura(-0.04))
    }

    @Test
    fun `duracao arredonda para cima e nunca diz zero`() {
        assertEquals("1 min", AvisoDeResfriamento.duracao(Duration.ofSeconds(10)))
        assertEquals("1 min", AvisoDeResfriamento.duracao(Duration.ZERO))
        assertEquals("47 min", AvisoDeResfriamento.duracao(Duration.ofSeconds(46 * 60 + 1)))
        assertEquals("1 h 12 min", AvisoDeResfriamento.duracao(Duration.ofMinutes(72)))
        assertEquals("2 h", AvisoDeResfriamento.duracao(Duration.ofMinutes(120)))
    }

    @Test
    fun `prazo de validade no alerta diz o dia e a hora`() {
        val agora = LocalDateTime.of(2026, 11, 5, 15, 43)
        assertEquals("vence hoje às 18:00", PrazoDeValidade.rotulo(LocalDateTime.of(2026, 11, 5, 18, 0), agora))
        assertEquals("venceu hoje às 11:00", PrazoDeValidade.rotulo(LocalDateTime.of(2026, 11, 5, 11, 0), agora))
        assertEquals("vence amanhã às 11:30", PrazoDeValidade.rotulo(LocalDateTime.of(2026, 11, 6, 11, 30), agora))
        assertEquals("vence em 3 dias, 08/11", PrazoDeValidade.rotulo(LocalDateTime.of(2026, 11, 8, 9, 0), agora))
        assertEquals("venceu ontem às 22:00", PrazoDeValidade.rotulo(LocalDateTime.of(2026, 11, 4, 22, 0), agora))
        assertEquals("venceu em 01/11", PrazoDeValidade.rotulo(LocalDateTime.of(2026, 11, 1, 8, 0), agora))
    }
}
