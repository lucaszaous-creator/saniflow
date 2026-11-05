import XCTest
@testable import SaniflowKit

/// Manutenção, recolhimento, alérgenos e fornecedores: as mesmas tabelas que o
/// núcleo Kotlin (ManutencaoTest, RecallTest, MatrizDeAlergenosTest), a API e o
/// portal conferem.
final class GestaoTests: XCTestCase {

    private func data(_ texto: String?) -> DataCivil? { DataCivil(iso: texto) }

    // MARK: - Data civil

    func testDataCivilSomaMesesComoOKotlinEContaDias() throws {
        let d = try XCTUnwrap(DataCivil(iso: "2026-01-31"))
        XCTAssertEqual(d.somandoMeses(1).iso, "2026-02-28")
        XCTAssertEqual(try XCTUnwrap(DataCivil(iso: "2024-02-29")).somandoMeses(12).iso, "2025-02-28")
        XCTAssertEqual(try XCTUnwrap(DataCivil(iso: "2026-03-31")).somandoMeses(-1).iso, "2026-02-28")
        XCTAssertEqual(d.somandoDias(30).iso, "2026-03-02")
        XCTAssertEqual(d.dias(ate: try XCTUnwrap(DataCivil(iso: "2026-03-02"))), 30)
        XCTAssertEqual(d.br, "31/01/2026")
        XCTAssertEqual(DataCivil(br: " 05/11/2026 ")?.iso, "2026-11-05")
        XCTAssertNil(DataCivil(br: "31/02/2026"))
        XCTAssertNil(DataCivil(iso: "2026-13-01"))
        XCTAssertEqual(DataCivil(iso: "2026-10-29T13:00:00Z")?.iso, "2026-10-29")
        let json = try JSONEncoder().encode([d])
        XCTAssertEqual(String(decoding: json, as: UTF8.self), #"["2026-01-31"]"#)
        XCTAssertEqual(try JSONDecoder().decode([DataCivil].self, from: json), [d])
    }

    // MARK: - Manutenção

    func testManutencaoProximaPreventivaPrazoToleranciaEGraus() throws {
        let arquivo = try CasosCompartilhados.ler("manutencao-casos.json")
        let hoje = try XCTUnwrap(data(arquivo.texto("hoje")))
        let preventivas = arquivo.objetos("proximasPreventivas")
        XCTAssertEqual(preventivas.count, 8)
        for caso in preventivas {
            let proxima = RegraDeManutencao.proximaPreventiva(
                inicio: try XCTUnwrap(data(caso.texto("inicio"))), ultimaRealizacao: data(caso.textoOuNulo("ultima")),
                periodicidade: try XCTUnwrap(PeriodicidadeDeManutencao.de(caso.texto("periodicidade"))))
            XCTAssertEqual(proxima.iso, caso.texto("proxima"), caso.texto("nome"))
        }
        for caso in arquivo.objetos("prazos") {
            let prazo = RegraDeManutencao.prazo(vencimento: try XCTUnwrap(data(caso.texto("vencimento"))), hoje: hoje,
                                                avisoDias: Int(caso.numero("aviso")))
            XCTAssertEqual(prazo.codigo.rawValue, caso.texto("codigo"), caso.texto("vencimento"))
            XCTAssertEqual(prazo.texto, caso.texto("texto"), caso.texto("vencimento"))
        }
        for caso in arquivo.objetos("tolerancias") {
            XCTAssertEqual(RegraDeManutencao.dentroDaTolerancia(desvioC: caso.numero("desvio"), toleranciaC: caso.numero("tolerancia")),
                           caso.logico("dentro"), "\(caso)")
        }
        for caso in arquivo.objetos("proximasCalibracoes") {
            XCTAssertEqual(RegraDeManutencao.proximaCalibracao(calibradoEm: try XCTUnwrap(data(caso.texto("calibradoEm"))),
                                                              validadeMeses: Int(caso.numero("meses"))).iso, caso.texto("proxima"))
        }
        for caso in arquivo.objetos("graus") {
            XCTAssertEqual(RegraDeManutencao.graus(caso.numero("valor")), caso.texto("texto"))
        }
    }

    func testManutencaoChamadoAbreComDescricaoEUrgenciaESoAGestaoMove() throws {
        let arquivo = try CasosCompartilhados.ler("manutencao-casos.json")
        for caso in arquivo.objetos("aberturas") {
            XCTAssertEqual(RegraDeManutencao.erroNaAbertura(descricao: caso.texto("descricao"), urgencia: caso.textoOuNulo("urgencia")),
                           caso.textoOuNulo("motivo"), caso.texto("descricao"))
        }
        for caso in arquivo.objetos("transicoes") {
            let motivo = RegraDeManutencao.erroNaTransicao(
                antes: try XCTUnwrap(SituacaoDoChamado.de(caso.texto("antes"))),
                depois: try XCTUnwrap(SituacaoDoChamado.de(caso.texto("depois"))),
                gestao: caso.logico("gestao"), resolucao: caso.textoOuNulo("resolucao"))
            XCTAssertEqual(motivo, caso.textoOuNulo("motivo"), "\(caso)")
        }
        for caso in arquivo.objetos("proximasSituacoes") {
            let situacoes = RegraDeManutencao.proximasSituacoes(try XCTUnwrap(SituacaoDoChamado.de(caso.texto("atual"))),
                                                               gestao: caso.logico("gestao"))
            XCTAssertEqual(situacoes.map(\.rawValue), caso.textos("situacoes"))
        }
    }

    func testManutencaoPendenciasNaOrdemDoMaisGraveEMensagensDaApi() throws {
        let arquivo = try CasosCompartilhados.ler("manutencao-casos.json")
        let hoje = try XCTUnwrap(data(arquivo.texto("hoje")))
        let bloco = arquivo.objeto("pendencias")
        let planos = try bloco.objetos("planos").map {
            PlanoPreventivo(id: $0.texto("id"), unidadeId: $0.texto("unidadeId"), equipamentoId: $0.texto("equipamentoId"),
                equipamentoNome: $0.texto("equipamentoNome"), titulo: $0.texto("titulo"),
                periodicidade: try XCTUnwrap(PeriodicidadeDeManutencao.de($0.texto("periodicidade"))),
                inicio: try XCTUnwrap(data($0.texto("inicio"))), ultimaRealizacao: data($0.textoOuNulo("ultimaRealizacao")),
                ativo: $0.logico("ativo"))
        }
        let calibracoes = try bloco.objetos("calibracoes").map {
            CalibracaoDeInstrumento(id: $0.texto("id"), unidadeId: $0.texto("unidadeId"), equipamentoId: $0.texto("equipamentoId"),
                equipamentoNome: $0.texto("equipamentoNome"), calibradoEm: try XCTUnwrap(data($0.texto("calibradoEm"))),
                desvioC: $0.numero("desvioC"), toleranciaC: $0.numero("toleranciaC"), validadeMeses: Int($0.numero("validadeMeses")),
                registradaEmMillis: Int64($0.numero("registradaEmMillis")))
        }
        let chamados = try bloco.objetos("chamados").map {
            ChamadoDeManutencao(id: $0.texto("id"), unidadeId: $0.texto("unidadeId"), equipamentoId: $0.texto("equipamentoId"),
                equipamentoNome: $0.texto("equipamentoNome"), urgencia: try XCTUnwrap(UrgenciaDoChamado.de($0.texto("urgencia"))),
                situacao: try XCTUnwrap(SituacaoDoChamado.de($0.texto("situacao"))))
        }
        let esperado = bloco.objetos("esperado").map { "\($0.texto("tipo"))|\($0.texto("equipamentoId"))|\($0.texto("titulo"))|\($0.texto("detalhe"))|\($0.logico("critica"))" }
        let obtido = RegraDeManutencao.pendencias(planos: planos, calibracoes: calibracoes, chamados: chamados, hoje: hoje)
            .map { "\($0.tipo.rawValue)|\($0.equipamentoId)|\($0.titulo)|\($0.detalhe)|\($0.critica)" }
        XCTAssertEqual(obtido, esperado)

        let mensagens = arquivo.objeto("mensagens")
        XCTAssertEqual(Set(mensagens.keys), Set(RegraDeManutencao.mensagens.keys))
        for (codigo, frase) in mensagens { XCTAssertEqual(RegraDeManutencao.mensagem(codigo), frase as? String, codigo) }
        XCTAssertEqual(RegraDeManutencao.mensagem("DESCONHECIDO"), "Não foi possível salvar. Revise os dados.")
    }

    func testCalibracaoValidadaComoNoServidor() throws {
        let hoje = try XCTUnwrap(DataCivil(iso: "2026-10-29"))
        XCTAssertNil(RegraDeManutencao.erroNaCalibracao(padrao: "RBC 4471", desvioC: 0.3, toleranciaC: 1, validadeMeses: 12,
                                                        calibradoEm: hoje, hoje: hoje))
        XCTAssertEqual(RegraDeManutencao.erroNaCalibracao(padrao: "RBC", desvioC: 0.3, toleranciaC: 1, validadeMeses: 12,
                                                          calibradoEm: hoje.somandoDias(1), hoje: hoje), "CALIBRACAO_DATA_INVALIDA")
        XCTAssertEqual(RegraDeManutencao.erroNaCalibracao(padrao: " x ", desvioC: 0.3, toleranciaC: 1, validadeMeses: 12,
                                                          calibradoEm: hoje, hoje: hoje), "CALIBRACAO_PADRAO_OBRIGATORIO")
        XCTAssertEqual(RegraDeManutencao.erroNaCalibracao(padrao: "RBC", desvioC: 11, toleranciaC: 1, validadeMeses: 12,
                                                          calibradoEm: hoje, hoje: hoje), "CALIBRACAO_DESVIO_INVALIDO")
        XCTAssertEqual(RegraDeManutencao.erroNaCalibracao(padrao: "RBC", desvioC: 0, toleranciaC: 0.05, validadeMeses: 12,
                                                          calibradoEm: hoje, hoje: hoje), "CALIBRACAO_TOLERANCIA_INVALIDA")
        XCTAssertEqual(RegraDeManutencao.erroNaCalibracao(padrao: "RBC", desvioC: 0, toleranciaC: 1, validadeMeses: 37,
                                                          calibradoEm: hoje, hoje: hoje), "CALIBRACAO_VALIDADE_INVALIDA")
    }

    func testCopiaDaManutencaoLeOContratoDaApiComPadroesECalculaPendencias() throws {
        // `desvioC` chega como texto quando o PostgreSQL devolve `numeric`; campos
        // calculados pela API e desconhecidos são ignorados.
        let corpo = #"""
        {"hoje":"2026-10-29","planos":[{"id":"p1","unidadeId":"u1","equipamentoId":"e1","equipamentoNome":"Câmara fria",
          "titulo":"Limpeza","periodicidade":"MENSAL","inicio":"2026-01-01","ultimaRealizacao":"2026-09-20","prazo":{"codigo":"ATRASADO"}},
          {"id":"p2","equipamentoId":"e1","periodicidade":"DECENAL","inicio":"2026-01-01"}],
         "chamados":[{"id":"t1","unidadeId":"u1","equipamentoId":"e1","equipamentoNome":"Câmara fria","descricao":"Porta não veda",
          "urgencia":"ALTA","situacao":"ABERTO","abertoPorNome":"Ana","abertoEmMillis":1790000000000,"campoNovo":true}],
         "calibracoes":[{"id":"c1","unidadeId":"u1","equipamentoId":"e1","equipamentoNome":"Câmara fria","calibradoEm":"2026-10-01",
          "desvioC":"1.50","toleranciaC":1,"validadeMeses":12,"vigente":true}]}
        """#
        let copia = try JSONDecoder().decode(ManutencaoRemota.self, from: Data(corpo.utf8))
        XCTAssertEqual(copia.planos.count, 2)
        XCTAssertEqual(copia.planos[1].equipamentoNome, "Equipamento")
        XCTAssertTrue(copia.planos[1].ativo)
        XCTAssertNil(copia.planos[1].dominio, "periodicidade desconhecida sai do cálculo")
        XCTAssertEqual(copia.calibracoes[0].desvioC, 1.5)
        XCTAssertEqual(copia.chamados[0].versao, 1)
        let hoje = try XCTUnwrap(DataCivil(iso: "2026-10-29"))
        XCTAssertEqual(copia.pendencias(daUnidade: "u1", hoje: hoje).map(\.tipo),
                       [.chamadoUrgente, .calibracaoReprovada, .preventivaAtrasada])
        XCTAssertTrue(copia.pendencias(daUnidade: "u2", hoje: hoje).isEmpty)
        XCTAssertEqual(copia.doEquipamento("e2").chamados.count, 0)
        // A cópia guardada volta igual.
        let guardada = try JSONDecoder().decode(ManutencaoRemota.self, from: JSONEncoder().encode(copia))
        XCTAssertEqual(guardada, copia)
    }

    // MARK: - Recolhimento

    private struct DadosDoRecall {
        let hoje: DataCivil
        let insumos: [InsumoNoRecall]
        let fichas: [FichaNoRecall]
        let lotes: [LoteNoRecall]
        let arquivo: [String: Any]
    }

    private func dadosDoRecall() throws -> DadosDoRecall {
        let arquivo = try CasosCompartilhados.ler("recall-casos.json")
        return DadosDoRecall(
            hoje: try XCTUnwrap(data(arquivo.texto("hoje"))),
            insumos: arquivo.objetos("insumos").map { InsumoNoRecall(id: $0.texto("id"), unidadeId: $0.texto("unidadeId"), nome: $0.texto("nome")) },
            fichas: arquivo.objetos("fichas").map {
                FichaNoRecall(id: $0.texto("id"), unidadeId: $0.texto("unidadeId"), produtoId: $0.textoOuNulo("produtoId"),
                              nome: $0.texto("nome"), versao: Int($0.numero("versao")), insumoIds: $0.textos("insumoIds"))
            },
            lotes: try arquivo.objetos("lotes").map {
                LoteNoRecall(id: $0.texto("id"), unidadeId: $0.texto("unidadeId"), nomeDaUnidade: $0.texto("nomeDaUnidade"),
                             produtoId: $0.texto("produtoId"), nomeDoProduto: $0.texto("nomeDoProduto"), codigo: $0.texto("codigo"),
                             manipuladoEm: try XCTUnwrap(data($0.texto("manipuladoEm"))), venceEm: try XCTUnwrap(data($0.texto("venceEm"))),
                             baixaMotivo: $0.textoOuNulo("baixaMotivo"))
            },
            arquivo: arquivo)
    }

    func testRecallCasosCompartilhadosComOPortal() throws {
        let d = try dadosDoRecall()
        let casos = d.arquivo.objetos("casos")
        XCTAssertEqual(casos.count, 5)
        for caso in casos {
            let atingidos = Recall.porInsumo(caso.texto("insumo"), de: data(caso.textoOuNulo("de")), ate: data(caso.textoOuNulo("ate")),
                                             lotes: d.lotes, fichas: d.fichas, insumos: d.insumos, hoje: d.hoje)
            let esperado = caso.objetos("atingidos").map { "\($0.texto("codigo"))|\($0.texto("situacao"))|\($0.textos("fichas"))" }
            XCTAssertEqual(atingidos.map { "\($0.lote.codigo)|\($0.situacao.rawValue)|\($0.fichas)" }, esperado, caso.texto("nome"))
        }
        for c in d.arquivo.objetos("composicoes") {
            let lote = try XCTUnwrap(d.lotes.first { $0.id == c.texto("lote") })
            let composicao = Recall.composicao(lote, fichas: d.fichas, insumos: d.insumos)
            XCTAssertEqual(composicao.fichas, c.textos("fichas"), c.texto("lote"))
            XCTAssertEqual(composicao.insumos, c.textos("insumos"), c.texto("lote"))
        }
        XCTAssertEqual(Recall.insumosRastreaveis(fichas: d.fichas, insumos: d.insumos), d.arquivo.textos("rastreaveis"))
        let o = d.arquivo.objeto("observacao")
        XCTAssertEqual(Recall.observacaoDaBaixa(referencia: o.texto("referencia"), insumo: o.texto("insumo"),
                                                fornecedor: o.texto("fornecedor"), motivo: o.texto("motivo")), o.texto("texto"))
    }

    func testRecallSoLoteSemBaixaPodeSerRecolhidoEOMotivoExisteNoContrato() throws {
        XCTAssertTrue(SituacaoNoRecall.ativo.selecionavel)
        XCTAssertTrue(SituacaoNoRecall.vencido.selecionavel)
        XCTAssertFalse(SituacaoNoRecall.baixado.selecionavel)
        XCTAssertFalse(SituacaoNoRecall.recolhido.selecionavel)
        XCTAssertTrue(MotivoDeBaixa.recolhimento.contaComoPerda)
        XCTAssertFalse(MotivoDeBaixa.escolhiveisNaBaixa.contains(.recolhimento))
        XCTAssertEqual(MotivoDeBaixa.escolhiveisNaBaixa.count, MotivoDeBaixa.allCases.count - 1)
        // O mesmo caminho do enum para o contrato que a baixa usa: `RECOLHIMENTO`.
        let api = MotivoDeBaixa.recolhimento.rawValue
            .replacingOccurrences(of: "([a-z0-9])([A-Z])", with: "$1_$2", options: .regularExpression).uppercased()
        XCTAssertEqual(api, Recall.motivo)
        XCTAssertEqual(Recall.referencia(dia: try XCTUnwrap(DataCivil(iso: "2026-10-28")), hora: 9, minuto: 5), "R-20261028-0905")
        let d = try dadosDoRecall()
        XCTAssertTrue(Recall.porInsumo("   ", de: nil, ate: nil, lotes: d.lotes, fichas: d.fichas, insumos: d.insumos, hoje: d.hoje).isEmpty)
        XCTAssertEqual(Recall.observacaoDaBaixa(referencia: "R-1", insumo: "Leite", fornecedor: "  ", motivo: ""), "Recolhimento R-1 · Insumo: Leite")
    }

    // MARK: - Alérgenos

    func testMatrizDeAlergenosCasosCompartilhadosComAApiEOPortal() throws {
        let arquivo = try CasosCompartilhados.ler("alergenos-casos.json")
        let casos = arquivo.objetos("casos")
        XCTAssertEqual(casos.count, 5)
        for caso in casos {
            let nome = caso.texto("nome")
            let insumos = caso.objetos("insumos").map {
                MatrizDeAlergenos.Insumo(id: $0.texto("id"), alergenicos: $0.textos("alergenicos"), podeConter: $0.textos("podeConter"))
            }
            let fichas = caso.objetos("fichas").map {
                MatrizDeAlergenos.Ficha(id: $0.texto("id"), nome: $0.texto("nome"), versao: Int($0.numero("versao")),
                    substituiVersao: $0.textoOuNulo("substituiVersao"), arquivada: $0.logico("arquivada"),
                    insumoIds: ($0["insumoIds"] as? [Any] ?? []).map { $0 as? String })
            }
            let matriz = MatrizDeAlergenos.montar(fichas: fichas, insumos: insumos)
            let esperadas = caso.objetos("linhas")
            XCTAssertEqual(matriz.linhas.map(\.nome), esperadas.map { $0.texto("nome") }, nome)
            for (e, l) in zip(esperadas, matriz.linhas) {
                XCTAssertEqual(l.versao, Int(e.numero("versao")), nome)
                XCTAssertEqual(l.contem, e.textos("contem"), "\(nome) · \(l.nome)")
                XCTAssertEqual(l.podeConter, e.textos("podeConter"), "\(nome) · \(l.nome)")
                XCTAssertEqual(l.incompleta, e.logico("incompleta"), "\(nome) · \(l.nome)")
            }
            let extras = caso.objetos("extras").map { MatrizDeAlergenos.Grupo(codigo: $0.texto("codigo"), rotulo: $0.texto("rotulo")) }
            XCTAssertEqual(matriz.grupos, MatrizDeAlergenos.grupos + extras, nome)
            XCTAssertEqual(matriz.gruposComOcorrencia, caso.textos("gruposComOcorrencia"), nome)
            for filtro in caso.objetos("filtros") {
                XCTAssertEqual(matriz.sem(filtro.textos("sem")).map(\.nome), filtro.textos("nomes"), "\(nome) · sem \(filtro.textos("sem"))")
            }
        }
    }

    func testMatrizTemTodosOsGruposDaRdc727EALinhaDoGluten() {
        let codigos = MatrizDeAlergenos.grupos.map(\.codigo)
        XCTAssertEqual(codigos.first, "GLUTEN")
        XCTAssertEqual(codigos.count, 23)
        XCTAssertTrue(codigos.contains("CASTANHA_DE_CAJU"))
        XCTAssertTrue(codigos.contains("LATEX_NATURAL"))
        XCTAssertEqual(MatrizDeAlergenos.grupos.first { $0.codigo == "CASTANHA_DE_CAJU" }?.rotulo, "Castanha-de-caju")
        for cereal in Alergenico.allCases where cereal.contemGluten {
            let m = MatrizDeAlergenos.montar(fichas: [.init(id: "f", nome: "Teste", insumoIds: ["i"])],
                                             insumos: [.init(id: "i", alergenicos: [MatrizDeAlergenos.codigo(cereal)])])
            XCTAssertEqual(m.linhas.first?.marca(MatrizDeAlergenos.gluten), .contem, cereal.rawValue)
        }
        let vazia = MatrizDeAlergenos.montar(fichas: [], insumos: [])
        XCTAssertTrue(vazia.linhas.isEmpty)
        XCTAssertTrue(vazia.gruposComOcorrencia.isEmpty)
        XCTAssertEqual(MatrizDeAlergenos.Marca.nada.rotulo, "—")
    }

    // MARK: - Mural

    func testMuralOrdenaALerPrimeiroImportanteENovoEContaNaoLidos() throws {
        let json = #"""
        {"gestao":false,"avisos":[
          {"id":"a","titulo":"Lido","texto":"t","importante":true,"publicadoEm":"2026-11-03T10:00:00Z","lidoEm":"2026-11-03T11:00:00Z","versao":2},
          {"id":"b","titulo":"Comum novo","texto":"t","publicadoEm":"2026-11-04T10:00:00Z"},
          {"id":"c","titulo":"Importante velho","texto":"t","importante":true,"publicadoEm":"2026-11-01T10:00:00Z"},
          {"id":"d","titulo":"Encerrado","texto":"t","publicadoEm":"2026-11-05T10:00:00Z","encerradoEm":"2026-11-05T12:00:00Z"},
          {"id":"e","titulo":"Expirado","texto":"t","publicadoEm":"2026-11-05T10:00:00Z","expirado":true,"campoNovo":1}]}
        """#
        let mural = try JSONDecoder().decode(MuralRemoto.self, from: Data(json.utf8))
        XCTAssertEqual(mural.ordenados.map(\.id), ["c", "b", "a"])
        XCTAssertEqual(mural.naoLidos, 2)
        XCTAssertEqual(mural.avisos[1].versao, 1)
        let lido = mural.marcandoLido(LeituraDoMural(id: "b", lidoEm: "2026-11-05T13:00:00Z"))
        XCTAssertEqual(lido.naoLidos, 1)
        XCTAssertEqual(lido.ordenados.map(\.id), ["c", "a", "b"])
        // A gestão não confirma: nada a ler e a ordem ignora a leitura.
        var gestao = mural
        gestao.gestao = true
        XCTAssertEqual(gestao.naoLidos, 0)
        XCTAssertEqual(gestao.ordenados.map(\.id), ["a", "c", "b"])
        XCTAssertEqual(try JSONDecoder().decode(MuralRemoto.self, from: Data("{}".utf8)), MuralRemoto())
    }

    // MARK: - Legislação

    func testCatalogoDoPortalAbreNoAplicativoEBuscaSemAcentoNemEspaco() throws {
        let raiz = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let catalogo = try Legislacao.decodificar(Data(contentsOf: raiz.appending(path: "site/portal/dados/legislacao.json")))
        XCTAssertFalse(catalogo.normas.isEmpty)
        XCTAssertEqual(Set(catalogo.normas.map(\.id)).count, catalogo.normas.count, "id de norma repetido")
        let hoje = try XCTUnwrap(DataCivil(iso: catalogo.conferidaEm))
        let todas = Legislacao.filtrar(catalogo, busca: "", esfera: .todas, tema: nil, situacao: .todas, hoje: hoje)
        XCTAssertEqual(todas.count, catalogo.normas.count)
        // Revogadas por último.
        if let primeiraRevogada = todas.firstIndex(where: { $0.situacao.chave == .revogada }) {
            XCTAssertTrue(todas[primeiraRevogada...].allSatisfy { $0.situacao.chave == .revogada })
        }
        XCTAssertTrue(Legislacao.filtrar(catalogo, busca: "rdc216", esfera: .todas, tema: nil, situacao: .todas, hoje: hoje)
            .contains { $0.norma.id == "rdc-216-2004" })
        XCTAssertTrue(Legislacao.filtrar(catalogo, busca: "COCÇÃO", esfera: .federal, tema: nil, situacao: .vigentes, hoje: hoje)
            .contains { $0.norma.id == "rdc-216-2004" })
        XCTAssertTrue(Legislacao.filtrar(catalogo, busca: "", esfera: .municipal, tema: nil, situacao: .todas, hoje: hoje)
            .allSatisfy { $0.norma.esfera == "municipal" })
        let mudancas = Legislacao.proximasMudancas(catalogo, hoje: hoje)
        XCTAssertEqual(mudancas.compactMap(\.mudanca?.data), mudancas.compactMap(\.mudanca?.data).sorted())
        for norma in catalogo.normas { XCTAssertFalse(norma.lugar.isEmpty, norma.id) }
    }

    func testSituacaoDaNormaAcompanhaADataDaMudanca() throws {
        let hoje = try XCTUnwrap(DataCivil(iso: "2026-11-05"))
        func norma(_ situacao: String = "vigente", tipo: String? = nil, data: String = "2027-02-01", alterada: [String] = []) -> Norma {
            Norma(id: "n", sigla: "RDC 1", titulo: "T", orgao: "ANVISA", esfera: "federal", situacao: situacao, alteradaPor: alterada,
                  mudanca: tipo.map { MudancaProgramada(data: data, tipo: $0, texto: "x") })
        }
        XCTAssertEqual(Legislacao.situacaoEm(norma("revogada"), hoje: hoje).rotulo, "Revogada")
        XCTAssertEqual(Legislacao.situacaoEm(norma(tipo: "deixa-de-valer"), hoje: hoje).rotulo, "Vigente até 31/01/2027")
        XCTAssertEqual(Legislacao.situacaoEm(norma(tipo: "deixa-de-valer", data: "2026-11-05"), hoje: hoje).rotulo, "Revogada desde 05/11/2026")
        XCTAssertEqual(Legislacao.situacaoEm(norma(tipo: "entra-em-vigor"), hoje: hoje).rotulo, "Passa a valer em 01/02/2027")
        XCTAssertFalse(Legislacao.situacaoEm(norma(tipo: "entra-em-vigor"), hoje: hoje).vigente)
        XCTAssertEqual(Legislacao.situacaoEm(norma(tipo: "entra-em-vigor", data: "2026-01-01"), hoje: hoje).rotulo, "Vigente desde 01/01/2026")
        XCTAssertEqual(Legislacao.situacaoEm(norma(alterada: ["RDC 52/2014"]), hoje: hoje).rotulo, "Vigente, com alterações")
        XCTAssertEqual(Legislacao.situacaoEm(norma(), hoje: hoje).rotulo, "Vigente")
        XCTAssertEqual(Norma(id: "m", sigla: "Lei", titulo: "t", orgao: "Vigilância", esfera: "municipal", uf: "SP", municipio: "São Paulo").lugar,
                       "Municipal · São Paulo (SP) · Vigilância")
    }

    // MARK: - Fornecedores

    func testFornecedoresSituacaoDoDocumentoEOrdemDeQuemEstaVencido() throws {
        let hoje = try XCTUnwrap(DataCivil(iso: "2026-11-05"))
        let doc: (String?) -> Fornecedor.Documento = { Fornecedor.Documento(tipo: "Licença sanitária", validade: $0) }
        XCTAssertEqual(RegraDeFornecedores.situacao(doc("2026-11-04"), hoje: hoje).1, "Vencido em 04/11/2026")
        XCTAssertEqual(RegraDeFornecedores.situacao(doc("2026-11-05"), hoje: hoje).1, "Vence hoje")
        XCTAssertEqual(RegraDeFornecedores.situacao(doc("2026-11-06"), hoje: hoje).1, "Vence em 1 dia")
        XCTAssertEqual(RegraDeFornecedores.situacao(doc("2026-12-05"), hoje: hoje).1, "Vence em 30 dias")
        XCTAssertEqual(RegraDeFornecedores.situacao(doc("2026-12-06"), hoje: hoje).1, "Válido até 06/12/2026")
        XCTAssertEqual(RegraDeFornecedores.situacao(doc(nil), hoje: hoje).0, .semValidade)

        let json = #"""
        [{"id":"a","nome":"Zeta Frios","documentos":[{"tipo":"Alvará","validade":"2026-11-01"}]},
         {"id":"b","nome":"alfa Hortifruti","cnpj":"12345678000190","categorias":["Hortifrúti"]},
         {"id":"c","nome":"Beta Carnes","documentos":[{"tipo":"SIF","numero":"123","validade":"2026-11-20"}]}]
        """#
        let lista = try JSONDecoder().decode([Fornecedor].self, from: Data(json.utf8))
        XCTAssertEqual(RegraDeFornecedores.ordenados(lista, hoje: hoje).map(\.id), ["a", "c", "b"])
        XCTAssertEqual(lista[1].cnpjFormatado, "12.345.678/0001-90")
        XCTAssertNil(lista[0].cnpjFormatado)
        XCTAssertEqual(lista[0].documentos[0].numero, "")
    }
}
