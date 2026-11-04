import XCTest
@testable import SaniflowKit

/// Os mesmos casos verificados em `AcessoTest.kt` e `CadastroDeProdutoTest.kt`.
///
/// A frase de erro é conteúdo verificado, e não detalhe de interface: é a
/// primeira coisa que alguém lê do produto, e precisa ser a mesma no iPhone e no
/// Android.
final class EntradaTests: XCTestCase {

    func testEmailESenhaCorretosPassam() {
        XCTAssertTrue(ValidacaoDeEntrada.validar(
            PedidoDeEntrada(email: "ana@bopra.example", senha: "senhaforte1")
        ).isEmpty)
    }

    func testEspacoEMaiusculaSaoErroDeDigitacao() {
        let pedido = PedidoDeEntrada(email: "  Ana@Bopra.Example ", senha: "senhaforte1")
        XCTAssertEqual(pedido.normalizado().email, "ana@bopra.example")
        XCTAssertTrue(ValidacaoDeEntrada.validar(pedido).isEmpty)
    }

    func testEmailSemPontoNoDominioNaoPassa() {
        XCTAssertEqual(
            ValidacaoDeEntrada.validar(PedidoDeEntrada(email: "ana@bopra", senha: "senhaforte1")),
            [.emailSemFormato]
        )
    }

    func testEmailSemArrobaNaoPassa() {
        XCTAssertEqual(
            ValidacaoDeEntrada.validar(PedidoDeEntrada(email: "ana.bopra.example", senha: "senhaforte1")),
            [.emailSemFormato]
        )
    }

    func testEnderecoComMaisContinuaValido() {
        // Recusar `ana+cozinha@` é o erro clássico de validar e-mail por conta própria.
        XCTAssertTrue(ValidacaoDeEntrada.pareceEmail("ana+cozinha@bopra.example"))
    }

    func testSenhaCurtaDizOMinimo() {
        let erros = ValidacaoDeEntrada.validar(PedidoDeEntrada(email: "ana@bopra.example", senha: "1234567"))
        XCTAssertEqual(erros, [.senhaCurta])
        XCTAssertEqual(erros.first?.campo, .senha)
    }

    func testOsDoisCamposEmBrancoDevolvemOsDoisErros() {
        XCTAssertEqual(
            ValidacaoDeEntrada.validar(PedidoDeEntrada(email: "", senha: "")),
            [.emailVazio, .senhaVazia]
        )
    }

    func testNenhumaMensagemDeErroFicaSemInstrucao() {
        for erro in ErroDeEntrada.allCases {
            XCTAssertTrue(erro.mensagem.hasSuffix("."), "\(erro) não termina em ponto")
            XCTAssertGreaterThanOrEqual(
                erro.mensagem.split(separator: " ").count, 3,
                "\(erro) é curta demais para orientar"
            )
        }
    }
}

final class CredencialTests: XCTestCase {

    private let agora = Date(timeIntervalSince1970: 1_787_832_000)

    func testCredencialNoPrazoEValida() {
        let c = Credencial(token: "t", expiraEm: agora.addingTimeInterval(30 * 86400), profissionalId: "prof-1")
        XCTAssertTrue(c.valida(em: agora))
        XCTAssertFalse(c.precisaRenovar(em: agora))
    }

    func testCredencialVencidaNaoEValida() {
        let c = Credencial(token: "t", expiraEm: agora.addingTimeInterval(-1), profissionalId: "prof-1")
        XCTAssertFalse(c.valida(em: agora))
    }

    func testRenovacaoETentadaComFolgaDeDoisDias() {
        let c = Credencial(token: "t", expiraEm: agora.addingTimeInterval(86400), profissionalId: "prof-1")
        XCTAssertTrue(c.valida(em: agora))
        XCTAssertTrue(c.precisaRenovar(em: agora))
    }
}

final class PermissaoTests: XCTestCase {

    func testSoANotificacaoEPedidaNoPreparo() {
        XCTAssertEqual(PermissaoDoAparelho.doPreparo, [.notificacao])
    }

    func testCameraELocalizacaoEsperamAPrimeiraFoto() {
        XCTAssertTrue(PermissaoDoAparelho.sobDemanda.contains(.camera))
        XCTAssertTrue(PermissaoDoAparelho.sobDemanda.contains(.localizacao))
    }

    func testTodaPermissaoExplicaOPorqueEAConsequencia() {
        for permissao in PermissaoDoAparelho.allCases {
            XCTAssertGreaterThan(permissao.porque.count, 40, "\(permissao) não explica o suficiente")
            XCTAssertGreaterThan(permissao.consequenciaSeRecusada.count, 40, "\(permissao) não diz o que se perde")
        }
    }

    func testRecusarANotificacaoNaoTrancaAEntrada() {
        let resumo = ResumoDoPreparo(situacoes: [.notificacao: .recusada])
        XCTAssertFalse(resumo.concluido)
        XCTAssertEqual(resumo.essenciaisRecusadas, [.notificacao])
        XCTAssertTrue(resumo.podeSeguir)
    }

    func testPermissaoAindaNaoPedidaNaoContaComoRecusa() {
        let resumo = ResumoDoPreparo(situacoes: [.notificacao: .naoPedida])
        XCTAssertTrue(resumo.essenciaisRecusadas.isEmpty)
        XCTAssertEqual(resumo.pendentes, [.notificacao])
    }

    func testBloqueadaNosAjustesNaoPodeSerPedidaDeNovo() {
        XCTAssertFalse(SituacaoDaPermissao.bloqueada.podePedirDeNovo)
        XCTAssertTrue(SituacaoDaPermissao.recusada.podePedirDeNovo)
        XCTAssertTrue(SituacaoDaPermissao.naoPedida.podePedirDeNovo)
    }
}

final class CadastroDeProdutoTests: XCTestCase {

    private let calendario = Calendar.brasileiro
    private let unidade = Id("uni-1")

    private func data(_ ano: Int, _ mes: Int, _ dia: Int, _ hora: Int = 0, _ minuto: Int = 0) -> Date {
        calendario.date(from: DateComponents(year: ano, month: mes, day: dia, hour: hora, minute: minuto))!
    }

    private func rascunhoValido() -> RascunhoDeProduto {
        RascunhoDeProduto(
            unidadeId: unidade,
            nome: "Purê de batata rústico",
            categoria: "Guarnição",
            regras: [.resfriado: RascunhoDeRegra(quantidade: "5", unidade: .dias)]
        )
    }

    func testRascunhoCompletoViraProduto() throws {
        let produto = try XCTUnwrap(ValidacaoDeProduto.converter(rascunhoValido()))
        XCTAssertEqual(produto.nome, "Purê de batata rústico")
        XCTAssertEqual(produto.categoria, "Guarnição")
        XCTAssertEqual(produto.conservacoesDisponiveis, [.resfriado])
        XCTAssertEqual(produto.regra(para: .resfriado)?.quantidade, 5)
    }

    func testARegraSalvaCalculaAValidadeDaEtiqueta() throws {
        let produto = try XCTUnwrap(ValidacaoDeProduto.converter(rascunhoValido()))
        let regra = try XCTUnwrap(produto.regra(para: .resfriado))
        // Cinco dias, e prazo em dias vence no fim do dia.
        XCTAssertEqual(regra.aplicar(a: data(2026, 8, 26, 9, 15)), data(2026, 8, 31, 23, 59))
    }

    func testNomeVazioNaoSalva() {
        let erros = ValidacaoDeProduto.validar(comNome("   "))
        XCTAssertEqual(erros.count, 1)
        XCTAssertTrue(erros[0].mensagem.contains("nome do produto"))
        XCTAssertNil(ValidacaoDeProduto.converter(comNome("")))
    }

    func testNomeLongoDemaisNaoCabeNaEtiqueta() {
        let erros = ValidacaoDeProduto.validar(comNome(String(repeating: "a", count: 81)))
        XCTAssertEqual(erros.count, 1)
        XCTAssertTrue(erros[0].mensagem.contains("80"))
    }

    func testProdutoSemConservacaoNaoSalva() {
        var r = rascunhoValido()
        r.regras = [:]
        let erros = ValidacaoDeProduto.validar(r)
        XCTAssertEqual(erros.count, 1)
        XCTAssertTrue(erros[0].mensagem.contains("conservação"))
    }

    func testPrazoEmBrancoEDiferenteDePrazoZero() {
        let emBranco = ValidacaoDeProduto.validar(comRegra("", .dias))
        let zero = ValidacaoDeProduto.validar(comRegra("0", .dias))
        XCTAssertTrue(emBranco[0].mensagem.contains("Informe o prazo"))
        XCTAssertTrue(zero[0].mensagem.contains("maior que zero"))
    }

    func testPrazoQueNaoENumeroNaoSalva() {
        let erros = ValidacaoDeProduto.validar(comRegra("cinco", .dias))
        XCTAssertTrue(erros[0].mensagem.contains("número inteiro"))
    }

    func testPrazoAbsurdoSugereTrocaDeUnidade() {
        // 400 dias de resfriado é digitação: quem quis dizer 400 horas trocou a unidade.
        let erros = ValidacaoDeProduto.validar(comRegra("400", .dias))
        XCTAssertEqual(erros[0].conservacao, .resfriado)
        XCTAssertTrue(erros[0].mensagem.contains("trocar a unidade"))
    }

    func testOTetoEmHorasEMaiorQueOTetoEmDias() {
        var r = rascunhoValido()
        r.regras = [.ambiente: RascunhoDeRegra(quantidade: "600", unidade: .horas)]
        XCTAssertTrue(ValidacaoDeProduto.validar(r).isEmpty)
    }

    func testCadaConservacaoErradaApontaAPropriaLinha() {
        var r = rascunhoValido()
        r.regras = [
            .resfriado: RascunhoDeRegra(quantidade: "5", unidade: .dias),
            .congelado: RascunhoDeRegra(quantidade: "", unidade: .dias),
            .ambiente: RascunhoDeRegra(quantidade: "-3", unidade: .horas)
        ]
        let erros = ValidacaoDeProduto.validar(r)
        XCTAssertEqual(erros.count, 2)
        XCTAssertEqual(Set(erros.compactMap(\.conservacao)), [.congelado, .ambiente])
    }

    func testLigarEDesligarConservacaoNaoGuardaValorEscondido() {
        let comCongelado = rascunhoValido()
            .com(.congelado, ligada: true)
            .com(.congelado, regra: RascunhoDeRegra(quantidade: "120", unidade: .dias))
        XCTAssertEqual(comCongelado.regras[.congelado]?.quantidade, "120")

        let religado = comCongelado.com(.congelado, ligada: false).com(.congelado, ligada: true)
        // Desligar apaga: religar traz a sugestão, não o valor antigo. Manter o
        // valor escondido seria pior — a pessoa desligou justamente para trocar.
        XCTAssertEqual(religado.regras[.congelado]?.quantidade, "90")
    }

    func testATelaNovaJaAbreComResfriadoLigado() {
        let novo = RascunhoDeProduto.novo(unidadeId: unidade)
        XCTAssertEqual(Array(novo.regras.keys), [.resfriado])
        XCTAssertEqual(novo.regras[.resfriado]?.quantidade, "5")
        XCTAssertFalse(novo.edicao)
    }

    func testEditarUmProdutoExistentePreservaOId() throws {
        let original = try XCTUnwrap(ValidacaoDeProduto.converter(rascunhoValido()))
        var rascunho = RascunhoDeProduto.de(original)
        XCTAssertTrue(rascunho.edicao)
        rascunho.nome = "Purê de batata"

        let editado = try XCTUnwrap(ValidacaoDeProduto.converter(rascunho))
        XCTAssertEqual(editado.id, original.id)
        XCTAssertEqual(editado.nome, "Purê de batata")
    }

    func testCategoriaEmBrancoViraNula() throws {
        var r = rascunhoValido()
        r.categoria = "  "
        let produto = try XCTUnwrap(ValidacaoDeProduto.converter(r))
        XCTAssertNil(produto.categoria)
    }

    // ── auxiliares ────────────────────────────────────────────────────────
    private func comNome(_ nome: String) -> RascunhoDeProduto {
        var r = rascunhoValido()
        r.nome = nome
        return r
    }

    private func comRegra(_ quantidade: String, _ unidade: UnidadeDePrazo) -> RascunhoDeProduto {
        var r = rascunhoValido()
        r.regras = [.resfriado: RascunhoDeRegra(quantidade: quantidade, unidade: unidade)]
        return r
    }
}

/// Os mesmos casos de `CategoriasDeProdutoTest.kt`.
final class CategoriasDeProdutoTests: XCTestCase {
    func testAsDePartidaPrimeiroEAsDaCozinhaDepoisSemRepetir() {
        let lista = CategoriasDeProduto.sugeridas(["Saladas", "Molhos", " ", "Bebidas", "Saladas"])
        XCTAssertEqual(lista, CategoriasDeProduto.padrao + ["Bebidas", "Saladas"])
    }
}
