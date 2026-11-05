import Foundation
import XCTest
@testable import SaniflowKit

/// Os mesmos casos de `PlanoAppccTest.kt`, `ManualDeBoasPraticasTest.kt`,
/// `api/test/appcc.test.js` e `api/test/boas-praticas.test.js`: os quatro
/// geradores (portal, Android e iOS) têm de chegar ao mesmo plano e ao mesmo
/// manual, com as mesmas frases.
final class AppccEBoasPraticasTests: XCTestCase {

    private static var raiz: URL {
        URL(fileURLWithPath: "\(#filePath)")
            .deletingLastPathComponent() // SaniflowKitTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // SaniflowKit
            .deletingLastPathComponent() // ios
            .deletingLastPathComponent() // raiz do repositório
    }

    private func catalogoAppcc() throws -> CatalogoAppcc {
        try CatalogoAppcc.de(Data(contentsOf: Self.raiz.appending(path: "site/portal/dados/appcc.json")))
    }

    private func catalogoDeBoasPraticas() throws -> CatalogoDeBoasPraticas {
        try CatalogoDeBoasPraticas.de(Data(contentsOf: Self.raiz.appending(path: "site/portal/dados/boas-praticas.json")))
    }

    /// JSON canônico (chaves em ordem) para comparar o esperado do arquivo com o obtido aqui.
    private func canonico(_ valor: Any) throws -> String {
        let dados = try JSONSerialization.data(withJSONObject: valor, options: [.sortedKeys, .fragmentsAllowed])
        return String(decoding: dados, as: UTF8.self)
    }

    private func nulo(_ v: String?) -> Any { v.map { $0 as Any } ?? NSNull() }

    // MARK: - Leitor de JSON

    func testLeitorPreservaAOrdemDasChavesEOsEscapes() throws {
        let json = try JsonOrdenado.ler(#"{"b": 1, "a": [true, null, "xé\n"], "c": {"z": -2.5e1}}"#)
        XCTAssertEqual(json.pares.map(\.chave), ["b", "a", "c"])
        XCTAssertEqual(json["a"]?.itens, [.logico(true), .nulo, .texto("xé\n")])
        XCTAssertEqual(json["c"]?["z"]?.comoNumero, -25)
        XCTAssertThrowsError(try JsonOrdenado.ler("{\"a\": 1} x"))
    }

    // MARK: - Plano APPCC

    private func entradaAppcc(_ e: [String: Any]) -> EntradaAppcc {
        let u = e.objeto("unidade")
        return EntradaAppcc(
            unidade: EntradaAppcc.Unidade(id: u.texto("id"), nome: u.texto("nome"), uf: u.textoOuNulo("uf"), segmento: u.textoOuNulo("segmento")),
            fichas: e.objetos("fichas").map { f in
                EntradaAppcc.Ficha(
                    id: f.texto("id"), nome: f.texto("nome"), conservacao: f.textoOuNulo("conservacao"),
                    validadeEmDias: (f["validadeEmDias"] as? NSNumber)?.intValue,
                    passos: f.objetos("passos").map { EntradaAppcc.Passo(descricao: $0.texto("descricao"), critico: $0.logico("critico")) },
                    ingredientes: f.objetos("ingredientes").map { EntradaAppcc.Ingrediente(nome: $0.texto("nome"), insumoId: $0.textoOuNulo("insumoId")) },
                    ativa: (f["ativa"] as? Bool) != false
                )
            },
            insumos: e.objetos("insumos").map { EntradaAppcc.Insumo(id: $0.texto("id"), nome: $0.texto("nome"), alergenicos: $0.textos("alergenicos")) },
            equipamentos: e.objetos("equipamentos").map {
                EntradaAppcc.Equipamento(id: $0.texto("id"), nome: $0.texto("nome"), minimo: $0["minimo"] as? Double, maximo: $0["maximo"] as? Double,
                                         turnos: $0.textos("turnos"), ativo: ($0["ativo"] as? Bool) != false)
            },
            produtos: e.objetos("produtos").map { p in
                var regras: [String: EntradaAppcc.Regra] = [:]
                for (conservacao, valor) in p.objeto("regras") {
                    let r = valor as? [String: Any] ?? [:]
                    regras[conservacao] = EntradaAppcc.Regra(quantidade: Int(r.numero("quantidade")), unidade: r.texto("unidade"))
                }
                return EntradaAppcc.Produto(id: p.texto("id"), nome: p.texto("nome"), fichaId: p.textoOuNulo("fichaId"), regras: regras,
                                            ativo: (p["ativo"] as? Bool) != false)
            }
        )
    }

    /// O mesmo recorte que o teste do Kotlin e o do portal comparam.
    private func resumo(_ p: PlanoAppcc) -> [String: Any] {
        let etapas: [[String: Any]] = p.etapas.map { e in
            let limites = e.limites.map { l in "\(l.valor) | \(l.fonte)\(l.aPartirDe.map { " | a partir de \($0)" } ?? "")" }
            return [
                "id": e.id, "numero": nulo(e.numero), "produtos": e.produtos, "equipamentos": e.equipamentos,
                "respostas": e.decisao.respostas, "noBopra": e.monitoramento.noBopra, "limites": limites,
                "alergenicos": e.perigos.filter(\.alergenico).map(\.descricao).joined()
            ]
        }
        let produtos: [[String: Any]] = p.produtos.map {
            ["nome": $0.nome, "tipo": $0.tipo, "familia": $0.familia, "servico": nulo($0.servico), "alergenicos": $0.alergenicos,
             "fatos": $0.fatos, "passosCriticos": $0.passosCriticos, "fluxo": $0.fluxo]
        }
        let familias: [[String: Any]] = p.familias.map { ["chave": $0.chave, "produtos": $0.produtos, "fluxo": $0.fluxo] }
        return [
            "normaSp": nulo(p.normaSp),
            "impressao": p.impressao,
            "etapas": etapas,
            "produtos": produtos,
            "familias": familias,
            "equipamentos": p.equipamentos.map { "\($0.nome) | \($0.faixa) | \($0.uso ?? "-") | \($0.turnos)" },
            "pendencias": p.pendencias.map { "\($0.codigo) | \($0.tipo) | \($0.alvoTipo):\($0.alvoId ?? "") | \($0.texto)" }
        ]
    }

    func testCasosCompartilhadosDaoOMesmoPlano() throws {
        let catalogo = try catalogoAppcc()
        let arquivo = try CasosCompartilhados.ler("appcc-casos.json")
        XCTAssertEqual(arquivo.texto("catalogo"), catalogo.versao, "os casos foram gerados com outra versão do catálogo")
        let casos = arquivo.objetos("casos")
        XCTAssertEqual(casos.count, 5)
        for caso in casos {
            let plano = PlanoAppcc.gerar(entradaAppcc(caso.objeto("entrada")), data: caso.texto("data"), catalogo: catalogo)
            let esperado = caso.objeto("esperado")
            let obtido = resumo(plano)
            // Campo a campo, para a falha apontar onde os geradores divergem.
            for chave in esperado.keys.sorted() {
                XCTAssertEqual(try canonico(obtido[chave] ?? NSNull()), try canonico(esperado[chave] ?? NSNull()), "\(caso.texto("nome")): \(chave)")
            }
        }
    }

    private func casoSp() throws -> EntradaAppcc {
        let arquivo = try CasosCompartilhados.ler("appcc-casos.json")
        return entradaAppcc(try XCTUnwrap(arquivo.objetos("casos").first).objeto("entrada"))
    }

    func testEtapasQueEliminamOPerigoSaoPccEAGuardaDeProntoParaConsumoPelaP4() throws {
        let plano = PlanoAppcc.gerar(try casoSp(), data: "2026-10-28", catalogo: try catalogoAppcc())
        let por = Dictionary(uniqueKeysWithValues: plano.etapas.map { ($0.id, $0) })
        for id in ["coccao", "resfriamento", "reaquecimento", "higienizacao_hortifruti"] {
            XCTAssertEqual(por[id]?.pcc, true, id)
            XCTAssertTrue(por[id]?.decisao.respostas.hasPrefix("P1 sim: há medida de controle. P2 sim") == true, id)
        }
        XCTAssertEqual(por["porcionamento"]?.pcc, false)
        XCTAssertEqual(por["armazenamento_congelado"]?.pcc, false)
        XCTAssertTrue(por["armazenamento_refrigerado"]?.decisao.respostas.contains("Mousse de maracujá") == true)
        XCTAssertEqual(plano.pccs.compactMap(\.numero), (1...max(1, plano.pccs.count)).map { "PCC \($0)" })
    }

    func testLimitesDeSpSeguemAVigenciaDaCvs3() throws {
        let catalogo = try catalogoAppcc()
        let antes = try XCTUnwrap(PlanoAppcc.gerar(try casoSp(), data: "2026-10-28", catalogo: catalogo).etapas.first { $0.id == "coccao" }).limites
        XCTAssertTrue(antes.contains { $0.valor == "74 °C ou mais" && $0.aPartirDe == nil })
        XCTAssertTrue(antes.contains { $0.valor == "75 °C ou mais" && $0.aPartirDe == "01/02/2027" })
        let depois = try XCTUnwrap(PlanoAppcc.gerar(try casoSp(), data: "2027-02-01", catalogo: catalogo).etapas.first { $0.id == "coccao" }).limites
        XCTAssertFalse(depois.contains { $0.valor == "74 °C ou mais" })
        XCTAssertTrue(depois.contains { $0.valor == "75 °C ou mais" && $0.aPartirDe == nil })
    }

    func testMesmaEntradaDaOMesmoPlanoEAImpressaoAcompanhaOCadastro() throws {
        let catalogo = try catalogoAppcc()
        let e = try casoSp()
        XCTAssertEqual(PlanoAppcc.gerar(e, data: "2026-10-28", catalogo: catalogo), PlanoAppcc.gerar(e, data: "2026-10-28", catalogo: catalogo))
        let sem = EntradaAppcc(unidade: e.unidade, fichas: e.fichas.filter { $0.id != "f-salada" }, insumos: e.insumos,
                               equipamentos: e.equipamentos, produtos: e.produtos)
        XCTAssertNotEqual(PlanoAppcc.gerar(e, data: "2026-10-28", catalogo: catalogo).impressao,
                          PlanoAppcc.gerar(sem, data: "2026-10-28", catalogo: catalogo).impressao)
    }

    func testUtilidadesIguaisAsDoPortal() {
        XCTAssertEqual(PlanoAppcc.normalizar("  Cozinhe até 75 °C, SIRVA-QUENTE!  "), "cozinhe ate 75 c sirva quente")
        XCTAssertTrue(PlanoAppcc.casa(["cozinh*"], PlanoAppcc.normalizar("Cozinhe o arroz")))
        XCTAssertFalse(PlanoAppcc.casa(["asse"], PlanoAppcc.normalizar("Passe a massa")))
        XCTAssertFalse(PlanoAppcc.casa(["sirva quente"], ""))
        XCTAssertEqual(PlanoAppcc.fnv1a(""), "811c9dc5")
        XCTAssertEqual(PlanoAppcc.numero(-18), "-18")
        XCTAssertEqual(PlanoAppcc.numero(2.5), "2,5")
        XCTAssertEqual(PlanoAppcc.faixa(60, nil), "mínimo 60 °C")
        XCTAssertEqual(PlanoAppcc.codigo("cozinhaIndustrial"), "COZINHA_INDUSTRIAL")
        XCTAssertEqual(PlanoAppcc.codigo("laudoLimpezaCaixa"), "LAUDO_LIMPEZA_CAIXA")
    }

    func testCadastroDoAplicativoViraPlanoComARotinaDeMedicaoDoEquipamento() throws {
        let catalogo = try catalogoAppcc()
        let u = Unidade(id: Id("u"), nome: "Cozinha Central", segmento: .restaurante, uf: "MG")
        let farinha = Insumo(id: Id("i-farinha"), nome: "Farinha",
                             preco: try XCTUnwrap(Preco(valor: Dinheiro(centavos: 500), por: Quantidade(1, .quilo))),
                             alergenicos: [.trigo])
        let ingrediente = try XCTUnwrap(IngredienteDaFicha(insumoId: farinha.id, nome: "Farinha", quantidadeBruta: Quantidade(300, .grama)))
        let ficha = try XCTUnwrap(FichaTecnica(
            id: Id("f-bolo"), unidadeId: u.id, nome: "Bolo de cenoura", porcoes: 10, rendimento: Quantidade(1, .quilo),
            conservacao: .ambiente, ingredientes: [ingrediente],
            modoDePreparo: [PassoDePreparo(ordem: 2, descricao: "Asse por 40 minutos", pontoCritico: true), PassoDePreparo(ordem: 1, descricao: "Misture tudo")]
        ))
        let camara = Equipamento(id: Id("e1"), unidadeId: u.id, nome: "Câmara fria",
                                 faixa: try XCTUnwrap(FaixaTemperatura(minimo: 0, maximo: 5)), turnosObrigatorios: [.tarde, .manha])
        let regra = try XCTUnwrap(RegraDeValidade(quantidade: 7, unidade: .dias))
        let produto = Produto(id: Id("p1"), unidadeId: u.id, nome: "Requeijão", regras: [.resfriado: regra])
        let plano = PlanoAppcc.gerar(unidade: u, fichas: [ficha], equipamentos: [camara], produtos: [produto], insumos: [farinha],
                                     data: "2026-10-28", catalogo: catalogo)
        XCTAssertNil(plano.normaSp)
        let bolo = try XCTUnwrap(plano.produtos.first { $0.nome == "Bolo de cenoura" })
        XCTAssertEqual(bolo.alergenicos, ["trigo"])
        XCTAssertEqual(bolo.passosCriticos, ["Asse por 40 minutos"])
        XCTAssertEqual(bolo.servico, "quente")
        XCTAssertEqual(plano.etapas.first { $0.id == "coccao" }?.pcc, true)
        XCTAssertEqual(plano.etapas.first { $0.id == "armazenamento_refrigerado" }?.monitoramento.noBopra,
                       "Medição de temperatura no Bopra: Câmara fria (0 a 5 °C; manhã e tarde).")
        XCTAssertTrue(plano.pendencias.contains { $0.codigo == "VALIDADE_ACIMA_DO_LIMITE" && $0.alvoId == "p1" })
        let arquivada = PlanoAppcc.gerar(unidade: u, fichas: [ficha], equipamentos: [camara], produtos: [], insumos: [farinha],
                                         data: "2026-10-28", fichasArquivadas: ["f-bolo"], catalogo: catalogo)
        XCTAssertTrue(arquivada.pendencias.contains { $0.codigo == "SEM_FICHAS" })
    }

    func testCatalogoEmpacotadoTrazAs16EtapasEAViradaDeSpNumLugarSo() throws {
        let catalogo = try catalogoAppcc()
        XCTAssertEqual(catalogo.etapas.count, 16)
        XCTAssertEqual(catalogo.normas["CVS5"]?.vigenteAte, "2027-01-31")
        XCTAssertEqual(catalogo.normas["CVS3"]?.vigenteDe, "2027-02-01")
        XCTAssertEqual(catalogo.mesesDeValidade, 12)
        let boasPraticas = try catalogoDeBoasPraticas()
        XCTAssertEqual(boasPraticas.norma("CVS5")?.vigenteAte, catalogo.normas["CVS5"]?.vigenteAte)
        XCTAssertEqual(boasPraticas.norma("CVS3")?.vigenteDe, catalogo.normas["CVS3"]?.vigenteDe)
    }

    // MARK: - Manual de Boas Práticas e POPs

    private func entradaBoasPraticas(_ e: [String: Any]) -> EntradaBoasPraticas {
        let u = e.objeto("unidade")
        let rt = e["responsavelTecnica"] as? [String: Any]
        var complementos: [String: String] = [:]
        for (chave, valor) in e.objeto("complementos") { complementos[chave] = valor as? String }
        return EntradaBoasPraticas(
            unidade: EntradaBoasPraticas.Unidade(id: u.texto("id"), nome: u.texto("nome"), cnpj: u.textoOuNulo("cnpj"),
                                                 endereco: u.textoOuNulo("endereco"), municipio: u.textoOuNulo("municipio"),
                                                 uf: u.textoOuNulo("uf"), segmento: u.textoOuNulo("segmento"),
                                                 responsavelLocal: u.textoOuNulo("responsavelLocal")),
            responsavelTecnica: rt.map { EntradaBoasPraticas.Responsavel(nome: $0.textoOuNulo("nome"), registro: $0.textoOuNulo("registro")) },
            consultoria: e.textoOuNulo("consultoria"),
            equipamentos: e.objetos("equipamentos").map {
                EntradaBoasPraticas.Equipamento(id: $0.texto("id"), nome: $0.texto("nome"), minimo: $0["minimo"] as? Double,
                                                maximo: $0["maximo"] as? Double, turnos: $0.textos("turnos"), ativo: ($0["ativo"] as? Bool) != false)
            },
            fornecedores: e.objetos("fornecedores").map { f in
                EntradaBoasPraticas.Fornecedor(
                    id: f.texto("id"), nome: f.texto("nome"), categorias: f.textos("categorias"),
                    documentos: f.objetos("documentos").map { EntradaBoasPraticas.DocumentoDoFornecedor(tipo: $0.texto("tipo"), validade: $0.textoOuNulo("validade")) },
                    ativo: (f["ativo"] as? Bool) != false)
            },
            fichas: e.objetos("fichas").map {
                EntradaBoasPraticas.Ficha(id: $0.texto("id"), nome: $0.texto("nome"), conservacao: $0.textoOuNulo("conservacao"),
                                          passosCriticos: $0.textos("passosCriticos"), ativa: ($0["ativa"] as? Bool) != false)
            },
            insumos: e.objetos("insumos").map { EntradaBoasPraticas.Insumo(id: $0.texto("id"), nome: $0.texto("nome"), alergenicos: $0.textos("alergenicos")) },
            documentos: e.objetos("documentos").map {
                EntradaBoasPraticas.Documento(id: $0.texto("id"), titulo: $0.texto("titulo"), tipo: $0.texto("tipo"),
                                              versao: ($0["versao"] as? NSNumber)?.intValue ?? 1, emitidoEm: $0.textoOuNulo("emitidoEm"),
                                              venceEm: $0.textoOuNulo("venceEm"), substituido: $0.logico("substituido"))
            },
            turnos: e.textos("turnos"),
            complementos: complementos
        )
    }

    private func secaoResumida(_ s: ManualDeBoasPraticas.Secao) -> [String: Any] {
        let tabela: Any
        if let t = s.tabela {
            let linhas: [String] = [t.colunas.joined(separator: " | ")] + t.linhas.map { $0.joined(separator: " | ") } + ["vazio: \(t.vazio)"]
            tabela = linhas
        } else {
            tabela = NSNull()
        }
        return [
            "id": s.id, "titulo": s.titulo, "numerada": s.numerada, "paragrafos": s.paragrafos, "tabela": tabela,
            "complementos": s.complementos.map { "\($0.chave) | \($0.rotulo) | \($0.valor ?? "")" }
        ]
    }

    func testCasosCompartilhadosDaoOMesmoManualEOsMesmosPops() throws {
        let catalogo = try catalogoDeBoasPraticas()
        let arquivo = try CasosCompartilhados.ler("boas-praticas-casos.json")
        XCTAssertEqual(arquivo.texto("catalogo"), catalogo.versao, "os casos foram gerados com outra versão dos modelos")
        let casos = arquivo.objetos("casos")
        XCTAssertEqual(casos.count, 4)
        for caso in casos {
            let nome = caso.texto("nome")
            let r = ManualDeBoasPraticas.gerar(entradaBoasPraticas(caso.objeto("entrada")), data: caso.texto("data"), catalogo: catalogo)
            let esperado = caso.objeto("esperado")
            XCTAssertEqual(try canonico(nulo(r.normaSp)), try canonico(esperado["normaSp"] ?? NSNull()), "\(nome): normaSp")
            XCTAssertEqual(r.normas.map { "\($0.id) | \($0.rotulo) | \($0.situacao ?? "")" }, esperado.textos("normas"), "\(nome): normas")
            XCTAssertEqual(r.pendencias.map { "\($0.codigo) | \($0.tipo) | \($0.alvoTipo):\($0.alvoId ?? "") | \($0.texto)" },
                           esperado.textos("pendencias"), "\(nome): pendencias")
            let docsEsperados = esperado.objetos("documentos")
            XCTAssertEqual(r.documentos.count, docsEsperados.count, "\(nome): documentos")
            for (de, obtido) in zip(docsEsperados, r.documentos) {
                XCTAssertEqual(obtido.id, de.texto("id"), "\(nome): id")
                XCTAssertEqual(obtido.tipo, de.texto("tipo"), "\(nome) / \(obtido.id): tipo")
                XCTAssertEqual(String(obtido.numero), de.texto("numero"), "\(nome) / \(obtido.id): numero")
                XCTAssertEqual(obtido.titulo, de.texto("titulo"), "\(nome) / \(obtido.id): titulo")
                for (se, so) in zip(de.objetos("secoes"), obtido.secoes) {
                    XCTAssertEqual(try canonico(secaoResumida(so)), try canonico(se), "\(nome) / \(obtido.id) / \(so.id)")
                }
                XCTAssertEqual(obtido.impressao, de.texto("impressao"), "\(nome) / \(obtido.id): impressao")
            }
        }
    }

    private func casoBoasPraticasSp() throws -> EntradaBoasPraticas {
        let arquivo = try CasosCompartilhados.ler("boas-praticas-casos.json")
        return entradaBoasPraticas(try XCTUnwrap(arquivo.objetos("casos").first).objeto("entrada"))
    }

    func testManualEOs4PopsObrigatoriosDaRdc216() throws {
        let r = ManualDeBoasPraticas.gerar(try casoBoasPraticasSp(), data: "2026-10-30", catalogo: try catalogoDeBoasPraticas())
        XCTAssertEqual(r.manual?.tipo, "MANUAL_BOAS_PRATICAS")
        XCTAssertEqual(r.manual?.secoes.count, 14)
        XCTAssertEqual(r.pops.map(\.numero), [1, 2, 3, 4])
        XCTAssertTrue(r.pops.allSatisfy { $0.tipo == "POP" })
        XCTAssertEqual(r.pops.first?.secoes.first { $0.id == "procedimento" }?.numerada, true)
    }

    func testSpMudaComAVigenciaDaCvs3EACapitalSomaASms2619() throws {
        let catalogo = try catalogoDeBoasPraticas()
        let base = try casoBoasPraticasSp()
        let antes = ManualDeBoasPraticas.gerar(base, data: "2026-10-30", catalogo: catalogo)
        XCTAssertEqual(antes.normas.map(\.id), ["RDC216", "CVS5", "CVS3"])
        XCTAssertEqual(antes.normas.first { $0.id == "CVS3" }?.situacao, "a partir de 01/02/2027")
        XCTAssertEqual(ManualDeBoasPraticas.gerar(base, data: "2027-02-01", catalogo: catalogo).normas.map(\.id), ["RDC216", "CVS3"])
        var capital = base
        capital.unidade.municipio = "São Paulo"
        XCTAssertTrue(ManualDeBoasPraticas.gerar(capital, data: "2026-10-30", catalogo: catalogo).normas.contains { $0.id == "SMS2619" })
        var fora = base
        fora.unidade.uf = "RJ"
        fora.unidade.municipio = "Rio de Janeiro"
        let texto = ManualDeBoasPraticas.gerar(fora, data: "2026-10-30", catalogo: catalogo).documentos
            .flatMap { $0.secoes.flatMap(\.paragrafos) }.joined(separator: " ")
        XCTAssertFalse(texto.contains("CVS") || texto.contains("SMS"), "fora de SP, nada das portarias paulistas")
    }

    func testImpressaoSegueOCadastroEIgnoraARtEOTextoDela() throws {
        let catalogo = try catalogoDeBoasPraticas()
        let e = try casoBoasPraticasSp()
        let base = ManualDeBoasPraticas.gerar(e, data: "2026-10-30", catalogo: catalogo)
        XCTAssertEqual(base, ManualDeBoasPraticas.gerar(e, data: "2026-10-30", catalogo: catalogo))
        var outraRt = e
        outraRt.responsavelTecnica = EntradaBoasPraticas.Responsavel(nome: "Outra", registro: "CRN-1 1")
        outraRt.complementos = [:]
        XCTAssertEqual(base.documentos.map(\.impressao), ManualDeBoasPraticas.gerar(outraRt, data: "2026-10-30", catalogo: catalogo).documentos.map(\.impressao))
        var semFreezer = e
        semFreezer.equipamentos = e.equipamentos.filter { $0.id != "e2" }
        let sem = ManualDeBoasPraticas.gerar(semFreezer, data: "2026-10-30", catalogo: catalogo)
        XCTAssertNotEqual(base.manual?.impressao, sem.manual?.impressao)
        XCTAssertEqual(base.pops.first { $0.numero == 2 }?.impressao, sem.pops.first { $0.numero == 2 }?.impressao)
    }

    func testCadastroDoAplicativoViraManualComEquipamentosFichasELaudos() throws {
        let catalogo = try catalogoDeBoasPraticas()
        let u = Unidade(id: Id("u"), nome: "Cozinha Central", segmento: .restaurante, cnpj: "11222333000181",
                        municipio: "Belo Horizonte", uf: "MG", responsavelLocal: "Rita")
        let trigo = Insumo(id: Id("i1"), nome: "Farinha",
                           preco: try XCTUnwrap(Preco(valor: Dinheiro(centavos: 500), por: Quantidade(1, .quilo))),
                           alergenicos: [.trigo])
        let ingrediente = try XCTUnwrap(IngredienteDaFicha(insumoId: trigo.id, nome: "Farinha", quantidadeBruta: Quantidade(300, .grama)))
        let ficha = try XCTUnwrap(FichaTecnica(
            id: Id("f1"), unidadeId: u.id, nome: "Bolo", porcoes: 10, rendimento: Quantidade(1, .quilo), conservacao: .ambiente,
            ingredientes: [ingrediente],
            modoDePreparo: [PassoDePreparo(ordem: 2, descricao: "Asse por 40 minutos", pontoCritico: true), PassoDePreparo(ordem: 1, descricao: "Misture tudo")]
        ))
        let camara = Equipamento(id: Id("e1"), unidadeId: u.id, nome: "Câmara fria",
                                 faixa: try XCTUnwrap(FaixaTemperatura(minimo: 0, maximo: 5)), turnosObrigatorios: [.tarde, .manha])
        func dia(_ iso: String) throws -> Date {
            let d = try XCTUnwrap(DataCivil(iso: iso))
            return try XCTUnwrap(Calendar.brasileiro.date(from: DateComponents(year: d.ano, month: d.mes, day: d.dia, hour: 12)))
        }
        let caixaAntiga = Documento(id: Id("d1"), unidadeId: u.id, titulo: "Caixa 2025", tipo: .laudoLimpezaCaixa, versao: 1,
                                    emitidoEm: try dia("2025-01-01"), venceEm: try dia("2025-07-01"))
        let caixa = Documento(id: Id("d2"), unidadeId: u.id, titulo: "Caixa 2026", tipo: .laudoLimpezaCaixa, versao: 2,
                              emitidoEm: try dia("2026-09-01"), venceEm: try dia("2027-03-01"), substituiVersao: Id("d1"))
        let manualAntigo = Documento(id: Id("d3"), unidadeId: u.id, titulo: "Manual de Boas Práticas · Cozinha Central",
                                     tipo: .manualBoasPraticas, versao: 1, emitidoEm: try dia("2026-01-01"))
        let entrada = ManualDeBoasPraticas.entrada(unidade: u, equipamentos: [camara], fichas: [ficha], insumos: [trigo],
                                                   documentos: [caixaAntiga, caixa, manualAntigo], fornecedores: [],
                                                   responsavelTecnica: EntradaBoasPraticas.Responsavel(nome: "Ana", registro: "CRN-9 1"),
                                                   consultoria: nil)
        let r = ManualDeBoasPraticas.gerar(entrada, data: "2026-10-30", catalogo: catalogo)
        let paragrafos = (r.manual?.secoes ?? []).flatMap(\.paragrafos)
        XCTAssertTrue(paragrafos.contains { $0.contains("nos turnos de manhã e tarde") })
        XCTAssertTrue(paragrafos.contains { $0.contains("«Caixa 2026»") && $0.contains("válido até 01/03/2027") })
        XCTAssertTrue(paragrafos.contains { $0.contains("Alergênicos cadastrados nos insumos desta unidade: trigo.") })
        XCTAssertEqual(r.manual?.secoes.first { $0.id == "preparo" }?.tabela?.linhas, [["Bolo", "Temperatura ambiente", "Asse por 40 minutos"]])
        XCTAssertFalse(r.pendencias.contains { $0.codigo.hasPrefix("SEM_LIMPEZA") || $0.codigo.hasPrefix("LIMPEZA") })
        XCTAssertTrue(r.pendencias.contains { $0.codigo == "SEM_FORNECEDORES" })
        let semFicha = ManualDeBoasPraticas.gerar(
            ManualDeBoasPraticas.entrada(unidade: u, equipamentos: [camara], fichas: [ficha], insumos: [trigo], documentos: [],
                                         fornecedores: [], responsavelTecnica: nil, consultoria: nil, fichasArquivadas: ["f1"]),
            data: "2026-10-30", catalogo: catalogo)
        XCTAssertTrue(semFicha.pendencias.contains { $0.codigo == "SEM_FICHAS" })
        XCTAssertTrue(semFicha.pendencias.contains { $0.codigo == "RT_SEM_NOME" })
    }

    func testUtilidadesDoManualIguaisAsDoPortal() {
        XCTAssertEqual(ManualDeBoasPraticas.cnpj(" 11222333000181 "), "11.222.333/0001-81")
        XCTAssertEqual(ManualDeBoasPraticas.cnpj("123"), "123")
        XCTAssertEqual(ManualDeBoasPraticas.preencher("Olá {nome}, {outro} e {a-b}", ["nome": "Ana"]), "Olá Ana, {outro} e {a-b}")
        XCTAssertEqual(ManualDeBoasPraticas.juntarE(["a", "b", "c"]), "a, b e c")
        XCTAssertEqual(ManualDeBoasPraticas.juntarE(["a"]), "a")
    }
}

/// Régua de situação dos treinamentos, a mesma de `Treinamentos.kt` e do portal.
final class TreinamentosTests: XCTestCase {

    private let hoje = DataCivil(iso: "2026-11-05")!

    func testRotuloDeCadaSituacao() {
        XCTAssertEqual(Treinamentos.rotulo(nil, hoje: hoje).texto, "Opcional")
        XCTAssertEqual(Treinamentos.rotulo(SituacaoDoTreinamento(cursoId: "a", situacao: "disponivel"), hoje: hoje).ordem, 3)
        let emDia = Treinamentos.rotulo(SituacaoDoTreinamento(cursoId: "a", situacao: "em-dia", validoAte: "2027-06-01"), hoje: hoje)
        XCTAssertEqual(emDia.texto, "Em dia")
        XCTAssertEqual(emDia.apoio, "até 01/06/2027")
        XCTAssertEqual(Treinamentos.rotulo(SituacaoDoTreinamento(cursoId: "a", situacao: "em-dia", validoAte: "2026-11-06"), hoje: hoje).texto,
                       "Vence em 1 dia")
        XCTAssertEqual(Treinamentos.rotulo(SituacaoDoTreinamento(cursoId: "a", situacao: "em-dia", validoAte: "2026-11-05"), hoje: hoje).texto,
                       "Vence hoje")
        XCTAssertEqual(Treinamentos.rotulo(SituacaoDoTreinamento(cursoId: "a", situacao: "em-dia", validoAte: "2026-11-01"), hoje: hoje).tom,
                       .critico)
        let atrasado = Treinamentos.rotulo(SituacaoDoTreinamento(cursoId: "a", situacao: "pendente", atribuido: true, prazo: "2026-11-01"), hoje: hoje)
        XCTAssertEqual(atrasado.texto, "Prazo vencido")
        XCTAssertEqual(atrasado.ordem, 0)
        XCTAssertEqual(Treinamentos.rotulo(SituacaoDoTreinamento(cursoId: "a", situacao: "pendente"), hoje: hoje).apoio, "sem prazo")
    }

    func testCatalogoDoPortalAbreEPedemAcaoContaPendenteEVencido() throws {
        let raiz = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let catalogo = try CatalogoDeTreinamentos.decodificar(Data(contentsOf: raiz.appending(path: "site/portal/dados/treinamentos.json")))
        XCTAssertFalse(catalogo.cursos.isEmpty)
        for curso in catalogo.cursos {
            XCTAssertFalse(curso.licoes.isEmpty, curso.id)
            XCTAssertTrue(curso.questionario.perguntas.allSatisfy { $0.alternativas.indices.contains($0.correta) }, curso.id)
        }
        let primeiro = try XCTUnwrap(catalogo.cursos.first)
        let certas = Dictionary(uniqueKeysWithValues: primeiro.questionario.perguntas.map { ($0.id, $0.correta) })
        XCTAssertEqual(Treinamentos.acertosLocais(primeiro, respostas: certas), primeiro.questionario.perguntas.count)
        let meus = MeusTreinamentos(hoje: "2026-11-05", situacoes: [
            SituacaoDoTreinamento(cursoId: primeiro.id, situacao: "pendente", atribuido: true),
            SituacaoDoTreinamento(cursoId: "outro", situacao: "vencido", validoAte: "2026-10-01"),
            SituacaoDoTreinamento(cursoId: "mais-um", situacao: "em-dia", validoAte: "2027-10-01")
        ])
        XCTAssertEqual(Treinamentos.pedemAcao(meus, hoje: hoje), 2)
        XCTAssertEqual(Treinamentos.ordenados(catalogo, meus: meus, hoje: hoje).first?.id, primeiro.id)
        let vazio = try JSONDecoder().decode(MeusTreinamentos.self, from: Data(#"{"hoje":"2026-11-05"}"#.utf8))
        XCTAssertTrue(vazio.situacoes.isEmpty)
    }
}
