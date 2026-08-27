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
            PedidoDeEntrada(email: "ana@saniflow.com.br", senha: "senhaforte1")
        ).isEmpty)
    }

    func testEspacoEMaiusculaSaoErroDeDigitacao() {
        let pedido = PedidoDeEntrada(email: "  Ana@Saniflow.Com.BR ", senha: "senhaforte1")
        XCTAssertEqual(pedido.normalizado().email, "ana@saniflow.com.br")
        XCTAssertTrue(ValidacaoDeEntrada.validar(pedido).isEmpty)
    }

    func testEmailSemPontoNoDominioNaoPassa() {
        XCTAssertEqual(
            ValidacaoDeEntrada.validar(PedidoDeEntrada(email: "ana@saniflow", senha: "senhaforte1")),
            [.emailSemFormato]
        )
    }

    func testEmailSemArrobaNaoPassa() {
        XCTAssertEqual(
            ValidacaoDeEntrada.validar(PedidoDeEntrada(email: "ana.saniflow.com.br", senha: "senhaforte1")),
            [.emailSemFormato]
        )
    }

    func testEnderecoComMaisContinuaValido() {
        // Recusar `ana+cozinha@` é o erro clássico de validar e-mail por conta própria.
        XCTAssertTrue(ValidacaoDeEntrada.pareceEmail("ana+cozinha@saniflow.com.br"))
    }

    func testSenhaCurtaDizOMinimo() {
        let erros = ValidacaoDeEntrada.validar(PedidoDeEntrada(email: "ana@saniflow.com.br", senha: "1234567"))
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

/// Os mesmos casos verificados em `PerfilTest`, no `AcessoTest.kt`.
///
/// O que estes testes protegem não é a lista de permissões: é a separação entre
/// quem aponta e quem encerra. Um único `||` a mais em `encerraNaoConformidade`
/// faria a cozinha dar por resolvido o próprio apontamento, e o relatório sairia
/// dizendo que a vigilância pode ficar tranquila.
final class PerfilTests: XCTestCase {

    func testSoANutricionistaConduzVisitaVeCustoEAbreUnidade() {
        XCTAssertTrue(Perfil.nutricionista.conduzVisita)
        XCTAssertTrue(Perfil.nutricionista.veCusto)
        XCTAssertTrue(Perfil.nutricionista.cadastraUnidade)

        XCTAssertFalse(Perfil.estabelecimento.conduzVisita)
        XCTAssertFalse(Perfil.estabelecimento.veCusto)
        XCTAssertFalse(Perfil.estabelecimento.cadastraUnidade)
    }

    func testOEstabelecimentoImprimeECadastraOProprioProduto() {
        XCTAssertTrue(Perfil.estabelecimento.imprimeEtiqueta)
        XCTAssertTrue(Perfil.estabelecimento.editaCadastro)
    }

    func testQuemRespondeANaoConformidadeNaoEQuemAEncerra() {
        XCTAssertTrue(Perfil.estabelecimento.respondeNaoConformidade)
        XCTAssertFalse(Perfil.estabelecimento.encerraNaoConformidade)
        XCTAssertTrue(Perfil.nutricionista.encerraNaoConformidade)
    }

    func testOPortalDoClienteNaoEscreveNada() {
        XCTAssertTrue(Perfil.cliente.somenteLeitura)
        XCTAssertFalse(Perfil.cliente.editaCadastro)
        XCTAssertFalse(Perfil.cliente.imprimeEtiqueta)
        XCTAssertFalse(Perfil.cliente.respondeNaoConformidade)
    }

    func testOsNomesAntigosDoServidorContinuamEntrando() {
        // Quem já usava o produto tem `equipeCozinha` gravado no aparelho e
        // chegando do servidor. Cair para somente leitura ali seria tirar a
        // impressora da cozinha na primeira abertura depois da atualização.
        XCTAssertEqual(Perfil.de("RESPONSAVEL_TECNICA"), .nutricionista)
        XCTAssertEqual(Perfil.de("responsavelTecnica"), .nutricionista)
        XCTAssertEqual(Perfil.de("EQUIPE_COZINHA"), .estabelecimento)
        XCTAssertEqual(Perfil.de("equipeCozinha"), .estabelecimento)
    }

    func testONomeDoKotlinEODoSwiftLevamAoMesmoPerfil() {
        // O Kotlin grava `NUTRICIONISTA` e o Swift grava `nutricionista` para o
        // mesmo perfil. Sem normalizar, a mesma resposta do servidor virava
        // acesso diferente conforme o aparelho.
        for perfil in Perfil.allCases {
            XCTAssertEqual(Perfil.de(perfil.rawValue), perfil)
            XCTAssertEqual(Perfil.de(perfil.rawValue.uppercased()), perfil)
        }
    }

    func testPerfilDesconhecidoCaiEmSomenteLeitura() {
        XCTAssertEqual(Perfil.de("auditor_externo"), .cliente)
        XCTAssertEqual(Perfil.de(""), .cliente)
        XCTAssertEqual(Perfil.de(nil), .cliente)
        XCTAssertTrue(Perfil.de("perfil que ainda nao existe").somenteLeitura)
    }

    func testNinguemAlcancaACarteiraInteiraPorCausaDoPerfil() {
        let vilaNova = Id("uni-1")
        let bomPrato = Id("uni-2")
        let ana = Profissional(
            nome: "Ana Paula Ribeiro",
            email: "ana@saniflow.com.br",
            perfil: .nutricionista,
            unidades: [vilaNova]
        )

        XCTAssertTrue(ana.podeVer(vilaNova))
        XCTAssertFalse(ana.podeVer(bomPrato))
        XCTAssertTrue(ana.podeEscrever(em: vilaNova, modulo: .visitas))
        XCTAssertFalse(ana.podeEscrever(em: bomPrato, modulo: .visitas))
    }

    func testOPortalDoClienteVeAUnidadeENaoEscreveNela() {
        let unidade = Id("uni-1")
        let cliente = Profissional(
            nome: "Diretoria Vila Nova",
            email: "diretoria@vilanova.com.br",
            perfil: .cliente,
            unidades: [unidade]
        )

        XCTAssertTrue(cliente.podeVer(unidade))
        XCTAssertFalse(cliente.podeEscrever(em: unidade, modulo: .visitas))
    }
}

/// Os mesmos casos verificados em `PlanoTest`, no `AcessoTest.kt`.
///
/// Os números vêm da página de planos do site — `ferramentas/conferir-promessas.py`
/// confere que continuam os mesmos nos dois lugares. Aqui o que se verifica é a
/// conta e, principalmente, a frase: a recusa é lida por quem estava tentando
/// contratar mais, e "limite atingido" não diz nem qual plano nem o que fazer.
final class PlanoTests: XCTestCase {

    func testOsTetosSaoOsQueOSiteVende() {
        XCTAssertEqual(Plano.essencial.maximoDeUnidades, 10)
        XCTAssertEqual(Plano.essencial.maximoDeProfissionais, 1)
        XCTAssertEqual(Plano.profissional.maximoDeUnidades, 60)
        XCTAssertEqual(Plano.profissional.maximoDeProfissionais, 5)
        XCTAssertNil(Plano.rede.maximoDeUnidades)
        XCTAssertNil(Plano.rede.maximoDeProfissionais)
    }

    func testPlanoDesconhecidoCaiNoMenor() {
        // Errar para cima libera cadastro que a assinatura não cobre, e a
        // conversa sobre isso acontece depois, na fatura.
        XCTAssertEqual(Plano.de("plano_novo_do_comercial"), .essencial)
        XCTAssertEqual(Plano.de(nil), .essencial)
        XCTAssertEqual(Plano.de("PROFISSIONAL"), .profissional)
        XCTAssertEqual(Plano.de("rede"), .rede)
    }

    func testDentroDoTetoNaoHaMotivoParaRecusar() {
        let uso = UsoDoPlano(plano: .essencial, unidadesAtivas: 9, profissionaisAtivos: 0)
        XCTAssertTrue(uso.podeCadastrarUnidade)
        XCTAssertTrue(uso.podeCadastrarProfissional)
        XCTAssertNil(uso.motivoParaNovaUnidade())
    }

    func testNoTetoARecusaDizOPlanoQuantoCabeEOQueFazer() {
        let uso = UsoDoPlano(plano: .essencial, unidadesAtivas: 10, profissionaisAtivos: 1)

        XCTAssertFalse(uso.podeCadastrarUnidade)
        XCTAssertEqual(
            uso.motivoParaNovaUnidade(),
            "O plano Essencial vai até 10 unidades e você já tem 10. Mude de plano para incluir outra."
        )
        XCTAssertEqual(
            uso.motivoParaNovoProfissional(),
            "O plano Essencial vai até 1 profissional e você já tem 1. Mude de plano para incluir outro."
        )
    }

    func testAcimaDoTetoTambemRecusa() {
        // Unidade importada em lote ou plano rebaixado deixa a conta acima do
        // teto. Comparar por igualdade deixaria o cadastro aberto justamente aí.
        let uso = UsoDoPlano(plano: .profissional, unidadesAtivas: 61, profissionaisAtivos: 7)
        XCTAssertFalse(uso.podeCadastrarUnidade)
        XCTAssertFalse(uso.podeCadastrarProfissional)
        XCTAssertNotNil(uso.motivoParaNovaUnidade())
    }

    func testOPlanoSemTetoNuncaRecusa() {
        let uso = UsoDoPlano(plano: .rede, unidadesAtivas: 1040, profissionaisAtivos: 90)
        XCTAssertTrue(uso.podeCadastrarUnidade)
        XCTAssertTrue(uso.podeCadastrarProfissional)
        XCTAssertNil(uso.motivoParaNovaUnidade())
        XCTAssertNil(uso.motivoParaNovoProfissional())
    }

    func testOTetoDeProfissionaisContaAssentoNaoLogin() {
        // Uma nutricionista no Essencial com dez estabelecimentos: se cada
        // acesso de bancada ocupasse assento, o plano estouraria no primeiro
        // cliente que quisesse imprimir a própria etiqueta — a função pela qual
        // ele assinou.
        let equipe: [Perfil] = [.nutricionista]
            + Array(repeating: .estabelecimento, count: 10)
            + [.cliente, .cliente]
        let uso = UsoDoPlano.de(plano: .essencial, perfisAtivos: equipe, unidadesAtivas: 10)

        XCTAssertEqual(uso.profissionaisAtivos, 1)
        XCTAssertFalse(uso.podeCadastrarProfissional)
        XCTAssertFalse(uso.podeCadastrarUnidade)
    }

    func testORotuloDeUsoMostraOTetoESomeQuandoNaoHaTeto() {
        let comTeto = UsoDoPlano(plano: .profissional, unidadesAtivas: 7, profissionaisAtivos: 1)
        XCTAssertEqual(comTeto.rotuloDeUnidades(), "7 de 60 unidades")
        XCTAssertEqual(comTeto.rotuloDeProfissionais(), "1 de 5 profissionais")

        let semTeto = UsoDoPlano(plano: .rede, unidadesAtivas: 104, profissionaisAtivos: 1)
        XCTAssertEqual(semTeto.rotuloDeUnidades(), "104 unidades")
        XCTAssertEqual(semTeto.rotuloDeProfissionais(), "1 profissional")
    }
}
