package br.com.saniflow.core

import br.com.saniflow.core.checklist.BlocoComparado
import br.com.saniflow.core.checklist.ComparativoDeVisitas
import br.com.saniflow.core.checklist.FaixaDeConformidade
import br.com.saniflow.core.checklist.PontoDeConformidade
import br.com.saniflow.core.checklist.Reincidencia
import br.com.saniflow.core.modelo.AcaoCorretiva
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.FaixaTemperatura
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.SituacaoCompromisso
import br.com.saniflow.core.modelo.SituacaoDoRoteiro
import br.com.saniflow.core.modelo.TipoCompromisso
import br.com.saniflow.core.modelo.TipoDocumento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.painel.AcaoNoDia
import br.com.saniflow.core.painel.BuscaLocal
import br.com.saniflow.core.painel.Carteira
import br.com.saniflow.core.painel.CompromissoNoPainel
import br.com.saniflow.core.painel.ConformidadeDaUnidade
import br.com.saniflow.core.painel.EquipeDaSemana
import br.com.saniflow.core.painel.EstadoDosModulos
import br.com.saniflow.core.painel.GravidadeDoAlerta
import br.com.saniflow.core.painel.LinhaDoTempo
import br.com.saniflow.core.painel.MomentoNoDia
import br.com.saniflow.core.painel.Pesquisavel
import br.com.saniflow.core.painel.PrecisaDeAtencao
import br.com.saniflow.core.painel.TipoDeAlerta
import br.com.saniflow.core.painel.TipoDeResultado
import br.com.saniflow.core.painel.TipoDeTarefa
import br.com.saniflow.core.painel.TurnoDaCozinha
import br.com.saniflow.core.painel.UnidadeNaCarteira
import br.com.saniflow.core.painel.UrgenciaDaTarefa
import br.com.saniflow.core.painel.VisitaNoPainel
import br.com.saniflow.core.painel.iniciais
import br.com.saniflow.core.painel.mesCurto
import br.com.saniflow.core.painel.primeiroNome
import br.com.saniflow.core.validade.ValidadeCalculada
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PainelTest {

    private val ana = Id("prof-ana")
    private val carla = Id("prof-carla")
    private val vilaNova = Id("unidade-vila-nova")
    private val bomPrato = Id("unidade-bom-prato")
    private val aurora = Id("unidade-aurora")
    private val utc = ZoneOffset.UTC

    /** Quarta-feira, 28 de outubro, 14h02. */
    private val agora = LocalDateTime.of(2026, 10, 28, 14, 2)
    private val hoje = agora.toLocalDate()

    private fun autoria(em: LocalDateTime, nome: String = "Ana Paula Ribeiro") =
        Autoria(ana, nome, null, em.toInstant(utc))

    private fun compromisso(
        id: String, unidade: Id, nome: String, quando: LocalDateTime,
        quem: Id = ana, quemNome: String = "Ana Paula Ribeiro",
        tipo: TipoCompromisso = TipoCompromisso.VISITA_TECNICA,
        situacao: SituacaoCompromisso = SituacaoCompromisso.AGENDADA
    ) = CompromissoNoPainel(Id(id), unidade, nome, quem, quemNome, quando, 90, tipo, situacao)

    // ── Linha do tempo ────────────────────────────────────────────────────

    @Test
    fun `linha do dia junta visita feita, visita em curso e compromisso delegado em ordem de hora`() {
        val visitas = listOf(
            VisitaNoPainel(Id("v-1"), vilaNova, "Vila Nova", ana, hoje.atTime(8, 30), hoje.atTime(10, 0), 48, 48, 92),
            VisitaNoPainel(Id("v-2"), bomPrato, "Bom Prato", ana, hoje.atTime(11, 10), null, 34, 48, null)
        )
        val compromissos = listOf(
            compromisso("c-1", vilaNova, "Vila Nova", hoje.atTime(8, 30)),
            compromisso("c-2", aurora, "E.M. Aurora", hoje.atTime(16, 0), carla, "Carla Mendes", TipoCompromisso.REINSPECAO),
            compromisso("c-3", aurora, "E.M. Aurora", hoje.plusDays(1).atTime(9, 0))
        )

        val dia = LinhaDoTempo.doDia(ana, compromissos, visitas, agora)

        assertEquals(listOf("Vila Nova", "Bom Prato", "E.M. Aurora"), dia.map { it.titulo })
        assertEquals(listOf(MomentoNoDia.FEITO, MomentoNoDia.AGORA, MomentoNoDia.A_SEGUIR), dia.map { it.momento })
        assertEquals("Visita encerrada · 92%", dia[0].detalhe)
        assertEquals("34 de 48 itens", dia[1].detalhe)
        assertEquals(AcaoNoDia.CONTINUAR, dia[1].acao)
        assertEquals("Reinspeção · com Carla", dia[2].detalhe)
        assertEquals("em 2 h", dia[2].rotuloDoMomento)
        assertTrue(dia[2].delegado)
    }

    @Test
    fun `compromisso cancelado sai e compromisso passado sem visita fica atrasado`() {
        val dia = LinhaDoTempo.doDia(ana, listOf(
            compromisso("c-1", vilaNova, "Vila Nova", hoje.atTime(9, 0)),
            compromisso("c-2", aurora, "E.M. Aurora", hoje.atTime(15, 0), situacao = SituacaoCompromisso.CANCELADA)
        ), emptyList(), agora)

        assertEquals(1, dia.size)
        assertEquals(MomentoNoDia.ATRASADO, dia.single().momento)
        assertEquals("atrasada", dia.single().rotuloDoMomento)
    }

    @Test
    fun `espera curta em minutos e longa em horas cheias`() {
        assertEquals("em 40 min", LinhaDoTempo.rotuloDeEspera(agora, agora.plusMinutes(40)))
        assertEquals("em 2 h", LinhaDoTempo.rotuloDeEspera(agora, agora.plusMinutes(118)))
    }

    @Test
    fun `nome curto e iniciais`() {
        assertEquals("Carla", primeiroNome("Carla Mendes"))
        assertEquals("AP", iniciais("Ana Paula Ribeiro"))
        assertEquals("E", iniciais("Equipe da cozinha"))
    }

    // ── Precisa de atenção ────────────────────────────────────────────────

    private fun lote(id: String, vence: LocalDateTime, local: String? = "Câmara 1") = Lote(
        id = Id(id), unidadeId = vilaNova, produtoId = Id("p"), nomeDoProduto = "Molho branco", codigo = "L-$id",
        validade = ValidadeCalculada(vence.minusDays(1), vence, null, Conservacao.RESFRIADO),
        quantidade = 1.0, nomeDoLocal = local, autoria = autoria(agora)
    )

    private fun medicao(equipamento: String, leitura: Double, em: LocalDateTime, corrigida: Boolean = false) = MedicaoDeTemperatura(
        unidadeId = vilaNova, equipamentoId = Id(equipamento), nomeDoEquipamento = "Câmara 2",
        faixa = FaixaTemperatura(0.0, 5.0), leitura = leitura, turno = Turno.de(em.hour), autoria = autoria(em),
        acaoCorretiva = if (corrigida) AcaoCorretiva("Porta ajustada", autoria(em)) else null
    )

    private fun apontamento(prazo: LocalDate) = NaoConformidade(
        visitaId = Id("v"), itemId = null, descricao = "Pia sem papel", gravidade = Gravidade.MEDIA,
        prazo = prazo, responsavel = "C. Nogueira", abertaEm = Instant.EPOCH
    )

    @Test
    fun `alertas mostram so o que tem pendencia, na ordem fixa do cartao`() {
        val alertas = PrecisaDeAtencao.alertas(
            naoConformidadesAbertas = listOf(apontamento(hoje.minusDays(2)), apontamento(hoje.minusDays(1)), apontamento(hoje.plusDays(3))),
            medicoes = listOf(medicao("cam-2", 7.4, hoje.atTime(7, 5))),
            lotesAtivos = listOf(lote("1", hoje.atTime(16, 0)), lote("2", hoje.atTime(20, 0)), lote("3", hoje.plusDays(2).atTime(9, 0))),
            documentos = listOf(
                Documento(Id("alvara"), vilaNova, "Alvará sanitário", TipoDocumento.ALVARA, 1, hoje.minusYears(1), hoje.plusDays(20), null)
            ),
            agora = agora
        )

        assertEquals(
            listOf(TipoDeAlerta.ACOES_ATRASADAS, TipoDeAlerta.TEMPERATURA, TipoDeAlerta.LOTES_DE_HOJE, TipoDeAlerta.DOCUMENTOS),
            alertas.map { it.tipo }
        )
        assertEquals("2", alertas[0].valor)
        assertEquals("ações corretivas atrasadas", alertas[0].rotulo)
        assertEquals("7,4°C", alertas[1].valor)
        assertEquals("Câmara 2 fora da faixa", alertas[1].rotulo)
        assertEquals("lotes vencem hoje", alertas[2].rotulo)
        assertEquals("20 d", alertas[3].valor)
        assertEquals(GravidadeDoAlerta.INFORMATIVA, alertas[3].gravidade)
    }

    @Test
    fun `sem pendencia o bloco fica vazio e leitura corrigida depois nao alerta`() {
        val alertas = PrecisaDeAtencao.alertas(
            naoConformidadesAbertas = listOf(apontamento(hoje)),
            medicoes = listOf(medicao("cam-2", 7.4, hoje.atTime(7, 5)), medicao("cam-2", 3.0, hoje.atTime(9, 0))),
            lotesAtivos = listOf(lote("1", hoje.plusDays(3).atTime(9, 0))),
            documentos = listOf(
                Documento(Id("manual"), vilaNova, "Manual", TipoDocumento.MANUAL_BOAS_PRATICAS, 1, hoje.minusYears(1), hoje.plusDays(90), null)
            ),
            agora = agora
        )
        assertTrue(alertas.isEmpty())
    }

    @Test
    fun `documento substituido por nova versao nao vence mais`() {
        val antigo = Documento(Id("agua-1"), vilaNova, "Laudo da água", TipoDocumento.LAUDO_AGUA, 1, hoje.minusYears(1), hoje.plusDays(5), null)
        val novo = antigo.copy(id = Id("agua-2"), versao = 2, venceEm = hoje.plusMonths(6), substituiVersao = antigo.id)
        assertTrue(PrecisaDeAtencao.alertas(emptyList(), emptyList(), emptyList(), listOf(antigo, novo), agora).isEmpty())
    }

    // ── Carteira ──────────────────────────────────────────────────────────

    @Test
    fun `carteira ordena por faixa, depois acoes abertas, depois tempo sem visita`() {
        val unidades = listOf(
            UnidadeNaCarteira(bomPrato, "Restaurante Bom Prato", 88, 0, 12, visitaEmAndamento = true),
            UnidadeNaCarteira(Id("sul"), "Cozinha Central Sul", 79, 0, 41),
            UnidadeNaCarteira(aurora, "E.M. Aurora", 64, 5, 20, compromissoDeHoje = TipoCompromisso.REINSPECAO),
            UnidadeNaCarteira(vilaNova, "Vila Nova", 96, 0, 45)
        )

        val ordem = Carteira.porRisco(unidades)

        assertEquals(listOf("E.M. Aurora", "Vila Nova", "Cozinha Central Sul", "Restaurante Bom Prato"), ordem.map { it.nome })
        assertEquals("5 ações abertas · reinspeção hoje", ordem[0].detalhe())
        assertEquals("Sem visita há 41 dias", ordem[2].detalhe())
        assertEquals("Visita em andamento", ordem[3].detalhe())
        assertEquals(FaixaDeConformidade.CRITICA, ordem[0].faixa)
    }

    @Test
    fun `unidade sem visita encerrada fica junto das de atencao`() {
        val ordem = Carteira.porRisco(listOf(
            UnidadeNaCarteira(Id("a"), "Adequada recente", 90, 0, 3),
            UnidadeNaCarteira(Id("b"), "Nova", null, 0, null)
        ))
        assertEquals("Nova", ordem.first().nome)
        assertEquals("Sem visita encerrada", ordem.first().detalhe())
        assertEquals("Última visita há 3 dias", ordem.last().detalhe())
    }

    @Test
    fun `lote vencido pesa como nota critica e lote em 48 h como atencao`() {
        val ordem = Carteira.porRisco(listOf(
            UnidadeNaCarteira(Id("a"), "Adequada", 95, 0, 2),
            UnidadeNaCarteira(Id("b"), "Vence amanhã", 95, 0, 2, lotesVencemEm48h = 2),
            UnidadeNaCarteira(Id("c"), "Nota de atenção", 72, 0, 2),
            UnidadeNaCarteira(Id("d"), "Com vencido", 95, 0, 2, lotesVencidos = 1)
        ))
        assertEquals(listOf("Com vencido", "Vence amanhã", "Nota de atenção", "Adequada"), ordem.map { it.nome })
        assertEquals(0, Carteira.nivelDeRisco(ordem[0]))
        assertEquals(1, Carteira.nivelDeRisco(ordem[1]))
        assertEquals(2, Carteira.nivelDeRisco(ordem[3]))
        assertEquals("1 lote vencido", ordem[0].detalhe())
    }

    // ── Conformidade ──────────────────────────────────────────────────────

    @Test
    fun `cartao de conformidade le variacao, pior bloco e reincidentes do comparativo`() {
        val anterior = PontoDeConformidade(Id("a"), LocalDate.of(2026, 8, 10), 82, 6)
        val atual = PontoDeConformidade(Id("b"), LocalDate.of(2026, 9, 12), 88, 4)
        val comparativo = ComparativoDeVisitas(
            anterior = anterior, atual = atual,
            blocos = listOf(BlocoComparado("Higienização", 80, 71), BlocoComparado("Armazenamento", 90, 100)),
            reincidentes = listOf(Reincidencia(Id("i1"), "Higienização", "Pia"), Reincidencia(Id("i2"), "Higienização", "Ralo")),
            resolvidos = emptyList(), novos = emptyList()
        )

        val cartao = ConformidadeDaUnidade.de(comparativo, listOf(anterior, atual))

        assertEquals("▲ 6 pontos", cartao.rotuloDaVariacao())
        assertEquals("Pior bloco · Higienização 71%", cartao.rotuloDoPiorBloco())
        assertEquals("2 reincidentes", cartao.rotuloDeReincidentes())
        assertEquals("última visita · 12 de setembro", cartao.rotuloDaData())
        assertEquals("set", mesCurto(atual.data))
        assertEquals(FaixaDeConformidade.ADEQUADA, cartao.faixa)
    }

    @Test
    fun `primeira visita nao tem variacao`() {
        val atual = PontoDeConformidade(Id("b"), hoje, 100, 0)
        val cartao = ConformidadeDaUnidade.de(
            ComparativoDeVisitas(null, atual, listOf(BlocoComparado("Higienização", null, 100)), emptyList(), emptyList(), emptyList()),
            emptyList()
        )
        assertNull(cartao.rotuloDaVariacao())
        assertNull(cartao.rotuloDoPiorBloco())
        assertEquals(listOf(atual), cartao.serie)
    }

    // ── Turno da cozinha ──────────────────────────────────────────────────

    @Test
    fun `tarefas do turno sobem fora da faixa, depois resfriamento, pendentes e feitas por ultimo`() {
        val manha = hoje.atTime(7, 30)
        val equipamentos = listOf(
            Equipamento(Id("cam-1"), vilaNova, "Câmara 1", FaixaTemperatura(0.0, 5.0)),
            Equipamento(Id("cam-2"), vilaNova, "Câmara 2", FaixaTemperatura(0.0, 5.0)),
            Equipamento(Id("free"), vilaNova, "Freezer", FaixaTemperatura.CONGELADOR),
            Equipamento(Id("noite"), vilaNova, "Balcão da noite", FaixaTemperatura.BALCAO_QUENTE, turnosObrigatorios = setOf(Turno.NOITE))
        )
        val medicoes = listOf(
            medicao("cam-1", 3.2, hoje.atTime(7, 2)),
            medicao("cam-2", 7.4, hoje.atTime(7, 5))
        )
        val resfriamento = Resfriamento(
            unidadeId = vilaNova, loteId = null, nomeDoProduto = "Frango", codigoDoLote = null,
            iniciadoEm = hoje.atTime(6, 0).toInstant(utc), temperaturaInicial = 55.0, temperaturaAlvo = 10.0,
            autoria = autoria(hoje.atTime(6, 0))
        )

        val tarefas = TurnoDaCozinha.tarefas(equipamentos, medicoes, listOf(resfriamento), Turno.MANHA, manha.toInstant(utc), utc)

        assertEquals(listOf("Câmara 2", "Resfriamento · frango", "Freezer", "Câmara 1"), tarefas.map { it.titulo })
        assertEquals(
            listOf(UrgenciaDaTarefa.FORA_DA_FAIXA, UrgenciaDaTarefa.EM_CURSO, UrgenciaDaTarefa.PENDENTE, UrgenciaDaTarefa.FEITA),
            tarefas.map { it.urgencia }
        )
        assertEquals("07:02 · medida por Ana", tarefas.last().detalhe)
        assertEquals("04:30", tarefas[1].lateral)

        val resumo = TurnoDaCozinha.resumo(tarefas, Turno.MANHA)
        assertEquals("1 de 4 tarefas feitas", resumo.progresso())
        assertEquals("Próxima: medir câmara 2", resumo.rotuloDaProxima())
        assertEquals("Turno da manhã · até 12:00", resumo.titulo())
        assertEquals(TipoDeTarefa.MEDIR, resumo.proxima?.tipo)
    }

    @Test
    fun `leitura fora da faixa com acao corretiva conta como feita`() {
        val tarefas = TurnoDaCozinha.tarefas(
            listOf(Equipamento(Id("cam-2"), vilaNova, "Câmara 2", FaixaTemperatura(0.0, 5.0))),
            listOf(medicao("cam-2", 7.4, hoje.atTime(7, 5), corrigida = true)),
            emptyList(), Turno.MANHA, hoje.atTime(8, 0).toInstant(utc), utc
        )
        assertEquals(UrgenciaDaTarefa.FEITA, tarefas.single().urgencia)
        assertEquals("Tudo feito neste turno", TurnoDaCozinha.resumo(tarefas, Turno.MANHA).rotuloDaProxima())
    }

    @Test
    fun `lotes que vencem hoje mostram hora, local e horas restantes`() {
        val lotes = TurnoDaCozinha.vencemHoje(
            listOf(lote("1", hoje.atTime(19, 0)), lote("2", hoje.atTime(10, 0)), lote("3", hoje.plusDays(1).atTime(10, 0))),
            agora
        )
        assertEquals(listOf("L-2", "L-1"), lotes.map { it.lote.codigo })
        assertEquals("vencido", lotes[0].lateral)
        assertEquals("vence às 19:00 · câmara 1", lotes[1].detalhe)
        assertEquals("4 h", lotes[1].lateral)
    }

    // ── Equipe ────────────────────────────────────────────────────────────

    @Test
    fun `equipe conta o delegado da semana e o que espera confirmacao`() {
        val equipe = EquipeDaSemana.de(ana, listOf(
            compromisso("c-1", aurora, "Aurora", hoje.atTime(16, 0), carla, "Carla Mendes"),
            compromisso("c-2", aurora, "Aurora", hoje.plusDays(2).atTime(9, 0), carla, "Carla Mendes", situacao = SituacaoCompromisso.CONFIRMADA),
            compromisso("c-3", bomPrato, "Bom Prato", hoje.plusDays(10).atTime(9, 0), carla, "Carla Mendes"),
            compromisso("c-4", vilaNova, "Vila Nova", hoje.atTime(9, 0))
        ), hoje)

        assertEquals("2 visitas delegadas esta semana", equipe?.titulo())
        assertEquals("1 aguardando confirmação", equipe?.rotuloDeConfirmacao())
        assertEquals(listOf("Carla Mendes"), equipe?.pessoas)
        assertNull(EquipeDaSemana.de(ana, emptyList(), hoje))
    }

    // ── Busca e estado dos módulos ────────────────────────────────────────

    @Test
    fun `busca ignora acento e caixa e agrupa por tipo`() {
        val registros = listOf(
            Pesquisavel(TipoDeResultado.FICHA, Id("f"), "Purê de batata rústico", "v3", listOf("Purê de batata rústico")),
            Pesquisavel(TipoDeResultado.LOTE, Id("l"), "Purê de batata rústico", "L-2508-03", listOf("Purê de batata rústico", "L-2508-03")),
            Pesquisavel(TipoDeResultado.UNIDADE, Id("u"), "Vila Nova", "", listOf("Vila Nova"))
        )
        assertEquals(listOf(TipoDeResultado.LOTE, TipoDeResultado.FICHA), BuscaLocal.buscar("PURE rust", registros).map { it.tipo })
        assertEquals(listOf(Id("l")), BuscaLocal.buscar("l-2508", registros).map { it.id })
        assertTrue(BuscaLocal.buscar("p", registros).isEmpty())
    }

    @Test
    fun `estado dos modulos em frase curta`() {
        assertEquals("2 atrasadas", EstadoDosModulos.planoDeAcao(listOf(apontamento(hoje.minusDays(1)), apontamento(hoje.minusDays(3))), hoje))
        assertEquals("Em dia", EstadoDosModulos.planoDeAcao(emptyList(), hoje))
        assertEquals("1 vence em 20 dias", EstadoDosModulos.documentos(listOf(
            Documento(Id("d"), vilaNova, "Alvará", TipoDocumento.ALVARA, 1, hoje.minusYears(1), hoje.plusDays(20), null)
        ), hoje))
        val modelo = Roteiro(nome = "Abertura", segmento = null, itens = emptyList())
        assertEquals("2 publicados · 1 rascunho", EstadoDosModulos.modelos(listOf(
            modelo, modelo.copy(id = Id("b")), modelo.copy(id = Id("c"), situacao = SituacaoDoRoteiro.RASCUNHO)
        )))
    }
}
