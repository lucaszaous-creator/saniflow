package br.com.saniflow.dados

import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.core.ficha.Alergenico
import br.com.saniflow.core.ficha.ComposicaoNutricional
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.IngredienteDaFicha
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.ficha.OrigemDaComposicao
import br.com.saniflow.core.ficha.PassoDePreparo
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Dinheiro
import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.FaixaTemperatura
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Modulo
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.modelo.Preco
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.Profissional
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.TipoDocumento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.core.modelo.UnidadeDeMedida
import br.com.saniflow.core.validade.CalculadoraDeValidade
import br.com.saniflow.core.validade.RegraDeValidade
import br.com.saniflow.core.validade.UnidadeDePrazo
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.CompromissoEntidade
import br.com.saniflow.dados.local.LocalEntidade
import br.com.saniflow.dados.local.MedicaoEntidade
import br.com.saniflow.dados.local.NaoConformidadeEntidade
import br.com.saniflow.dados.local.RespostaEntidade
import br.com.saniflow.dados.local.VisitaEntidade
import br.com.saniflow.dados.local.paraEntidade
import br.com.saniflow.core.lote.GeradorDeLote
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MovimentoDeLote
import br.com.saniflow.core.modelo.TipoDeMovimento
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * Dados de demonstração.
 *
 * Existem para que a implantação assistida possa mostrar o aplicativo funcionando
 * antes de a carteira do cliente ser importada, e para que a revisão das lojas
 * consiga avaliar o produto sem credencial de produção.
 *
 * São plantados uma única vez, marcados na sessão, e nada aqui vai para a fila de
 * sincronização: dado de demonstração que sobe para o servidor vira dado de
 * cliente no relatório do mês seguinte.
 */
object Semente {

    val UNIDADE = Id("unidade-vila-nova")
    val PROFISSIONAL = Id("prof-ana")

    /**
     * Nutricionista da equipe, para o Início mostrar o que foi delegado.
     *
     * O nome vem depois de «Ana» na ordem alfabética de propósito: a entrada em
     * demonstração usa a primeira pessoa da lista, que precisa continuar sendo a
     * responsável técnica.
     */
    val NUTRICIONISTA = Id("prof-carla")

    suspend fun plantar(banco: BancoLocal, agora: Instant = Instant.now()) {
        val cadastro = banco.cadastroDao()
        val hoje = LocalDate.now()

        val unidade = Unidade(
            id = UNIDADE,
            nome = "Vila Nova",
            segmento = Segmento.COZINHA_INDUSTRIAL,
            municipio = "São Paulo",
            uf = "SP",
            responsavelLocal = "C. Nogueira"
        )
        val bomPrato = Unidade(
            id = Id("unidade-bom-prato"),
            nome = "Restaurante Bom Prato",
            segmento = Segmento.RESTAURANTE,
            municipio = "São Paulo",
            uf = "SP"
        )
        val aurora = Unidade(
            id = Id("unidade-aurora"),
            nome = "E.M. Aurora",
            segmento = Segmento.ALIMENTACAO_ESCOLAR,
            municipio = "São Paulo",
            uf = "SP"
        )
        cadastro.salvarUnidades(listOf(unidade, bomPrato, aurora).map { it.paraEntidade(agora) })

        cadastro.salvarProfissionais(
            listOf(
                Profissional(
                    id = PROFISSIONAL,
                    nome = "Ana Paula Ribeiro",
                    email = "ana@bopra.example",
                    perfil = Perfil.RESPONSAVEL_TECNICA,
                    registroProfissional = "CRN-3 12345",
                    unidades = setOf(UNIDADE, bomPrato.id, aurora.id)
                ),
                Profissional(
                    id = NUTRICIONISTA,
                    nome = "Carla Mendes",
                    email = "carla@bopra.example",
                    perfil = Perfil.NUTRICIONISTA,
                    registroProfissional = "CRN-3 23456",
                    unidades = setOf(bomPrato.id, aurora.id)
                ),
                Profissional(
                    id = Id("prof-cozinha"),
                    nome = "Equipe da cozinha",
                    email = "cozinha@vilanova.com.br",
                    perfil = Perfil.EQUIPE_COZINHA,
                    unidades = setOf(UNIDADE),
                    modulos = setOf(Modulo.ETIQUETAGEM, Modulo.VALIDADES, Modulo.TEMPERATURAS)
                )
            ).map { it.paraEntidade(agora) }
        )

        val produtos = produtos()
        cadastro.salvarProdutos(produtos.map { it.paraEntidade(agora) })

        // ── Equipamentos ──────────────────────────────────────────────────
        val equipamentos = listOf(
            Equipamento(Id("eq-freezer-1"), UNIDADE, "Freezer 01", FaixaTemperatura.CONGELADOR),
            Equipamento(Id("eq-freezer-2"), UNIDADE, "Freezer 02", FaixaTemperatura.CONGELADOR),
            Equipamento(Id("eq-camara"), UNIDADE, "Câmara fria", FaixaTemperatura.CAMARA_FRIA),
            Equipamento(Id("eq-geladeira-1"), UNIDADE, "Geladeira 01", FaixaTemperatura.GELADEIRA),
            Equipamento(Id("eq-geladeira-2"), UNIDADE, "Geladeira 02", FaixaTemperatura.GELADEIRA),
            Equipamento(
                Id("eq-balcao"), UNIDADE, "Balcão quente", FaixaTemperatura.BALCAO_QUENTE,
                turnosObrigatorios = setOf(Turno.MANHA, Turno.TARDE, Turno.NOITE)
            )
        )
        cadastro.salvarEquipamentos(equipamentos.map { it.paraEntidade(agora) })

        cadastro.salvarLocais(
            listOf(
                LocalEntidade(Id("local-freezer-1").valor, UNIDADE.valor, "Freezer 1", "eq-freezer-1", "A"),
                LocalEntidade(Id("local-freezer-2").valor, UNIDADE.valor, "Freezer 2", "eq-freezer-2", "B"),
                LocalEntidade(Id("local-camara").valor, UNIDADE.valor, "Câmara fria", "eq-camara", null),
                LocalEntidade(Id("local-geladeira-1").valor, UNIDADE.valor, "Geladeira 1", "eq-geladeira-1", null),
                LocalEntidade(Id("local-geladeira-2").valor, UNIDADE.valor, "Geladeira 2", "eq-geladeira-2", null)
            )
        )

        // ── Roteiro ───────────────────────────────────────────────────────
        // A RDC 216 vem do sistema; o modelo de abertura mostra os itens tipados
        // (número com faixa, sim/não, múltipla escolha, texto e foto).
        cadastro.salvarRoteiros(listOf(
            RoteiroRdc216.roteiro().paraEntidade(agora),
            modeloDeAbertura().paraEntidade(agora)
        ))

        // ── Documentos ────────────────────────────────────────────────────
        cadastro.salvarDocumentos(
            listOf(
                Documento(
                    id = Id("doc-manual"), unidadeId = UNIDADE,
                    titulo = "Manual de boas práticas", tipo = TipoDocumento.MANUAL_BOAS_PRATICAS,
                    versao = 4, emitidoEm = hoje.minusMonths(8), venceEm = hoje.plusMonths(16),
                    arquivo = null
                ),
                Documento(
                    id = Id("doc-agua"), unidadeId = UNIDADE,
                    titulo = "Laudo de potabilidade da água", tipo = TipoDocumento.LAUDO_AGUA,
                    versao = 2, emitidoEm = hoje.minusMonths(5), venceEm = hoje.plusDays(21),
                    arquivo = null
                ),
                Documento(
                    id = Id("doc-pragas"), unidadeId = UNIDADE,
                    titulo = "Controle integrado de pragas", tipo = TipoDocumento.LAUDO_PRAGAS,
                    versao = 6, emitidoEm = hoje.minusMonths(2), venceEm = hoje.plusMonths(4),
                    arquivo = null
                )
            ).map { it.paraEntidade(agora) }
        )

        // ── Agenda ────────────────────────────────────────────────────────
        cadastro.salvarCompromissos(
            listOf(
                compromisso("comp-1", UNIDADE, "Vila Nova", hoje.atTime(8, 30), "VISITA_TECNICA", "CONCLUIDA"),
                // Delegada: aparece no dia da responsável técnica como «com Carla».
                compromisso("comp-2", aurora.id, "E.M. Aurora", hoje.atTime(16, 0), "REINSPECAO", "AGENDADA", NUTRICIONISTA),
                compromisso("comp-3", UNIDADE, "Vila Nova", hoje.plusDays(2).atTime(9, 0), "VISITA_TECNICA", "AGENDADA"),
                compromisso("comp-4", bomPrato.id, "Restaurante Bom Prato", hoje.plusDays(7).atTime(10, 30), "VISITA_TECNICA", "AGENDADA"),
                compromisso("comp-5", bomPrato.id, "Restaurante Bom Prato", hoje.plusDays(1).atTime(10, 0), "VISITA_TECNICA", "CONFIRMADA", NUTRICIONISTA)
            )
        )

        // ── Insumos e ficha técnica ───────────────────────────────────────
        val insumos = insumosDoPure()
        cadastro.salvarInsumos(insumos.map { it.paraEntidade(UNIDADE, agora) })
        cadastro.salvarFichas(listOf(fichaDoPure().paraEntidade(agora)))

        // ── Lotes ─────────────────────────────────────────────────────────
        //
        // Cada lote nasce da regra do próprio produto: a manipulação fica no dia
        // que, com o prazo da conservação, leva ao vencimento pedido. Assim o
        // código (L-DDMM-NN, do dia da manipulação), a validade e a regra
        // mostrada no rastreio contam a mesma história em qualquer dia em que a
        // demonstração for aberta. Um vencido, um que vence hoje e um amanhã
        // existem de propósito: são o que o controle de validade precisa mostrar.
        val lotes = lotes(hoje, produtos)
        val loteDao = banco.loteDao()
        loteDao.salvarTodos(lotes.map { it.paraEntidade(pendente = false) })

        // O histórico do rastreio é o que o próprio app grava ao etiquetar:
        // o registro do lote, a impressão das etiquetas que o lote conta e a
        // guarda no local de armazenamento. Sem isso o rastreio diria «sem
        // movimentos» ao lado de «Etiquetas emitidas: 3».
        lotes.flatMap(::movimentosDoLote).forEach { loteDao.salvarMovimento(it.paraEntidade(pendente = false)) }

        // ── Duas visitas encerradas ───────────────────────────────────────
        //
        // Sem elas, o comparativo entre visitas — que é o que a consultoria
        // mostra ao cliente — só apareceria depois de alguém responder dois
        // roteiros de 48 itens à mão. A demonstração precisa mostrar o produto
        // funcionando, e não a tela vazia esperando trabalho.
        //
        // A de março deixa cinco itens não conformes; a de abril resolve quatro
        // e mantém um. Esse item mantido é a reincidência, que é o pior achado
        // de uma inspeção e o motivo de o comparativo existir.
        plantarVisitas(banco, agora)
        plantarDia(banco, bomPrato)
    }

    /**
     * O que faz o Início da demonstração parecer um dia de trabalho.
     *
     * Uma visita aberta na outra unidade, com dois terços do roteiro respondidos;
     * a câmara fria fora da faixa na leitura da manhã; e o apontamento reincidente
     * de abril com o prazo vencido. Tudo marcado como já sincronizado: nada disso
     * entra na fila.
     */
    private suspend fun plantarDia(banco: BancoLocal, bomPrato: Unidade) {
        val hoje = LocalDate.now()
        val fuso = java.time.ZoneId.systemDefault()
        val roteiro = RoteiroRdc216.roteiro()
        // O que já aconteceu hoje nunca fica no futuro: aberta de madrugada, a
        // demonstração traz a leitura e a visita de pouco antes, no turno certo.
        val agora = LocalDateTime.now()
        fun jaAconteceu(hora: Int, minuto: Int): LocalDateTime = minOf(hoje.atTime(hora, minuto), agora.minusMinutes(15))
        val inicio = jaAconteceu(11, 10).atZone(fuso).toInstant()
        val visitaDao = banco.visitaDao()
        visitaDao.salvar(
            VisitaEntidade(
                id = "visita-bom-prato-hoje",
                unidadeId = bomPrato.id.valor,
                nomeDaUnidade = bomPrato.nome,
                roteiroId = roteiro.id.valor,
                nomeDoRoteiro = roteiro.nome,
                donoId = PROFISSIONAL.valor,
                iniciadaEm = inicio,
                encerradaEm = null,
                situacao = "EM_ANDAMENTO",
                scoreAnterior = null,
                pendente = false
            )
        )
        visitaDao.salvarRespostas(
            roteiro.itens.sortedBy { it.ordem }.take(34).map { item ->
                RespostaEntidade(
                    visitaId = "visita-bom-prato-hoje",
                    itemId = item.id.valor,
                    resposta = "CONFORME",
                    comentario = null,
                    anexos = emptyList(),
                    respondidoEm = inicio,
                    pendente = false
                )
            }
        )

        val reincidente = roteiro.itens[9]
        visitaDao.salvarNaoConformidade(
            NaoConformidadeEntidade(
                id = "nc-demo-reincidente",
                visitaId = "visita-abril",
                unidadeId = UNIDADE.valor,
                itemId = reincidente.id.valor,
                descricao = reincidente.titulo,
                gravidade = "MEDIA",
                prazo = hoje.minusDays(3),
                responsavel = "C. Nogueira",
                anexos = emptyList(),
                abertaEm = hoje.minusMonths(1).atTime(12, 0).atZone(fuso).toInstant(),
                fechadaEm = null,
                pendente = false,
                situacaoAcao = "PENDENTE"
            )
        )

        val camara = FaixaTemperatura.CAMARA_FRIA
        val leituraDaCamara = jaAconteceu(7, 5)
        val leituraDaGeladeira = jaAconteceu(7, 2)
        banco.temperaturaDao().salvarTodas(
            listOf(
                MedicaoEntidade(
                    id = "medicao-demo-camara", unidadeId = UNIDADE.valor, equipamentoId = "eq-camara",
                    nomeDoEquipamento = "Câmara fria", minimo = camara.minimo, maximo = camara.maximo, leitura = 7.4,
                    turno = Turno.de(leituraDaCamara.hour).name, autorId = "prof-cozinha", autorNome = "Equipe da cozinha", autorRegistro = null,
                    em = leituraDaCamara.atZone(fuso).toInstant(), pendente = false
                ),
                MedicaoEntidade(
                    id = "medicao-demo-geladeira", unidadeId = UNIDADE.valor, equipamentoId = "eq-geladeira-1",
                    nomeDoEquipamento = "Geladeira 01", minimo = 2.0, maximo = 6.0, leitura = 3.2,
                    turno = Turno.de(leituraDaGeladeira.hour).name, autorId = "prof-cozinha", autorNome = "Equipe da cozinha", autorRegistro = null,
                    em = leituraDaGeladeira.atZone(fuso).toInstant(), pendente = false
                )
            )
        )
    }

    /** Modelo da organização na demonstração, publicado e pronto para abrir visita. */
    fun modeloDeAbertura(): br.com.saniflow.core.modelo.Roteiro {
        fun item(
            ordem: Int, bloco: String, titulo: String, texto: String,
            tipo: br.com.saniflow.core.modelo.TipoDeItem,
            faixa: br.com.saniflow.core.modelo.FaixaNumerica? = null,
            opcoes: List<br.com.saniflow.core.modelo.OpcaoDeEscolha> = emptyList(),
            naoConformeQuandoSim: Boolean = false,
            exigeFoto: Boolean = true
        ) = br.com.saniflow.core.modelo.ItemDeRoteiro(
            id = Id("demo-abertura-%02d".format(ordem)), ordem = ordem, bloco = bloco, titulo = titulo, texto = texto,
            exigeFotoQuandoNaoConforme = exigeFoto, tipo = tipo, faixa = faixa, opcoes = opcoes,
            naoConformeQuandoSim = naoConformeQuandoSim, normaReferencia = "Procedimento interno"
        )
        return br.com.saniflow.core.modelo.Roteiro(
            id = Id("demo-modelo-abertura"),
            nome = "Abertura da cozinha",
            segmento = Segmento.RESTAURANTE,
            itens = listOf(
                item(1, "Equipamentos", "Temperatura da câmara fria", "Leia o termômetro da câmara fria na abertura.",
                    TipoDeItem.NUMERO, faixa = br.com.saniflow.core.modelo.FaixaNumerica(0.0, 5.0, "°C")),
                item(2, "Equipamentos", "Situação do freezer 1", "Como está o freezer 1 na abertura?",
                    TipoDeItem.MULTIPLA_ESCOLHA, opcoes = listOf(
                        br.com.saniflow.core.modelo.OpcaoDeEscolha("Funcionando", true),
                        br.com.saniflow.core.modelo.OpcaoDeEscolha("Com gelo acumulado", false),
                        br.com.saniflow.core.modelo.OpcaoDeEscolha("Desligado", false)
                    )),
                item(3, "Higiene", "Pia de mãos abastecida", "A pia de higienização das mãos tem sabonete e papel toalha?",
                    TipoDeItem.SIM_NAO),
                item(4, "Higiene", "Há lixo acumulado da véspera", "Há lixo acumulado da véspera na área de preparo?",
                    TipoDeItem.SIM_NAO, naoConformeQuandoSim = true),
                item(5, "Registro", "Observação da abertura", "Descreva o que chamou atenção na abertura.",
                    TipoDeItem.TEXTO, exigeFoto = false),
                item(6, "Registro", "Foto da bancada", "Fotografe a bancada principal pronta para o preparo.",
                    TipoDeItem.FOTO, exigeFoto = false)
            )
        )
    }

    private suspend fun plantarVisitas(banco: BancoLocal, agora: Instant) {
        val visitaDao = banco.visitaDao()
        val roteiro = RoteiroRdc216.roteiro()
        val hoje = LocalDate.now()

        val reincidente = roteiro.itens[9].id
        val resolvidos = listOf(roteiro.itens[3], roteiro.itens[16], roteiro.itens[27], roteiro.itens[40])
            .map { it.id }
            .toSet()

        suspend fun encerrada(
            id: String,
            quando: LocalDate,
            naoConformes: Set<Id>,
            scoreAnterior: Int?
        ) {
            val momento = quando.atTime(10, 30).atZone(java.time.ZoneId.systemDefault()).toInstant()
            visitaDao.salvar(
                VisitaEntidade(
                    id = id,
                    unidadeId = UNIDADE.valor,
                    nomeDaUnidade = "Vila Nova",
                    roteiroId = roteiro.id.valor,
                    nomeDoRoteiro = roteiro.nome,
                    donoId = PROFISSIONAL.valor,
                    iniciadaEm = momento,
                    encerradaEm = momento.plusSeconds(90 * 60),
                    situacao = "ENCERRADA",
                    scoreAnterior = scoreAnterior,
                    assinaturaNome = "C. Nogueira",
                    assinaturaCargo = "Gerente da unidade",
                    assinaturaEm = momento.plusSeconds(90 * 60),
                    pendente = false
                )
            )
            visitaDao.salvarRespostas(
                roteiro.itens.map { item ->
                    RespostaEntidade(
                        visitaId = id,
                        itemId = item.id.valor,
                        resposta = if (item.id in naoConformes) "NAO_CONFORME" else "CONFORME",
                        comentario = null,
                        anexos = emptyList(),
                        respondidoEm = momento,
                        pendente = false
                    )
                }
            )
        }

        encerrada("visita-marco", hoje.minusMonths(2), resolvidos + reincidente, scoreAnterior = null)
        encerrada("visita-abril", hoje.minusMonths(1), setOf(reincidente), scoreAnterior = 90)
    }

    private fun produto(
        id: String,
        nome: String,
        categoria: String,
        congelado: RegraDeValidade,
        resfriado: RegraDeValidade,
        ambiente: RegraDeValidade
    ) = Produto(
        id = Id(id),
        unidadeId = UNIDADE,
        nome = nome,
        categoria = categoria,
        regras = mapOf(
            Conservacao.CONGELADO to congelado,
            Conservacao.RESFRIADO to resfriado,
            Conservacao.AMBIENTE to ambiente
        )
    )

    private fun compromisso(
        id: String,
        unidadeId: Id,
        nomeDaUnidade: String,
        quando: LocalDateTime,
        tipo: String,
        situacao: String,
        profissional: Id = PROFISSIONAL
    ) = CompromissoEntidade(
        id = id,
        unidadeId = unidadeId.valor,
        nomeDaUnidade = nomeDaUnidade,
        profissionalId = profissional.valor,
        quando = quando,
        duracaoEmMinutos = 90,
        tipo = tipo,
        situacao = situacao,
        observacao = null,
        atualizadoEm = Instant.now()
    )

    /** Os produtos da demonstração, cada um numa categoria de [br.com.saniflow.core.cadastro.CategoriasDeProduto.PADRAO]. */
    internal fun produtos(): List<Produto> {
        // Regras de validade do manual da unidade.
        val congeladoNoventa = RegraDeValidade(
            90, UnidadeDePrazo.DIAS,
            normaReferencia = "Manual de boas práticas da unidade · rev. 4"
        )
        val resfriadoTres = RegraDeValidade(
            3, UnidadeDePrazo.DIAS,
            normaReferencia = "Manual de boas práticas da unidade · rev. 4"
        )
        val ambienteQuatroHoras = RegraDeValidade(
            4, UnidadeDePrazo.HORAS,
            normaReferencia = "Manual de boas práticas da unidade · rev. 4"
        )

        return listOf(
            produto("prod-frango", "Frango grelhado desfiado", "Aves", congeladoNoventa, resfriadoTres, ambienteQuatroHoras),
            produto("prod-arroz", "Arroz cozido", "Guarnições", congeladoNoventa, resfriadoTres, ambienteQuatroHoras),
            produto("prod-feijao", "Feijão carioca", "Guarnições", congeladoNoventa, resfriadoTres, ambienteQuatroHoras),
            produto("prod-pure", "Purê de batata rústico", "Guarnições", congeladoNoventa, resfriadoTres, ambienteQuatroHoras)
                .copy(fichaTecnicaId = Id("ficha-pure")),
            produto("prod-bechamel", "Molho bechamel", "Molhos", congeladoNoventa, resfriadoTres, ambienteQuatroHoras),
            produto("prod-carne", "Carne moída refogada", "Carnes", congeladoNoventa, resfriadoTres, ambienteQuatroHoras)
        )
    }

    /** Os lotes da demonstração, sempre relativos a [hoje]. */
    internal fun lotes(hoje: LocalDate, produtos: List<Produto> = produtos()): List<Lote> {
        val regraDe = produtos.associate { it.id.valor to it.regras }
        val planos = listOf(
            PlanoDeLote("lote-bechamel", "prod-bechamel", "Molho bechamel", -1, Conservacao.RESFRIADO, "Geladeira 2", 3),
            PlanoDeLote("lote-carne", "prod-carne", "Carne moída refogada", 0, Conservacao.CONGELADO, "Freezer 1", 8),
            PlanoDeLote("lote-pure", "prod-pure", "Purê de batata rústico", 1, Conservacao.RESFRIADO, "Geladeira 1", 12),
            PlanoDeLote("lote-arroz", "prod-arroz", "Arroz cozido", 26, Conservacao.CONGELADO, "Freezer 2", 6),
            PlanoDeLote("lote-feijao", "prod-feijao", "Feijão carioca", 31, Conservacao.CONGELADO, "Freezer 2", 7),
            PlanoDeLote("lote-frango", "prod-frango", "Frango grelhado desfiado", 88, Conservacao.CONGELADO, "Freezer 1", 12)
        )
        val sequencialDoDia = mutableMapOf<LocalDate, Int>()
        return planos.map { plano ->
            val regra = regraDe.getValue(plano.produtoId).getValue(plano.conservacao)
            val manipulado = hoje.plusDays(plano.venceEmDias - regra.quantidade).atTime(14, 20)
            val sequencial = sequencialDoDia.merge(manipulado.toLocalDate(), 1, Int::plus)!!
            lote(plano, GeradorDeLote.gerar(manipulado.toLocalDate(), sequencial), manipulado, regra)
        }
    }

    private data class PlanoDeLote(
        val id: String,
        val produtoId: String,
        val nome: String,
        val venceEmDias: Long,
        val conservacao: Conservacao,
        val local: String,
        val quantidade: Int
    )

    private fun lote(plano: PlanoDeLote, codigo: String, manipulado: LocalDateTime, regra: RegraDeValidade): Lote {
        val em = manipulado.atZone(java.time.ZoneId.systemDefault()).toInstant()
        return Lote(
            id = Id(plano.id),
            unidadeId = UNIDADE,
            produtoId = Id(plano.produtoId),
            nomeDoProduto = plano.nome,
            codigo = codigo,
            validade = CalculadoraDeValidade.calcular(manipulado, plano.conservacao, regra),
            quantidade = plano.quantidade.toDouble(),
            unidadeDeMedida = "un.",
            nomeDoLocal = plano.local,
            autoria = Autoria(PROFISSIONAL, "Ana Paula Ribeiro", "CRN-3 12345", em),
            etiquetasImpressas = plano.quantidade
        )
    }

    /**
     * Os movimentos que o app grava quando o lote é etiquetado: o registro, a
     * impressão (com as cópias que somam em «Etiquetas emitidas») e a guarda.
     * Os ids são fixos para que plantar de novo não duplique o histórico.
     */
    internal fun movimentosDoLote(lote: Lote): List<MovimentoDeLote> {
        val registro = lote.autoria
        fun depois(minutos: Long) = registro.copy(em = registro.em.plusSeconds(minutos * 60))
        val copias = lote.etiquetasImpressas
        return listOf(
            MovimentoDeLote(
                Id("${lote.id.valor}-registro"), lote.id, TipoDeMovimento.ETIQUETA_EMITIDA,
                detalhe = "${lote.codigo} · ${lote.nomeDoProduto}", autoria = registro
            ),
            MovimentoDeLote(
                Id("${lote.id.valor}-impressao"), lote.id, TipoDeMovimento.ETIQUETA_EMITIDA,
                detalhe = "Impressora da cozinha · ${if (copias == 1) "1 cópia" else "$copias cópias"} · Etiqueta 60 × 40 mm",
                autoria = depois(2)
            ),
            MovimentoDeLote(
                Id("${lote.id.valor}-armazenado"), lote.id, TipoDeMovimento.ARMAZENADO,
                detalhe = lote.nomeDoLocal, autoria = depois(10)
            )
        )
    }

    /**
     * Os insumos do purê que o site mostra.
     *
     * Preços e composição são de demonstração. A origem de cada composição fica
     * marcada como estimada de propósito: rótulo emitido a partir de dado
     * estimado precisa ser visivelmente estimado.
     */
    private fun insumosDoPure() = listOf(
        Insumo(
            id = Id("insumo-batata"),
            nome = "Batata asterix",
            preco = Preco(Dinheiro.deReais(4.50), Quantidade(1.0, UnidadeDeMedida.QUILO)),
            composicaoPor100 = ComposicaoNutricional(
                valorEnergeticoKcal = 77.0, carboidratosTotaisG = 17.5, acucaresTotaisG = 0.8,
                proteinasG = 2.0, gordurasTotaisG = 0.1, fibraAlimentarG = 2.2, sodioMg = 6.0
            ),
            origemDaComposicao = OrigemDaComposicao.TABELA_PUBLICA,
            referenciaDaComposicao = "Tabela de composição · a confirmar na implantação"
        ),
        Insumo(
            id = Id("insumo-leite"),
            nome = "Leite integral",
            preco = Preco(Dinheiro.deReais(7.00), Quantidade(1.0, UnidadeDeMedida.LITRO)),
            composicaoPor100 = ComposicaoNutricional(
                valorEnergeticoKcal = 61.0, carboidratosTotaisG = 4.7, acucaresTotaisG = 4.7,
                proteinasG = 3.2, gordurasTotaisG = 3.3, gordurasSaturadasG = 1.9, sodioMg = 43.0
            ),
            densidade = 1.03,
            alergenicos = setOf(Alergenico.LEITE),
            origemDaComposicao = OrigemDaComposicao.ROTULO_DO_FORNECEDOR
        ),
        Insumo(
            id = Id("insumo-manteiga"),
            nome = "Manteiga sem sal",
            preco = Preco(Dinheiro.deReais(35.00), Quantidade(1.0, UnidadeDeMedida.QUILO)),
            composicaoPor100 = ComposicaoNutricional(
                valorEnergeticoKcal = 717.0, carboidratosTotaisG = 0.1, proteinasG = 0.9,
                gordurasTotaisG = 81.0, gordurasSaturadasG = 51.0, gordurasTransG = 3.3, sodioMg = 11.0
            ),
            alergenicos = setOf(Alergenico.LEITE),
            origemDaComposicao = OrigemDaComposicao.ROTULO_DO_FORNECEDOR
        ),
        Insumo(
            id = Id("insumo-sal"),
            nome = "Sal refinado",
            preco = Preco(Dinheiro.deReais(2.00), Quantidade(1.0, UnidadeDeMedida.QUILO)),
            composicaoPor100 = ComposicaoNutricional(sodioMg = 38_758.0),
            origemDaComposicao = OrigemDaComposicao.TABELA_PUBLICA
        )
    )

    private fun fichaDoPure() = FichaTecnica(
        id = Id("ficha-pure"),
        unidadeId = UNIDADE,
        nome = "Purê de batata rústico",
        tipo = "Guarnições",
        versao = 3,
        porcoes = 40,
        rendimento = Quantidade(8000.0, UnidadeDeMedida.GRAMA),
        tempoDePreparoEmMinutos = 45,
        conservacao = Conservacao.RESFRIADO,
        validadeEmDias = 3,
        ingredientes = listOf(
            IngredienteDaFicha(
                Id("insumo-batata"), "Batata asterix",
                Quantidade(6000.0, UnidadeDeMedida.GRAMA), fatorDeCorrecao = 1.18,
                observacao = "Perda de casca e olhos"
            ),
            IngredienteDaFicha(
                Id("insumo-leite"), "Leite integral",
                Quantidade(1200.0, UnidadeDeMedida.MILILITRO)
            ),
            IngredienteDaFicha(
                Id("insumo-manteiga"), "Manteiga sem sal",
                Quantidade(400.0, UnidadeDeMedida.GRAMA)
            ),
            IngredienteDaFicha(
                Id("insumo-sal"), "Sal refinado",
                Quantidade(60.0, UnidadeDeMedida.GRAMA)
            )
        ),
        modoDePreparo = listOf(
            PassoDePreparo(1, "Higienizar as batatas conforme o POP de hortifrúti."),
            PassoDePreparo(2, "Descascar e cortar em cubos regulares."),
            PassoDePreparo(3, "Cozinhar em água até que cedam à ponta da faca."),
            PassoDePreparo(
                4,
                "Escorrer e amassar ainda quente, incorporando o leite morno e a manteiga.",
                pontoCritico = true
            ),
            PassoDePreparo(5, "Corrigir o sal e porcionar em cubas de 2 kg."),
            PassoDePreparo(
                6,
                "Resfriar até 4°C em até 6 horas e registrar a curva no aplicativo.",
                pontoCritico = true
            )
        ),
        utensilios = listOf("Caldeirão 40 L", "Espremedor industrial", "Cubas 1/1 de 100 mm"),
        atualizadaEm = Instant.now()
    )
}
