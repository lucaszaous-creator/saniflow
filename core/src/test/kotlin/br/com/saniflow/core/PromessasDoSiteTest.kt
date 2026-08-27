package br.com.saniflow.core

import br.com.saniflow.core.agenda.GeradorDeAgenda
import br.com.saniflow.core.agenda.Periodicidade
import br.com.saniflow.core.agenda.Recorrencia
import br.com.saniflow.core.checklist.Comparativo
import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.core.checklist.Tendencia
import br.com.saniflow.core.documento.PastaDaUnidade
import br.com.saniflow.core.documento.SituacaoDoDocumento
import br.com.saniflow.core.ficha.FichaCalculada
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.FolhaDeProducao
import br.com.saniflow.core.ficha.IngredienteDaFicha
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.ficha.PassoDePreparo
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.BaixaDeLote
import br.com.saniflow.core.modelo.Compromisso
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Dinheiro
import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.Preco
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.core.modelo.TipoDocumento
import br.com.saniflow.core.modelo.UnidadeDeMedida
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.core.validade.AcaoSobreLote
import br.com.saniflow.core.validade.BloqueioDeLote
import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.core.validade.Permissao
import br.com.saniflow.core.validade.RegraDeValidade
import br.com.saniflow.core.validade.UnidadeDePrazo
import br.com.saniflow.core.validade.ValidadeCalculada
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * As promessas que o site faz e o domínio precisa sustentar.
 *
 * Cada teste aqui corresponde a uma linha do site comercial. Não é zelo
 * excessivo: o site é o contrato com quem assina, e o que ele anuncia é o que a
 * nutricionista vai dizer ao cliente que o produto faz.
 */
class BloqueioDeLoteTest {

    private val agora = LocalDateTime.of(2026, 8, 27, 10, 0)

    private val autoria = Autoria(
        profissionalId = Id("prof-1"),
        nome = "Ana Paula Ribeiro",
        registroProfissional = "CRN-3 12345",
        em = Instant.parse("2026-08-27T13:00:00Z")
    )

    private fun lote(venceEm: LocalDateTime, baixa: BaixaDeLote? = null) = Lote(
        unidadeId = Id("uni-1"),
        produtoId = Id("prod-1"),
        nomeDoProduto = "Purê de batata rústico",
        codigo = "L-2608-07",
        validade = ValidadeCalculada(
            manipuladoEm = venceEm.minusDays(5),
            venceEm = venceEm,
            conservacao = Conservacao.RESFRIADO,
            regraAplicada = RegraDeValidade(5, UnidadeDePrazo.DIAS)
        ),
        quantidade = 8.0,
        autoria = autoria,
        baixa = baixa
    )

    @Test
    fun `lote no prazo libera tudo`() {
        val bom = lote(agora.plusDays(3))
        AcaoSobreLote.entries.forEach {
            assertTrue(BloqueioDeLote.pode(bom, it, agora), "${it.name} deveria estar liberada")
        }
    }

    @Test
    fun `lote vencido nao imprime nem reimprime etiqueta`() {
        val vencido = lote(agora.minusDays(1))
        assertFalse(BloqueioDeLote.pode(vencido, AcaoSobreLote.IMPRIMIR_ETIQUETA, agora))
        assertFalse(BloqueioDeLote.pode(vencido, AcaoSobreLote.REIMPRIMIR_ETIQUETA, agora))
    }

    @Test
    fun `lote vencido nao circula`() {
        val vencido = lote(agora.minusDays(1))
        assertFalse(BloqueioDeLote.pode(vencido, AcaoSobreLote.MOVIMENTAR, agora))
        assertFalse(BloqueioDeLote.pode(vencido, AcaoSobreLote.CONSUMIR, agora))
    }

    @Test
    fun `lote vencido ainda aceita baixa`() {
        // Bloquear a baixa transformaria alimento vencido em registro invisível,
        // e é justamente o registro que a fiscalização cobra.
        val vencido = lote(agora.minusDays(1))
        assertTrue(BloqueioDeLote.pode(vencido, AcaoSobreLote.DAR_BAIXA, agora))
    }

    @Test
    fun `lote vencido ainda aceita temperatura e consulta`() {
        // Saber a que temperatura o lote vencido estava é o que uma investigação
        // de surto pergunta.
        val vencido = lote(agora.minusDays(1))
        assertTrue(BloqueioDeLote.pode(vencido, AcaoSobreLote.REGISTRAR_TEMPERATURA, agora))
        assertTrue(BloqueioDeLote.pode(vencido, AcaoSobreLote.CONSULTAR, agora))
    }

    @Test
    fun `a recusa diz a data e o que fazer`() {
        val vencido = lote(LocalDateTime.of(2026, 8, 25, 23, 59))
        val recusa = BloqueioDeLote.verificar(vencido, AcaoSobreLote.IMPRIMIR_ETIQUETA, agora)
        val motivo = assertIs<Permissao.Recusada>(recusa).motivo
        assertTrue(motivo.contains("25/08/2026"), motivo)
        assertTrue(motivo.contains("baixa"), motivo)
    }

    @Test
    fun `lote ja baixado so aceita consulta`() {
        val baixado = lote(
            agora.plusDays(3),
            baixa = BaixaDeLote(MotivoDeBaixa.DESCARTE_VENCIMENTO, 8.0, autoria = autoria)
        )
        assertTrue(BloqueioDeLote.pode(baixado, AcaoSobreLote.CONSULTAR, agora))
        assertFalse(BloqueioDeLote.pode(baixado, AcaoSobreLote.DAR_BAIXA, agora))
        assertFalse(BloqueioDeLote.pode(baixado, AcaoSobreLote.IMPRIMIR_ETIQUETA, agora))
    }
}

class DocumentoTest {

    private val hoje = LocalDate.of(2026, 8, 27)

    private fun documento(
        titulo: String,
        venceEm: LocalDate?,
        versao: Int = 1,
        substitui: Id? = null,
        id: Id = Id.novo()
    ) = Documento(
        id = id,
        unidadeId = Id("uni-1"),
        titulo = titulo,
        tipo = TipoDocumento.POP,
        versao = versao,
        emitidoEm = hoje.minusMonths(6),
        venceEm = venceEm,
        arquivo = null,
        substituiVersao = substitui
    )

    @Test
    fun `as faixas do documento nao sao as do alimento`() {
        // Renovar laudo laboratorial leva semanas: avisar com sete dias, como se
        // faz com um purê, seria avisar tarde demais.
        assertEquals(SituacaoDoDocumento.VENCIDO, SituacaoDoDocumento.de(documento("a", hoje.minusDays(1)), hoje))
        assertEquals(SituacaoDoDocumento.VENCE_EM_30_DIAS, SituacaoDoDocumento.de(documento("a", hoje.plusDays(20)), hoje))
        assertEquals(SituacaoDoDocumento.VENCE_EM_90_DIAS, SituacaoDoDocumento.de(documento("a", hoje.plusDays(60)), hoje))
        assertEquals(SituacaoDoDocumento.VIGENTE, SituacaoDoDocumento.de(documento("a", hoje.plusDays(200)), hoje))
        assertEquals(SituacaoDoDocumento.SEM_VALIDADE, SituacaoDoDocumento.de(documento("a", null), hoje))
    }

    @Test
    fun `so vencido e trinta dias exigem acao`() {
        assertTrue(SituacaoDoDocumento.VENCIDO.exigeAcao)
        assertTrue(SituacaoDoDocumento.VENCE_EM_30_DIAS.exigeAcao)
        assertFalse(SituacaoDoDocumento.VENCE_EM_90_DIAS.exigeAcao)
        assertFalse(SituacaoDoDocumento.VIGENTE.exigeAcao)
        assertFalse(SituacaoDoDocumento.SEM_VALIDADE.exigeAcao)
    }

    @Test
    fun `a lista ordena por urgencia, nao por nome`() {
        val lista = PastaDaUnidade.montar(
            listOf(
                documento("Alvará", hoje.plusDays(300)),
                documento("Zelo com pragas", hoje.minusDays(5)),
                documento("Manual", hoje.plusDays(20))
            ),
            hoje
        )
        assertEquals(listOf("Zelo com pragas", "Manual", "Alvará"), lista.map { it.documento.titulo })
    }

    @Test
    fun `versao substituida sai da lista e vira contagem`() {
        val antiga = Id("doc-v1")
        val lista = PastaDaUnidade.montar(
            listOf(
                documento("Manual", hoje.plusDays(200), versao = 1, id = antiga),
                documento("Manual", hoje.plusDays(300), versao = 2, substitui = antiga)
            ),
            hoje
        )
        assertEquals(1, lista.size)
        assertEquals(2, lista.single().documento.versao)
        assertEquals(1, lista.single().versoesAnteriores)
    }

    @Test
    fun `o rotulo de prazo fala em dias, no plural certo`() {
        val vencidoOntem = PastaDaUnidade.montar(listOf(documento("a", hoje.minusDays(1))), hoje).single()
        val venceHoje = PastaDaUnidade.montar(listOf(documento("a", hoje)), hoje).single()
        val emOitoDias = PastaDaUnidade.montar(listOf(documento("a", hoje.plusDays(8))), hoje).single()
        val semPrazo = PastaDaUnidade.montar(listOf(documento("a", null)), hoje).single()

        assertEquals("vencido há 1 dia", vencidoOntem.rotuloDePrazo())
        assertEquals("vence hoje", venceHoje.rotuloDePrazo())
        assertEquals("renovar em 8 dias", emOitoDias.rotuloDePrazo())
        assertEquals("sem prazo", semPrazo.rotuloDePrazo())
    }

    @Test
    fun `pendencias conta so o que exige acao`() {
        val documentos = listOf(
            documento("Vencido", hoje.minusDays(3)),
            documento("Renovar", hoje.plusDays(10)),
            documento("Tranquilo", hoje.plusDays(300))
        )
        assertEquals(2, PastaDaUnidade.pendencias(documentos, hoje))
    }
}

class RecorrenciaTest {

    private val unidade = Id("uni-1")
    private val profissional = Id("prof-1")

    private fun semanal(dia: DayOfWeek, inicio: LocalDate) = Recorrencia(
        unidadeId = unidade,
        profissionalId = profissional,
        periodicidade = Periodicidade.SEMANAL,
        diaDaSemana = dia,
        inicio = inicio
    )

    @Test
    fun `semanal cai sempre no mesmo dia da semana`() {
        val datas = GeradorDeAgenda.ocorrencias(
            semanal(DayOfWeek.WEDNESDAY, LocalDate.of(2026, 8, 1)),
            LocalDate.of(2026, 8, 1),
            LocalDate.of(2026, 8, 31)
        )
        assertTrue(datas.all { it.dayOfWeek == DayOfWeek.WEDNESDAY })
        assertEquals(
            listOf(5, 12, 19, 26),
            datas.map { it.dayOfMonth }
        )
    }

    @Test
    fun `quinzenal conta a partir do contrato, nao da janela`() {
        // Abrir a tela em outra semana não pode inverter a semana "sim".
        val recorrencia = Recorrencia(
            unidadeId = unidade,
            profissionalId = profissional,
            periodicidade = Periodicidade.QUINZENAL,
            diaDaSemana = DayOfWeek.WEDNESDAY,
            inicio = LocalDate.of(2026, 8, 5)
        )
        val janelaLonga = GeradorDeAgenda.ocorrencias(recorrencia, LocalDate.of(2026, 8, 1), LocalDate.of(2026, 9, 30))
        val janelaCurta = GeradorDeAgenda.ocorrencias(recorrencia, LocalDate.of(2026, 9, 1), LocalDate.of(2026, 9, 30))

        assertEquals(listOf(5, 19, 2, 16, 30), janelaLonga.map { it.dayOfMonth })
        assertEquals(listOf(2, 16, 30), janelaCurta.map { it.dayOfMonth })
    }

    @Test
    fun `mensal no dia 31 acontece em 28 de fevereiro`() {
        // Fevereiro é o pior mês para descobrir que a agenda estoura.
        val recorrencia = Recorrencia(
            unidadeId = unidade,
            profissionalId = profissional,
            periodicidade = Periodicidade.MENSAL,
            diaDoMes = 31,
            inicio = LocalDate.of(2026, 1, 31)
        )
        val datas = GeradorDeAgenda.ocorrencias(recorrencia, LocalDate.of(2026, 1, 1), LocalDate.of(2026, 3, 31))
        assertEquals(
            listOf(LocalDate.of(2026, 1, 31), LocalDate.of(2026, 2, 28), LocalDate.of(2026, 3, 31)),
            datas.map { it.toLocalDate() }
        )
    }

    @Test
    fun `o fim do contrato encerra a recorrencia`() {
        val recorrencia = semanal(DayOfWeek.WEDNESDAY, LocalDate.of(2026, 8, 1))
            .copy(fim = LocalDate.of(2026, 8, 15))
        val datas = GeradorDeAgenda.ocorrencias(recorrencia, LocalDate.of(2026, 8, 1), LocalDate.of(2026, 8, 31))
        assertEquals(listOf(5, 12), datas.map { it.dayOfMonth })
    }

    @Test
    fun `sob demanda nao gera nada`() {
        val recorrencia = Recorrencia(
            unidadeId = unidade,
            profissionalId = profissional,
            periodicidade = Periodicidade.SOB_DEMANDA,
            inicio = LocalDate.of(2026, 8, 1)
        )
        assertTrue(
            GeradorDeAgenda.ocorrencias(recorrencia, LocalDate.of(2026, 8, 1), LocalDate.of(2026, 12, 31)).isEmpty()
        )
    }

    @Test
    fun `visita remarcada no mesmo dia nao vira visita fantasma`() {
        val recorrencia = semanal(DayOfWeek.WEDNESDAY, LocalDate.of(2026, 8, 1))
        val jaAgendada = Compromisso(
            unidadeId = unidade,
            profissionalId = profissional,
            // Mesma quarta, horário diferente: a visita aconteceu.
            quando = LocalDateTime.of(2026, 8, 12, 14, 30)
        )
        val faltando = GeradorDeAgenda.faltando(
            recorrencia, listOf(jaAgendada), LocalDate.of(2026, 8, 1), LocalDate.of(2026, 8, 31)
        )
        assertEquals(listOf(5, 19, 26), faltando.map { it.dayOfMonth })
    }

    @Test
    fun `a recorrencia se descreve em portugues`() {
        assertEquals("Toda quarta, 09:00", semanal(DayOfWeek.WEDNESDAY, LocalDate.of(2026, 8, 1)).rotulo())
        assertEquals(
            "Dia 15, 14:00",
            Recorrencia(
                unidadeId = unidade,
                profissionalId = profissional,
                periodicidade = Periodicidade.MENSAL,
                diaDoMes = 15,
                hora = LocalTime.of(14, 0),
                inicio = LocalDate.of(2026, 8, 1)
            ).rotulo()
        )
    }

    @Test
    fun `recorrencia semanal sem dia da semana e recusada`() {
        val erro = runCatching {
            Recorrencia(
                unidadeId = unidade,
                profissionalId = profissional,
                periodicidade = Periodicidade.SEMANAL,
                inicio = LocalDate.of(2026, 8, 1)
            )
        }.exceptionOrNull()
        assertTrue(erro is IllegalArgumentException)
    }
}

class QuantidadeFormatadaTest {

    @Test
    fun `numero inteiro nao ganha casa decimal`() {
        assertEquals("8 kg", Quantidade(8.0, UnidadeDeMedida.QUILO).rotulo())
        assertEquals("40 un.", Quantidade(40.0, UnidadeDeMedida.UNIDADE).rotulo())
    }

    @Test
    fun `decimal usa virgula e no maximo tres casas`() {
        assertEquals("6,3 kg", Quantidade(6.3, UnidadeDeMedida.QUILO).rotulo())
        assertEquals("1,205 kg", Quantidade(1.2049, UnidadeDeMedida.QUILO).rotulo())
    }
}

/**
 * R03 · comparativo entre visitas.
 *
 * O teste que importa aqui não é o do percentual: é o da reincidência. Um item
 * não conforme em duas visitas seguidas é o achado que a consultoria precisa
 * levar para a reunião, e o único jeito de esse achado nunca aparecer é ninguém
 * comparar.
 */
class ComparativoTest {

    private val roteiro = RoteiroRdc216.roteiro()
    private val ana = Id("ana")
    private val marco = LocalDateTime.of(2026, 3, 12, 9, 0).toInstant(ZoneOffset.UTC)
    private val abril = LocalDateTime.of(2026, 4, 16, 9, 0).toInstant(ZoneOffset.UTC)

    @Test
    fun `item nao conforme nas duas visitas e reincidente`() {
        val problema = roteiro.itens[3]
        val antes = visita("v1", marco, naoConformes = setOf(problema.id, roteiro.itens[7].id))
        val agora = visita("v2", abril, naoConformes = setOf(problema.id))

        val comparativo = Comparativo.entre(antes, agora, roteiro, ZoneOffset.UTC)

        assertEquals(listOf(problema.id), comparativo.reincidentes.map { it.itemId })
        assertEquals(listOf(roteiro.itens[7].id), comparativo.resolvidos.map { it.itemId })
        assertTrue(comparativo.novos.isEmpty())
    }

    @Test
    fun `nao conformidade que aparece agora e nova, nao reincidente`() {
        val antes = visita("v1", marco, naoConformes = emptySet())
        val agora = visita("v2", abril, naoConformes = setOf(roteiro.itens[2].id))

        val comparativo = Comparativo.entre(antes, agora, roteiro, ZoneOffset.UTC)

        assertTrue(comparativo.reincidentes.isEmpty())
        assertEquals(1, comparativo.novos.size)
    }

    @Test
    fun `primeira visita e linha de base, nao melhora de noventa pontos`() {
        val comparativo = Comparativo.entre(null, visita("v1", marco, emptySet()), roteiro, ZoneOffset.UTC)

        assertNull(comparativo.variacao)
        assertEquals(Tendencia.SEM_BASE, comparativo.tendencia)
        assertTrue(comparativo.resumo().endsWith("primeira visita"))
    }

    @Test
    fun `variacao positiva vira melhora com a data da visita anterior`() {
        val antes = visita("v1", marco, naoConformes = roteiro.itens.take(5).map { it.id }.toSet())
        val agora = visita("v2", abril, naoConformes = emptySet())

        val comparativo = Comparativo.entre(antes, agora, roteiro, ZoneOffset.UTC)

        assertEquals(Tendencia.MELHOROU, comparativo.tendencia)
        assertTrue(comparativo.variacao!! > 0)
        assertTrue(comparativo.resumo().contains("desde 12/03"), comparativo.resumo())
    }

    @Test
    fun `bloco que piorou aparece na frente do que piorou menos`() {
        val primeiroBloco = roteiro.blocos.first()
        val itensDoBloco = roteiro.itensDoBloco(primeiroBloco)
        val antes = visita("v1", marco, naoConformes = emptySet())
        val agora = visita("v2", abril, naoConformes = itensDoBloco.map { it.id }.toSet())

        val comparativo = Comparativo.entre(antes, agora, roteiro, ZoneOffset.UTC)

        assertEquals(primeiroBloco, comparativo.blocosQuePioraram.first().bloco)
        assertEquals(0, comparativo.blocosQuePioraram.first().agora)
        assertEquals(100, comparativo.blocosQuePioraram.first().antes)
    }

    @Test
    fun `serie so conta visita encerrada`() {
        val emAndamento = visita("v1", marco, emptySet())
        val encerrada = visita("v2", abril, emptySet()).copy(encerradaEm = abril)

        val serie = Comparativo.serie(listOf(emAndamento, encerrada), roteiro, ZoneOffset.UTC)

        assertEquals(1, serie.size)
        assertEquals(Id("v2"), serie.single().visitaId)
    }

    @Test
    fun `serie devolve no maximo os pontos do grafico, do mais antigo ao mais novo`() {
        val visitas = (1..10).map { mes ->
            val quando = LocalDateTime.of(2026, mes, 5, 9, 0).toInstant(ZoneOffset.UTC)
            visita("v$mes", quando, emptySet()).copy(encerradaEm = quando)
        }

        val serie = Comparativo.serie(visitas, roteiro, ZoneOffset.UTC)

        assertEquals(Comparativo.PONTOS_NO_GRAFICO, serie.size)
        assertEquals(Id("v5"), serie.first().visitaId)
        assertEquals(Id("v10"), serie.last().visitaId)
    }

    private fun visita(id: String, quando: Instant, naoConformes: Set<Id>): Visita = Visita(
        id = Id(id),
        unidadeId = Id("unidade-1"),
        nomeDaUnidade = "Restaurante Bom Prato",
        roteiroId = roteiro.id,
        nomeDoRoteiro = roteiro.nome,
        donoId = ana,
        iniciadaEm = quando,
        respostas = roteiro.itens.associate { item ->
            item.id to RespostaDeVisita(
                itemId = item.id,
                resposta = if (item.id in naoConformes) {
                    RespostaDeItem.NAO_CONFORME
                } else {
                    RespostaDeItem.CONFORME
                },
                respondidoEm = quando
            )
        }
    )
}

/**
 * R07 · folha de produção.
 *
 * A folha existe para não levar custo de insumo para a bancada e para levar o
 * peso bruto, que é o que se separa do estoque. Os dois testes abaixo são
 * exatamente essas duas coisas.
 */
class FolhaDeProducaoTest {

    @Test
    fun `folha usa peso bruto e mostra o liquido so quando difere`() {
        val folha = FolhaDeProducao.de(fichaCalculada())

        val batata = folha.itens.single { it.nome == "Batata" }
        assertTrue(batata.temPerdaNaLimpeza)
        assertTrue(batata.rotuloDeQuantidade().startsWith("10 kg"), batata.rotuloDeQuantidade())
        assertTrue(batata.rotuloDeQuantidade().contains("líquido"), batata.rotuloDeQuantidade())

        val sal = folha.itens.single { it.nome == "Sal" }
        assertEquals("0,05 kg", sal.rotuloDeQuantidade())
    }

    @Test
    fun `passo critico sobrevive e a ordem e respeitada`() {
        val folha = FolhaDeProducao.de(fichaCalculada())

        assertTrue(folha.temPontoCritico)
        assertEquals(listOf(1, 2), folha.passos.map { it.ordem })
        assertTrue(folha.passos.last().pontoCritico)
    }

    @Test
    fun `cabecalho traz versao e peso da porcao`() {
        val folha = FolhaDeProducao.de(fichaCalculada())

        assertEquals("Purê de batata · v2 · 40 porções de 0,2 kg", folha.cabecalho())
    }

    private fun fichaCalculada(): FichaCalculada {
        val batata = Insumo(
            id = Id("batata"),
            nome = "Batata",
            preco = Preco(Dinheiro.deReais(4.99), Quantidade(1.0, UnidadeDeMedida.QUILO))
        )
        val sal = Insumo(
            id = Id("sal"),
            nome = "Sal",
            preco = Preco(Dinheiro.deReais(2.99), Quantidade(1.0, UnidadeDeMedida.QUILO))
        )
        val ficha = FichaTecnica(
            unidadeId = Id("unidade-1"),
            nome = "Purê de batata",
            versao = 2,
            porcoes = 40,
            rendimento = Quantidade(8.0, UnidadeDeMedida.QUILO),
            ingredientes = listOf(
                IngredienteDaFicha(
                    insumoId = batata.id,
                    nome = "Batata",
                    quantidadeBruta = Quantidade(10.0, UnidadeDeMedida.QUILO),
                    fatorDeCorrecao = 1.25
                ),
                IngredienteDaFicha(
                    insumoId = sal.id,
                    nome = "Sal",
                    quantidadeBruta = Quantidade(0.05, UnidadeDeMedida.QUILO)
                )
            ),
            modoDePreparo = listOf(
                PassoDePreparo(ordem = 2, descricao = "Cozinhar até 74 °C no centro", pontoCritico = true),
                PassoDePreparo(ordem = 1, descricao = "Descascar e lavar")
            )
        )
        return FichaCalculada(ficha, mapOf(batata.id to batata, sal.id to sal))
    }
}
