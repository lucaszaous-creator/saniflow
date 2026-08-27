import XCTest
@testable import SaniflowKit

/// Os mesmos casos verificados em `PromessasDoSiteTest.kt`.
///
/// Cada regra aqui existe porque o site comercial promete alguma coisa. Não é
/// duplicação por descuido: é o mecanismo que impede as duas implementações de
/// divergirem no que o produto vende.

// MARK: - R02 · bloqueio de lote vencido

/// Vencido não circula, mas vencido se resolve.
///
/// Bloquear tudo transformaria um alimento vencido em um registro invisível, e o
/// que a fiscalização cobra é justamente o registro da baixa.
final class BloqueioDeLoteTests: XCTestCase {

    private let agora = data(2026, 8, 26, 10, 0)

    func testLoteNoPrazoLiberaTudo() throws {
        let lote = try loteQueVence(em: data(2026, 8, 30, 10, 0))
        for acao in AcaoSobreLote.allCases {
            XCTAssertTrue(
                BloqueioDeLote.pode(lote: lote, acao: acao, agora: agora),
                "\(acao.rotulo) deveria estar liberada em lote no prazo"
            )
        }
    }

    func testLoteVencidoNaoReimprimeEtiqueta() throws {
        let lote = try loteQueVence(em: data(2026, 8, 24, 10, 0))
        let permissao = BloqueioDeLote.verificar(lote: lote, acao: .reimprimirEtiqueta, agora: agora)

        guard case let .recusada(motivo) = permissao else {
            return XCTFail("reimpressão de lote vencido deveria ser recusada")
        }
        XCTAssertTrue(motivo.contains("24/08/2026"), motivo)
        XCTAssertTrue(motivo.contains("Registre a baixa"), motivo)
    }

    func testLoteVencidoAindaDaBaixaERegistraTemperatura() throws {
        let lote = try loteQueVence(em: data(2026, 8, 24, 10, 0))
        XCTAssertTrue(BloqueioDeLote.pode(lote: lote, acao: .darBaixa, agora: agora))
        XCTAssertTrue(BloqueioDeLote.pode(lote: lote, acao: .registrarTemperatura, agora: agora))
        XCTAssertTrue(BloqueioDeLote.pode(lote: lote, acao: .consultar, agora: agora))
    }

    func testLoteVencidoNaoMovimentaNemConsome() throws {
        let lote = try loteQueVence(em: data(2026, 8, 24, 10, 0))
        XCTAssertFalse(BloqueioDeLote.pode(lote: lote, acao: .movimentar, agora: agora))
        XCTAssertFalse(BloqueioDeLote.pode(lote: lote, acao: .consumir, agora: agora))
    }

    func testLoteJaBaixadoSoAceitaConsulta() throws {
        var lote = try loteQueVence(em: data(2026, 8, 30, 10, 0))
        lote.baixa = BaixaDeLote(
            motivo: .descartePorVencimento,
            quantidade: 4,
            autoria: autoria
        )

        XCTAssertTrue(BloqueioDeLote.pode(lote: lote, acao: .consultar, agora: agora))
        XCTAssertFalse(BloqueioDeLote.pode(lote: lote, acao: .darBaixa, agora: agora))

        guard case let .recusada(motivo) = BloqueioDeLote.verificar(
            lote: lote, acao: .darBaixa, agora: agora
        ) else {
            return XCTFail("baixa em lote já baixado deveria ser recusada")
        }
        XCTAssertTrue(motivo.contains("descarte por vencimento"), motivo)
    }

    private var autoria: Autoria {
        Autoria(profissionalId: Id("ana"), nome: "Ana Paula Ribeiro", em: agora)
    }

    private func loteQueVence(em vencimento: Date) throws -> Lote {
        let regra = try XCTUnwrap(RegraDeValidade(quantidade: 3, unidade: .dias))
        return Lote(
            unidadeId: Id("unidade-1"),
            produtoId: Id("produto-1"),
            nomeDoProduto: "Purê de batata",
            codigo: "L-2608-01",
            validade: ValidadeCalculada(
                manipuladoEm: data(2026, 8, 23, 10, 0),
                venceEm: vencimento,
                regraAplicada: regra,
                conservacao: .resfriado
            ),
            quantidade: 4,
            unidadeDeMedida: "kg",
            autoria: autoria
        )
    }
}

// MARK: - R05 · alerta de renovação

/// Documento vencido é o achado mais barato que um fiscal encontra.
final class DocumentoTests: XCTestCase {

    private let hoje = data(2026, 8, 26, 9, 0)

    func testFaixasDeRenovacao() {
        XCTAssertEqual(situacao(vencendoEm: -1), .vencido)
        XCTAssertEqual(situacao(vencendoEm: 0), .venceEm30Dias)
        XCTAssertEqual(situacao(vencendoEm: 30), .venceEm30Dias)
        XCTAssertEqual(situacao(vencendoEm: 31), .venceEm90Dias)
        XCTAssertEqual(situacao(vencendoEm: 90), .venceEm90Dias)
        XCTAssertEqual(situacao(vencendoEm: 91), .vigente)
    }

    func testDocumentoSemPrazoNaoExigeAcao() {
        let sem = documento(titulo: "Manual de boas práticas", vence: nil)
        XCTAssertEqual(SituacaoDoDocumento.de(sem, hoje: hoje), .semValidade)
        XCTAssertFalse(SituacaoDoDocumento.semValidade.exigeAcao)
    }

    func testRotuloDePrazoEmPortugues() {
        let pasta = PastaDaUnidade.montar(
            [
                documento(titulo: "Laudo de água", vence: dias(-1)),
                documento(titulo: "Alvará", vence: dias(0)),
                documento(titulo: "Controle de pragas", vence: dias(8))
            ],
            hoje: hoje
        )
        XCTAssertEqual(pasta.map { $0.rotuloDePrazo() }, ["vencido há 1 dia", "vence hoje", "renovar em 8 dias"])
    }

    func testVersaoSubstituidaSaiDaLista() {
        let antiga = documento(titulo: "POP 01", vence: dias(200))
        let nova = Documento(
            unidadeId: Id("unidade-1"),
            titulo: "POP 01",
            tipo: .pop,
            versao: 2,
            emitidoEm: hoje,
            venceEm: dias(400),
            substituiVersao: antiga.id
        )

        let pasta = PastaDaUnidade.montar([antiga, nova], hoje: hoje)

        XCTAssertEqual(pasta.count, 1)
        XCTAssertEqual(pasta.first?.documento.versao, 2)
        XCTAssertEqual(pasta.first?.versoesAnteriores, 1)
    }

    func testPendenciasContamSoOQueExigeAcao() {
        let documentos = [
            documento(titulo: "Laudo de água", vence: dias(-1)),
            documento(titulo: "Alvará", vence: dias(10)),
            documento(titulo: "Pragas", vence: dias(200)),
            documento(titulo: "Manual", vence: nil)
        ]
        XCTAssertEqual(PastaDaUnidade.pendencias(documentos, hoje: hoje), 2)
    }

    func testOrdemEPorUrgenciaENaoAlfabetica() {
        let pasta = PastaDaUnidade.montar(
            [
                documento(titulo: "Alvará", vence: dias(200)),
                documento(titulo: "Zelador", vence: dias(-3)),
                documento(titulo: "Bombeiro", vence: dias(15))
            ],
            hoje: hoje
        )
        XCTAssertEqual(pasta.map(\.documento.titulo), ["Zelador", "Bombeiro", "Alvará"])
    }

    private func situacao(vencendoEm dias0: Int) -> SituacaoDoDocumento {
        SituacaoDoDocumento.de(documento(titulo: "Laudo", vence: dias(dias0)), hoje: hoje)
    }

    private func dias(_ quantidade: Int) -> Date {
        Calendar.brasileiro.date(byAdding: .day, value: quantidade, to: hoje) ?? hoje
    }

    private func documento(titulo: String, vence: Date?) -> Documento {
        Documento(
            unidadeId: Id("unidade-1"),
            titulo: titulo,
            tipo: .laudoAgua,
            emitidoEm: data(2026, 1, 10, 9, 0),
            venceEm: vence
        )
    }
}

// MARK: - R09 · recorrência contratual

/// Uma visita esquecida é uma cláusula descumprida.
final class RecorrenciaTests: XCTestCase {

    private let inicio = data(2026, 3, 2, 0, 0)

    /// Mesma janela e mesmas datas do `RecorrenciaTest.kt`.
    ///
    /// Espelho com fixture diferente não é espelho: a primeira versão deste
    /// teste usava março de 2026 e só contava as ocorrências, e passou a contar
    /// errado sem que nada no Kotlin dissesse o contrário. Fixar os dias do mês
    /// prova a mesma coisa nos dois lados.
    func testSemanalCaiSempreNoMesmoDia() throws {
        let agosto = data(2026, 8, 1, 0, 0)
        let recorrencia = try XCTUnwrap(
            Recorrencia(
                unidadeId: Id("u"), profissionalId: Id("p"),
                periodicidade: .semanal, diaDaSemana: .quarta, inicio: agosto
            )
        )
        let datas = GeradorDeAgenda.ocorrencias(
            recorrencia, de: agosto, ate: data(2026, 8, 31, 0, 0)
        )

        XCTAssertEqual(datas.map { Calendar.brasileiro.component(.day, from: $0) }, [5, 12, 19, 26])
        for quando in datas {
            XCTAssertEqual(Calendar.brasileiro.component(.weekday, from: quando), DiaDaSemana.quarta.rawValue)
        }
    }

    func testQuinzenalPulaUmaSemana() throws {
        let recorrencia = try XCTUnwrap(
            Recorrencia(
                unidadeId: Id("u"), profissionalId: Id("p"),
                periodicidade: .quinzenal, diaDaSemana: .quarta, inicio: inicio
            )
        )
        let datas = GeradorDeAgenda.ocorrencias(
            recorrencia, de: inicio, ate: data(2026, 4, 30, 0, 0)
        )

        for (anterior, seguinte) in zip(datas, datas.dropFirst()) {
            let dias = Calendar.brasileiro.dateComponents([.day], from: anterior, to: seguinte).day
            XCTAssertEqual(dias, 14)
        }
    }

    func testDiaTrintaEUmCaiNoUltimoDiaDeFevereiro() throws {
        let recorrencia = try XCTUnwrap(
            Recorrencia(
                unidadeId: Id("u"), profissionalId: Id("p"),
                periodicidade: .mensal, diaDoMes: 31, inicio: data(2026, 1, 1, 0, 0)
            )
        )
        let datas = GeradorDeAgenda.ocorrencias(
            recorrencia, de: data(2026, 2, 1, 0, 0), ate: data(2026, 2, 28, 23, 0)
        )

        XCTAssertEqual(datas.count, 1)
        XCTAssertEqual(Calendar.brasileiro.component(.day, from: try XCTUnwrap(datas.first)), 28)
    }

    func testSobDemandaNaoGeraNada() throws {
        let recorrencia = try XCTUnwrap(
            Recorrencia(
                unidadeId: Id("u"), profissionalId: Id("p"),
                periodicidade: .sobDemanda, inicio: inicio
            )
        )
        XCTAssertTrue(
            GeradorDeAgenda.ocorrencias(recorrencia, de: inicio, ate: data(2026, 12, 31, 0, 0)).isEmpty
        )
    }

    func testSemanalSemDiaDaSemanaNaoEValida() {
        XCTAssertNil(
            Recorrencia(
                unidadeId: Id("u"), profissionalId: Id("p"),
                periodicidade: .semanal, inicio: inicio
            )
        )
    }

    func testCompromissoJaAgendadoNaoEDuplicado() throws {
        let recorrencia = try XCTUnwrap(
            Recorrencia(
                unidadeId: Id("u"), profissionalId: Id("p"),
                periodicidade: .semanal, diaDaSemana: .quarta, inicio: inicio
            )
        )
        let previstas = GeradorDeAgenda.ocorrencias(
            recorrencia, de: inicio, ate: data(2026, 3, 31, 0, 0)
        )
        let jaAgendado = Compromisso(
            unidadeId: Id("u"),
            nomeDaUnidade: "Vila Nova",
            profissionalId: Id("p"),
            quando: try XCTUnwrap(previstas.first),
            duracaoEmMinutos: 90,
            tipo: .visitaTecnica
        )

        let faltando = GeradorDeAgenda.faltando(
            recorrencia, jaAgendados: [jaAgendado], de: inicio, ate: data(2026, 3, 31, 0, 0)
        )

        XCTAssertEqual(faltando.count, previstas.count - 1)
    }

    func testRotuloDaRecorrencia() throws {
        let mensal = try XCTUnwrap(
            Recorrencia(
                unidadeId: Id("u"), profissionalId: Id("p"),
                periodicidade: .mensal, diaDoMes: 15, inicio: inicio
            )
        )
        XCTAssertEqual(mensal.rotulo(), "Dia 15, 09:00")
    }
}

// MARK: - R03 · comparativo entre visitas

/// O achado que a comparação existe para produzir é a reincidência.
final class ComparativoTests: XCTestCase {

    private let roteiro = RoteiroRdc216.roteiro()
    private let marco = data(2026, 3, 12, 9, 0)
    private let abril = data(2026, 4, 16, 9, 0)

    func testItemNaoConformeNasDuasVisitasEReincidente() throws {
        let problema = roteiro.itens[3]
        let antes = visita("v1", marco, naoConformes: [problema.id, roteiro.itens[7].id])
        let agora = visita("v2", abril, naoConformes: [problema.id])

        let comparativo = Comparativo.entre(anterior: antes, atual: agora, roteiro: roteiro)

        XCTAssertEqual(comparativo.reincidentes.map(\.itemId), [problema.id])
        XCTAssertEqual(comparativo.resolvidos.map(\.itemId), [roteiro.itens[7].id])
        XCTAssertTrue(comparativo.novos.isEmpty)
    }

    func testNaoConformidadeQueApareceAgoraENova() {
        let antes = visita("v1", marco, naoConformes: [])
        let agora = visita("v2", abril, naoConformes: [roteiro.itens[2].id])

        let comparativo = Comparativo.entre(anterior: antes, atual: agora, roteiro: roteiro)

        XCTAssertTrue(comparativo.reincidentes.isEmpty)
        XCTAssertEqual(comparativo.novos.count, 1)
    }

    func testPrimeiraVisitaELinhaDeBase() {
        let comparativo = Comparativo.entre(
            anterior: nil, atual: visita("v1", marco, naoConformes: []), roteiro: roteiro
        )

        XCTAssertNil(comparativo.variacao)
        XCTAssertEqual(comparativo.tendencia, .semBase)
        XCTAssertTrue(comparativo.resumo().hasSuffix("primeira visita"))
    }

    func testVariacaoPositivaViraMelhoraComADataAnterior() {
        let antes = visita("v1", marco, naoConformes: Set(roteiro.itens.prefix(5).map(\.id)))
        let agora = visita("v2", abril, naoConformes: [])

        let comparativo = Comparativo.entre(anterior: antes, atual: agora, roteiro: roteiro)

        XCTAssertEqual(comparativo.tendencia, .melhorou)
        XCTAssertGreaterThan(comparativo.variacao ?? 0, 0)
        XCTAssertTrue(comparativo.resumo().contains("desde 12/03"), comparativo.resumo())
    }

    func testBlocoQuePiorouApareceNaFrente() throws {
        let primeiro = try XCTUnwrap(roteiro.blocos.first)
        let itens = roteiro.itens(doBloco: primeiro)
        let antes = visita("v1", marco, naoConformes: [])
        let agora = visita("v2", abril, naoConformes: Set(itens.map(\.id)))

        let comparativo = Comparativo.entre(anterior: antes, atual: agora, roteiro: roteiro)
        let pior = try XCTUnwrap(comparativo.blocosQuePioraram.first)

        XCTAssertEqual(pior.bloco, primeiro)
        XCTAssertEqual(pior.agora, 0)
        XCTAssertEqual(pior.antes, 100)
    }

    func testSerieSoContaVisitaEncerrada() {
        var encerrada = visita("v2", abril, naoConformes: [])
        encerrada.encerradaEm = abril

        let serie = Comparativo.serie(
            [visita("v1", marco, naoConformes: []), encerrada], roteiro: roteiro
        )

        XCTAssertEqual(serie.count, 1)
        XCTAssertEqual(serie.first?.visitaId, Id("v2"))
    }

    func testSerieRespeitaOsPontosDoGrafico() {
        let visitas: [Visita] = (1...10).map { mes in
            let quando = data(2026, mes, 5, 9, 0)
            var v = visita("v\(mes)", quando, naoConformes: [])
            v.encerradaEm = quando
            return v
        }

        let serie = Comparativo.serie(visitas, roteiro: roteiro)

        XCTAssertEqual(serie.count, Comparativo.pontosNoGrafico)
        XCTAssertEqual(serie.first?.visitaId, Id("v5"))
        XCTAssertEqual(serie.last?.visitaId, Id("v10"))
    }

    private func visita(_ id: String, _ quando: Date, naoConformes: Set<Id>) -> Visita {
        Visita(
            id: Id(id),
            unidadeId: Id("unidade-1"),
            nomeDaUnidade: "Restaurante Bom Prato",
            roteiroId: roteiro.id,
            nomeDoRoteiro: roteiro.nome,
            donoId: Id("ana"),
            iniciadaEm: quando,
            respostas: Dictionary(
                uniqueKeysWithValues: roteiro.itens.map { item in
                    (
                        item.id,
                        RespostaDeVisita(
                            itemId: item.id,
                            resposta: naoConformes.contains(item.id) ? .naoConforme : .conforme,
                            respondidoEm: quando
                        )
                    )
                }
            )
        )
    }
}

// MARK: - R07 · folha de produção

/// A folha existe para não levar custo à bancada e para levar o peso bruto.
final class FolhaDeProducaoTests: XCTestCase {

    func testFolhaUsaPesoBrutoEMostraOLiquidoSoQuandoDifere() throws {
        let folha = FolhaDeProducao.de(try fichaCalculada())

        let batata = try XCTUnwrap(folha.itens.first { $0.nome == "Batata" })
        XCTAssertTrue(batata.temPerdaNaLimpeza)
        XCTAssertTrue(batata.rotuloDeQuantidade().hasPrefix("10 kg"), batata.rotuloDeQuantidade())
        XCTAssertTrue(batata.rotuloDeQuantidade().contains("líquido"), batata.rotuloDeQuantidade())

        let sal = try XCTUnwrap(folha.itens.first { $0.nome == "Sal" })
        XCTAssertEqual(sal.rotuloDeQuantidade(), "0,05 kg")
    }

    func testPassoCriticoSobreviveEAOrdemERespeitada() throws {
        let folha = FolhaDeProducao.de(try fichaCalculada())

        XCTAssertTrue(folha.temPontoCritico)
        XCTAssertEqual(folha.passos.map(\.ordem), [1, 2])
        XCTAssertEqual(folha.passos.last?.pontoCritico, true)
    }

    func testCabecalhoTrazVersaoEPesoDaPorcao() throws {
        let folha = FolhaDeProducao.de(try fichaCalculada())
        XCTAssertEqual(folha.cabecalho(), "Purê de batata · v2 · 40 porções de 0,2 kg")
    }

    private func fichaCalculada() throws -> FichaCalculada {
        let batata = Insumo(
            id: Id("batata"), nome: "Batata",
            preco: try XCTUnwrap(Preco(valor: .deReais(4.99), por: Quantidade(1, .quilo)))
        )
        let sal = Insumo(
            id: Id("sal"), nome: "Sal",
            preco: try XCTUnwrap(Preco(valor: .deReais(2.99), por: Quantidade(1, .quilo)))
        )
        let ficha = try XCTUnwrap(
            FichaTecnica(
                unidadeId: Id("unidade-1"),
                nome: "Purê de batata",
                versao: 2,
                porcoes: 40,
                rendimento: Quantidade(8, .quilo),
                ingredientes: [
                    try XCTUnwrap(
                        IngredienteDaFicha(
                            insumoId: batata.id, nome: "Batata",
                            quantidadeBruta: Quantidade(10, .quilo), fatorDeCorrecao: 1.25
                        )
                    ),
                    try XCTUnwrap(
                        IngredienteDaFicha(
                            insumoId: sal.id, nome: "Sal",
                            quantidadeBruta: Quantidade(0.05, .quilo)
                        )
                    )
                ],
                modoDePreparo: [
                    PassoDePreparo(ordem: 2, descricao: "Cozinhar até 74 °C no centro", pontoCritico: true),
                    PassoDePreparo(ordem: 1, descricao: "Descascar e lavar")
                ]
            )
        )
        return FichaCalculada(ficha: ficha, insumos: [batata.id: batata, sal.id: sal])
    }
}

/// Data local, sem depender do fuso da máquina que roda o teste.
private func data(_ ano: Int, _ mes: Int, _ dia: Int, _ hora: Int, _ minuto: Int) -> Date {
    var partes = DateComponents()
    partes.year = ano; partes.month = mes; partes.day = dia
    partes.hour = hora; partes.minute = minuto
    return Calendar.brasileiro.date(from: partes) ?? .distantPast
}
