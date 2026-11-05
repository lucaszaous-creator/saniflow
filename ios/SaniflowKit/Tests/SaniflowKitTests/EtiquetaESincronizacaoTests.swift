import XCTest
@testable import SaniflowKit

final class EtiquetaTests: XCTestCase {

    private let calendario = Calendar.brasileiro

    private var etiqueta: EtiquetaDeManipulado {
        EtiquetaDeManipulado(
            loteId: Id("lote-1"),
            nomeDaUnidade: "Vila Nova",
            nomeDoProduto: "Frango grelhado desfiado",
            manipuladoEm: calendario.date(
                from: DateComponents(year: 2026, month: 8, day: 26, hour: 14, minute: 20)
            )!,
            venceEm: calendario.date(
                from: DateComponents(year: 2026, month: 11, day: 22, hour: 23, minute: 59)
            )!,
            conservacao: .congelado,
            codigoDoLote: "L-2608-07",
            responsavel: "A. RIBEIRO · CRN-3 12345",
            normas: "RDC 216/2004 · CVS 5/2013",
            quantidade: "12 un.",
            urlDoQr: "https://app.bopra.example/l/lote-1"
        )
    }

    private func texto(_ impressora: ModeloDeImpressora, copias: Int = 1) throws -> String {
        let dados = try XCTUnwrap(
            Renderizadores.para(impressora).renderizar(
                LayoutPadrao.manipulado(etiqueta), impressora: impressora, copias: copias
            )
        )
        return String(decoding: dados, as: UTF8.self)
    }

    // MARK: Conferência

    func testEtiquetaCompletaPassaNaConferencia() {
        XCTAssertTrue(ConferenciaDeEtiqueta.podeImprimir(etiqueta))
    }

    func testEtiquetaSemResponsavelNaoImprime() {
        let semResponsavel = EtiquetaDeManipulado(
            loteId: etiqueta.loteId, nomeDaUnidade: etiqueta.nomeDaUnidade,
            nomeDoProduto: etiqueta.nomeDoProduto, manipuladoEm: etiqueta.manipuladoEm,
            venceEm: etiqueta.venceEm, conservacao: etiqueta.conservacao,
            codigoDoLote: etiqueta.codigoDoLote, responsavel: "",
            normas: etiqueta.normas, quantidade: etiqueta.quantidade, urlDoQr: etiqueta.urlDoQr
        )

        XCTAssertFalse(ConferenciaDeEtiqueta.podeImprimir(semResponsavel))
        XCTAssertEqual(ConferenciaDeEtiqueta.faltas(semResponsavel).map(\.campo), ["responsável"])
    }

    func testValidadeEmDiaCheioSaiSemHora() {
        XCTAssertEqual(etiqueta.linhaDeValidade, "22/11/2026")
    }

    /// Espelho de `previa cobra tudo menos o que nasce com o lote` no Kotlin.
    func testPreviaCobraTudoMenosOQueNasceComOLote() {
        // Antes de confirmar não há código nem destino de QR: os dois derivam do
        // registro que o botão da prévia ainda vai criar.
        let semLote = semLoteGerado()

        // A impressão de verdade continua barrada: o lote precisa existir antes
        // de a impressora receber byte.
        XCTAssertFalse(ConferenciaDeEtiqueta.podeImprimir(semLote))
        XCTAssertEqual(ConferenciaDeEtiqueta.faltas(semLote).map(\.campo), ["lote", "qr"])

        // A prévia, não: é o botão dela que gera o lote.
        XCTAssertTrue(ConferenciaDeEtiqueta.podeConfirmar(semLote))
        XCTAssertTrue(ConferenciaDeEtiqueta.faltasAntesDoLote(semLote).isEmpty)
    }

    func testPreviaSemResponsavelContinuaBarradaMesmoSemLote() {
        let incompleta = semLoteGerado(responsavel: "")

        XCTAssertFalse(ConferenciaDeEtiqueta.podeConfirmar(incompleta))
        XCTAssertEqual(
            ConferenciaDeEtiqueta.faltasAntesDoLote(incompleta).map(\.campo), ["responsável"]
        )
    }

    // MARK: Normas do rodapé

    func testNormaEstadualVemDaUfDaUnidade() {
        XCTAssertEqual(NormasDaEtiqueta.para(uf: "SP"), "RDC 216/2004 · CVS 5/2013")
        XCTAssertEqual(NormasDaEtiqueta.para(uf: " sp "), "RDC 216/2004 · CVS 5/2013")
        XCTAssertEqual(NormasDaEtiqueta.para(uf: "MG"), "RDC 216/2004")
        XCTAssertEqual(NormasDaEtiqueta.para(uf: nil), "RDC 216/2004")
    }

    func testPadraoDoModeloContinuaSoANormaFederal() {
        // A CVS não entra por padrão: o construtor usa `NormasDaEtiqueta.federal`,
        // e quem acrescenta a estadual é a unidade.
        XCTAssertEqual(NormasDaEtiqueta.federal, "RDC 216/2004")
        XCTAssertEqual(NormasDaEtiqueta.para(uf: nil), NormasDaEtiqueta.federal)
    }

    /// A etiqueta como a prévia a monta: sem código de lote e sem destino de QR.
    private func semLoteGerado(responsavel: String? = nil) -> EtiquetaDeManipulado {
        EtiquetaDeManipulado(
            loteId: etiqueta.loteId, nomeDaUnidade: etiqueta.nomeDaUnidade,
            nomeDoProduto: etiqueta.nomeDoProduto, manipuladoEm: etiqueta.manipuladoEm,
            venceEm: etiqueta.venceEm, conservacao: etiqueta.conservacao,
            codigoDoLote: "", responsavel: responsavel ?? etiqueta.responsavel,
            normas: etiqueta.normas, quantidade: etiqueta.quantidade, urlDoQr: ""
        )
    }

    // MARK: ZPL

    func testZplAbreEFechaOFormatoEDeclaraUtf8() throws {
        let saida = try texto(.zebraZD220)

        XCTAssertTrue(saida.hasPrefix("^XA"))
        XCTAssertTrue(saida.hasSuffix("^XZ"))
        XCTAssertTrue(saida.contains("^CI28"))
    }

    func testZplLevaTodosOsCamposObrigatorios() throws {
        let saida = try texto(.zebraZD220)

        XCTAssertTrue(saida.contains("FRANGO GRELHADO DESFIADO"))
        // Lote congelado: a manipulação sai como "CONGELADO EM".
        XCTAssertTrue(saida.contains("CONGELADO EM"))
        XCTAssertTrue(saida.contains("26/08/2026 · 14:20"))
        XCTAssertTrue(saida.contains("VALIDADE"))
        XCTAssertTrue(saida.contains("22/11/2026"))
        XCTAssertTrue(saida.contains("L-2608-07"))
        XCTAssertTrue(saida.contains("A. RIBEIRO · CRN-3 12345"))
        XCTAssertTrue(saida.contains("CONGELADO"))
    }

    func testZplGravaOQrComAUrlDeRastreio() throws {
        let saida = try texto(.zebraZD220)

        XCTAssertTrue(saida.contains("^BQN,2,"))
        XCTAssertTrue(saida.contains("https://app.bopra.example/l/lote-1"))
    }

    func testZplRepeteAQuantidadePedida() throws {
        XCTAssertTrue(try texto(.zebraZD220, copias: 12).contains("^PQ12"))
    }

    func testAcentoCircunflexoNaoViraComandoZpl() throws {
        let comAcento = EtiquetaDeManipulado(
            loteId: etiqueta.loteId, nomeDaUnidade: etiqueta.nomeDaUnidade,
            nomeDoProduto: "Purê ^ especial", manipuladoEm: etiqueta.manipuladoEm,
            venceEm: etiqueta.venceEm, conservacao: etiqueta.conservacao,
            codigoDoLote: etiqueta.codigoDoLote, responsavel: etiqueta.responsavel,
            normas: etiqueta.normas, quantidade: nil, urlDoQr: etiqueta.urlDoQr
        )
        let dados = try XCTUnwrap(
            RenderizadorZpl().renderizar(
                LayoutPadrao.manipulado(comAcento), impressora: .zebraZD220, copias: 1
            )
        )
        let saida = String(decoding: dados, as: UTF8.self)

        XCTAssertTrue(saida.contains("\\5E"))
        XCTAssertFalse(saida.contains("PURÊ ^ ESPECIAL"))
    }

    // MARK: ESC/POS

    func testEscPosInicializaEEscolheAPaginaDeCodigo() throws {
        let dados = try XCTUnwrap(
            RenderizadorEscPos().renderizar(
                LayoutPadrao.manipulado(etiqueta), impressora: .brotherRJ2050, copias: 1
            )
        )
        let bytes = [UInt8](dados)

        XCTAssertEqual(bytes[0], 0x1B)
        XCTAssertEqual(bytes[1], 0x40)
        XCTAssertTrue(contem(bytes, [0x1B, 0x74, 0x02]))
    }

    func testEscPosMontaASequenciaDeQrNativa() throws {
        let dados = try XCTUnwrap(
            RenderizadorEscPos().renderizar(
                LayoutPadrao.manipulado(etiqueta), impressora: .brotherRJ2050, copias: 1
            )
        )
        let bytes = [UInt8](dados)

        // GS ( k ... 31 50 30 — comando de armazenamento do dado do QR.
        XCTAssertTrue(contem(bytes, [0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41]))
        XCTAssertTrue(contem(bytes, Array("https://app.bopra.example/l/lote-1".utf8)))
    }

    func testEscPosRepeteAEtiquetaInteiraACadaCopia() throws {
        let uma = try XCTUnwrap(
            RenderizadorEscPos().renderizar(
                LayoutPadrao.manipulado(etiqueta), impressora: .brotherRJ2050, copias: 1
            )
        )
        let tres = try XCTUnwrap(
            RenderizadorEscPos().renderizar(
                LayoutPadrao.manipulado(etiqueta), impressora: .brotherRJ2050, copias: 3
            )
        )

        XCTAssertEqual(tres.count, uma.count * 3)
    }

    // MARK: CPCL e EPL

    func testCpclAbreComOCabecalhoEFechaComPrint() throws {
        let saida = try texto(.zebraZQ220)

        XCTAssertTrue(saida.hasPrefix("! 0 "))
        XCTAssertTrue(saida.trimmingCharacters(in: .whitespacesAndNewlines).hasSuffix("PRINT"))
        XCTAssertTrue(saida.contains("B QR "))
    }

    func testEplAbreComNEFechaComAQuantidade() throws {
        let saida = try texto(.argoxOS214, copias: 5)

        XCTAssertTrue(saida.hasPrefix("N\n"))
        XCTAssertTrue(saida.trimmingCharacters(in: .whitespacesAndNewlines).hasSuffix("P5"))
    }

    func testDialetosSemUtf8RecebemTextoTransliterado() throws {
        let saida = try texto(.argoxOS214)

        XCTAssertTrue(saida.contains("CONSERVACAO"))
        XCTAssertTrue(saida.contains("RESPONSAVEL"))
        XCTAssertFalse(saida.contains("CONSERVAÇÃO"))
    }

    func testTransliteracaoTrocaAcentoEPontuacao() {
        XCTAssertEqual(
            TextoDeImpressora.transliterar("CONSERVAÇÃO CONGELADO −18C · VALIDADE"),
            "CONSERVACAO CONGELADO -18C * VALIDADE"
        )
    }

    func testCatalogoDeHomologadosCobreOsQuatroDialetos() {
        let dialetos = Set(ModeloDeImpressora.homologados.map(\.dialeto))

        XCTAssertEqual(dialetos, Set(Dialeto.allCases))
        XCTAssertNotNil(ModeloDeImpressora.homologados.first { $0.fabricante == "Brother" })
    }

    func testMagnificacaoDoQrEncolheQuandoODadoCresce() {
        let curta = ApoioDeQr.magnificacao(
            impressora: .zebraZD220, ladoEmMm: 12, conteudo: "https://s.br/1"
        )
        let longa = ApoioDeQr.magnificacao(
            impressora: .zebraZD220, ladoEmMm: 12,
            conteudo: "https://app.bopra.example/l/" + String(repeating: "x", count: 120)
        )

        XCTAssertLessThan(longa, curta)
    }

    func testCopiasForaDaFaixaSaoRecusadas() {
        XCTAssertNil(
            RenderizadorZpl().renderizar(
                LayoutPadrao.manipulado(etiqueta), impressora: .zebraZD220, copias: 0
            )
        )
    }

    private func contem(_ alvo: [UInt8], _ agulha: [UInt8]) -> Bool {
        guard !agulha.isEmpty, agulha.count <= alvo.count else { return false }
        for i in 0...(alvo.count - agulha.count) where Array(alvo[i..<(i + agulha.count)]) == agulha {
            return true
        }
        return false
    }
}

final class SincronizacaoTests: XCTestCase {

    private let agora = Date(timeIntervalSince1970: 1_787_000_000)

    private var ana: Autoria {
        Autoria(
            profissionalId: Id("prof-ana"), nome: "Ana Paula Ribeiro",
            registroProfissional: "CRN-3 12345", em: agora
        )
    }

    private func pendente(
        _ entidade: Entidade,
        criadaEm: Date? = nil,
        tentativas: Int = 0,
        ultimaTentativaEm: Date? = nil,
        tipo: TipoDeAlteracao = .criacao,
        registroId: Id = .novo()
    ) -> AlteracaoPendente {
        AlteracaoPendente(
            entidade: entidade, registroId: registroId, tipo: tipo, corpo: "{}",
            criadaEm: criadaEm ?? agora, autoria: ana, tentativas: tentativas,
            ultimaTentativaEm: ultimaTentativaEm
        )
    }

    func testPaiSobeAntesDeFilho() {
        let fila = [
            pendente(.respostaDeVisita), pendente(.anexo), pendente(.visita), pendente(.unidade)
        ]

        XCTAssertEqual(
            FilaDeSaida.ordenar(fila).map(\.entidade),
            [.unidade, .visita, .respostaDeVisita, .anexo]
        )
    }

    func testDentroDoMesmoNivelAMaisAntigaSobePrimeiro() {
        let antiga = pendente(.lote, criadaEm: agora.addingTimeInterval(-600))
        let nova = pendente(.lote, criadaEm: agora)

        XCTAssertEqual(FilaDeSaida.ordenar([nova, antiga]).map(\.id), [antiga.id, nova.id])
    }

    func testEsperaCresceEParaNoTeto() {
        XCTAssertEqual(EsperaDeReenvio.proxima(tentativas: 0), 0)
        XCTAssertEqual(EsperaDeReenvio.proxima(tentativas: 1), 2)
        XCTAssertEqual(EsperaDeReenvio.proxima(tentativas: 2), 4)
        XCTAssertEqual(EsperaDeReenvio.proxima(tentativas: 6), 64)
        XCTAssertEqual(EsperaDeReenvio.proxima(tentativas: 12), 300)
        XCTAssertEqual(EsperaDeReenvio.proxima(tentativas: 30), 300)
    }

    func testAlteracaoRecemFalhadaNaoVoltaNaHora() {
        let recem = pendente(
            .lote, tentativas: 3, ultimaTentativaEm: agora.addingTimeInterval(-1)
        )

        XCTAssertFalse(EsperaDeReenvio.podeTentar(recem, agora: agora))
        XCTAssertTrue(EsperaDeReenvio.podeTentar(recem, agora: agora.addingTimeInterval(10)))
    }

    func testAlteracaoBloqueadaSaiDaFilaEViraErroVisivel() {
        let bloqueada = pendente(.lote, tentativas: AlteracaoPendente.maximoDeTentativas)

        XCTAssertTrue(bloqueada.bloqueada)
        XCTAssertTrue(FilaDeSaida.proximoLote([bloqueada], agora: agora).isEmpty)

        let estado = FilaDeSaida.estado([bloqueada], ultimaSincronizacao: nil)
        XCTAssertEqual(estado.bloqueadas, 1)
        XCTAssertEqual(estado.rotulo(agora: agora), "1 registro com erro")
    }

    func testEstadoDaFilaDescreveASituacao() {
        XCTAssertEqual(
            FilaDeSaida.estado([], ultimaSincronizacao: nil).rotulo(agora: agora),
            "Nunca sincronizado"
        )
        XCTAssertEqual(
            FilaDeSaida.estado([], ultimaSincronizacao: agora.addingTimeInterval(-20))
                .rotulo(agora: agora),
            "Sincronizado agora"
        )
        XCTAssertEqual(
            FilaDeSaida.estado([], ultimaSincronizacao: agora.addingTimeInterval(-3 * 3600))
                .rotulo(agora: agora),
            "Sincronizado há 3h"
        )
        XCTAssertEqual(
            FilaDeSaida.estado([pendente(.lote), pendente(.lote)], ultimaSincronizacao: agora)
                .rotulo(agora: agora),
            "2 registros aguardando sinal"
        )
    }

    func testEdicaoRepetidaDeCadastroColapsa() {
        let produto = Id("produto-1")
        let fila = [
            pendente(.produto, criadaEm: agora.addingTimeInterval(-300), tipo: .atualizacao, registroId: produto),
            pendente(.produto, criadaEm: agora.addingTimeInterval(-200), tipo: .atualizacao, registroId: produto),
            pendente(.produto, criadaEm: agora.addingTimeInterval(-100), tipo: .atualizacao, registroId: produto)
        ]

        let colapsada = FilaDeSaida.colapsarCadastros(fila)

        XCTAssertEqual(colapsada.count, 1)
        XCTAssertEqual(colapsada.first?.criadaEm, agora.addingTimeInterval(-100))
    }

    func testRegistroDeCampoNuncaColapsa() {
        let resfriamento = Id("resfriamento-1")
        let fila = [
            pendente(.resfriamento, criadaEm: agora.addingTimeInterval(-300), tipo: .atualizacao, registroId: resfriamento),
            pendente(.resfriamento, criadaEm: agora.addingTimeInterval(-200), tipo: .atualizacao, registroId: resfriamento),
            pendente(.resfriamento, criadaEm: agora.addingTimeInterval(-100), tipo: .atualizacao, registroId: resfriamento)
        ]

        XCTAssertEqual(FilaDeSaida.colapsarCadastros(fila).count, 3)
    }

    func testLoteDeEnvioRespeitaOTamanho() {
        let fila = (0..<120).map {
            pendente(.lote, criadaEm: agora.addingTimeInterval(-Double($0)))
        }

        XCTAssertEqual(FilaDeSaida.proximoLote(fila, agora: agora).count, 50)
        XCTAssertEqual(FilaDeSaida.proximoLote(fila, agora: agora, tamanho: 10).count, 10)
    }

    func testCorrecaoPreservaOEventoAnterior() {
        let registro = Id("medicao-1")
        let original = EventoDeTrilha(
            id: Id("evento-1"), entidade: .medicao, registroId: registro,
            acao: .criacao, descricao: "Temperatura · Câmara 2", autoria: ana,
            valorNovo: "8", registradoEm: agora
        )

        var trilha = Trilha([original])
        trilha.corrigir(
            original, valorNovo: "4", descricao: "Correção de digitação",
            autoria: ana, em: agora.addingTimeInterval(60)
        )

        XCTAssertEqual(trilha.de(registro: registro).count, 2)
        XCTAssertEqual(trilha.vigente(registro: registro)?.valorNovo, "4")
        XCTAssertEqual(trilha.vigente(registro: registro)?.valorAnterior, "8")
        XCTAssertEqual(trilha.vigente(registro: registro)?.ehCorrecao, true)
        XCTAssertNotNil(trilha.de(registro: registro).first { $0.id == original.id })
    }

    func testConflitoDeCadastroVaiParaDecisaoDaPessoa() {
        guard case .perguntarAoUsuario = ResolucaoDeConflito.paraCadastro(
            versaoBaseLocal: 3, versaoNoServidor: 5
        ) else {
            return XCTFail("Cadastro desatualizado precisa ir para decisão da pessoa")
        }
    }

    func testCadastroEmDiaSobeSemPerguntar() {
        XCTAssertEqual(
            ResolucaoDeConflito.paraCadastro(versaoBaseLocal: 5, versaoNoServidor: 5),
            .aceitar
        )
        XCTAssertEqual(
            ResolucaoDeConflito.paraCadastro(versaoBaseLocal: nil, versaoNoServidor: 9),
            .aceitar
        )
        XCTAssertEqual(ResolucaoDeConflito.paraRegistroDeCampo(), .aceitar)
    }
}

// Os casos de etiqueta usam a etiqueta de exemplo de `EtiquetaTests`.
extension EtiquetaTests {
    // MARK: - Congelado e descongelamento (igual a EtiquetaTest.kt no núcleo)

    private func campos(_ layout: LayoutDeEtiqueta) -> [[String]] {
        layout.blocos.compactMap {
            switch $0 {
            case let .campo(rotulo, valor), let .destaque(rotulo, valor): [rotulo, valor]
            default: nil
            }
        }
    }

    func testCongeladoSaiComPrazoAposDescongelarENaoRecongelar() {
        let comPrazo = EtiquetaDeManipulado(
            loteId: etiqueta.loteId, nomeDaUnidade: etiqueta.nomeDaUnidade, nomeDoProduto: etiqueta.nomeDoProduto,
            manipuladoEm: etiqueta.manipuladoEm, venceEm: etiqueta.venceEm, conservacao: .congelado,
            codigoDoLote: etiqueta.codigoDoLote, responsavel: etiqueta.responsavel, urlDoQr: etiqueta.urlDoQr,
            timeZone: etiqueta.timeZone, aposDescongelar: PrazoDaEtiqueta(quantidade: 72, unidade: "HORAS")
        )
        let lista = campos(LayoutPadrao.manipulado(comPrazo))
        XCTAssertEqual(lista[0][0], "CONGELADO EM")
        XCTAssertEqual(lista[1][0], "VALIDADE")
        XCTAssertTrue(lista.contains(["APÓS DESCONG.", "72 H EM 0 A 5 °C"]))
        XCTAssertTrue(lista.contains(["ATENÇÃO", "NÃO RECONGELAR"]))
    }

    func testDescongelamentoSaiComConsumirAteENaoRecongelar() {
        let descongelando = EtiquetaDeManipulado(
            loteId: etiqueta.loteId, nomeDaUnidade: etiqueta.nomeDaUnidade, nomeDoProduto: etiqueta.nomeDoProduto,
            manipuladoEm: etiqueta.manipuladoEm, venceEm: etiqueta.venceEm, conservacao: .descongelamento,
            codigoDoLote: etiqueta.codigoDoLote, responsavel: etiqueta.responsavel, urlDoQr: etiqueta.urlDoQr,
            timeZone: etiqueta.timeZone, congeladoEm: etiqueta.manipuladoEm
        )
        let lista = campos(LayoutPadrao.manipulado(descongelando))
        XCTAssertEqual(lista[0][0], "INÍCIO DESCONG.")
        XCTAssertEqual(lista[1][0], "CONSUMIR ATÉ")
        XCTAssertTrue(lista.contains(["CONGELADO EM", "26/08/2026"]))
        XCTAssertTrue(lista.contains(["ATENÇÃO", "NÃO RECONGELAR"]))
    }
}

// MARK: - Cabe na etiqueta de 60 × 40 mm (igual a EtiquetaTest.kt no núcleo)

extension EtiquetaTests {
    /// O pior caso de verdade: congelado, nome longo, prazo após descongelar e quantidade.
    private var cheia: EtiquetaDeManipulado {
        EtiquetaDeManipulado(
            loteId: etiqueta.loteId, nomeDaUnidade: etiqueta.nomeDaUnidade,
            nomeDoProduto: "Molho bolonhesa com carne moída e ervas finas",
            manipuladoEm: etiqueta.manipuladoEm, venceEm: etiqueta.venceEm, conservacao: etiqueta.conservacao,
            codigoDoLote: etiqueta.codigoDoLote, responsavel: etiqueta.responsavel,
            normas: etiqueta.normas, quantidade: etiqueta.quantidade, urlDoQr: etiqueta.urlDoQr,
            timeZone: etiqueta.timeZone, aposDescongelar: PrazoDaEtiqueta(quantidade: 72, unidade: "HORAS")
        )
    }

    /// Linhas de texto como (topo, base, conteúdo), em pontos.
    private func linhas(_ impressora: ModeloDeImpressora) throws -> [(topo: Int, base: Int, texto: String)] {
        let dados = try XCTUnwrap(Renderizadores.para(impressora).renderizar(LayoutPadrao.manipulado(cheia), impressora: impressora))
        let saida = String(decoding: dados, as: UTF8.self)
        func casar(_ padrao: String) throws -> [[String]] {
            let regex = try NSRegularExpression(pattern: padrao)
            let ns = saida as NSString
            return regex.matches(in: saida, range: NSRange(location: 0, length: ns.length)).map { m in
                (1..<m.numberOfRanges).map { ns.substring(with: m.range(at: $0)) }
            }
        }
        switch impressora.dialeto {
        case .zpl:
            return try casar(#"\^FO(\d+),(\d+)\^A0N,(\d+),\d+\^FB\d+,(\d+),[^^]*\^FD([^^]*)\^FS"#).map {
                (Int($0[1])!, Int($0[1])! + Int($0[2])! * Int($0[3])!, $0[4])
            }
        case .epl:
            return try casar(#"A(\d+),(\d+),0,(\d),(\d+),(\d+),N,"(.*)""#).map {
                (Int($0[1])!, Int($0[1])! + RenderizadorEpl.alturaDaFonte[Int($0[2])!]! * Int($0[4])!, $0[5])
            }
        case .cpcl:
            return try casar(#"T (\d+) 0 (\d+) (\d+) ([^\r\n]*)"#).map {
                (Int($0[2])!, Int($0[2])! + RenderizadorCpcl.alturaDaFonte[Int($0[0])!]!,
                 $0[3].trimmingCharacters(in: .whitespaces))
            }
        case .escPos:
            return []
        }
    }

    private func cabeNos40mm(_ impressora: ModeloDeImpressora, file: StaticString = #filePath, line: UInt = #line) throws {
        let todas = try linhas(impressora)
        let rodapes = todas.filter { $0.texto.contains("RDC") }
        XCTAssertEqual(rodapes.count, 1, "\(impressora.dialeto): rodapé", file: file, line: line)
        guard let rodape = rodapes.first else { return }
        let corpo = todas.filter { !$0.texto.contains("RDC") }
        XCTAssertGreaterThanOrEqual(corpo.count, 8, "\(impressora.dialeto): faltam linhas (\(corpo.map(\.texto)))", file: file, line: line)
        for linha in corpo {
            XCTAssertLessThanOrEqual(
                linha.base, rodape.topo,
                "\(impressora.dialeto): \"\(linha.texto)\" termina em \(linha.base), depois do rodapé em \(rodape.topo)",
                file: file, line: line
            )
        }
        XCTAssertLessThanOrEqual(rodape.base, impressora.pontos(40), "\(impressora.dialeto): rodapé passa da etiqueta", file: file, line: line)
        let texto = TextoDeImpressora.transliterar(corpo.map(\.texto).joined(separator: " ")).uppercased()
        for trecho in ["LOTE", "VALIDADE", "NAO RECONGELAR", "72 H"] {
            XCTAssertTrue(texto.contains(trecho), "\(impressora.dialeto): falta \(trecho) em \(texto)", file: file, line: line)
        }
    }

    func testEtiquetaCheiaCabeEm60x40EmZpl() throws { try cabeNos40mm(.zebraZD220) }
    func testEtiquetaCheiaCabeEm60x40EmEplNaElgin() throws { try cabeNos40mm(.elginL42Pro) }
    func testEtiquetaCheiaCabeEm60x40EmCpcl() throws { try cabeNos40mm(.zebraZQ220) }
}
