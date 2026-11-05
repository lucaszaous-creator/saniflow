import Foundation
import XCTest
import UIKit

/// Exercita controles nativos, SwiftData e, quando ativado, a API em localhost.
@MainActor
final class FluxoDeProducaoTests: XCTestCase {
    func testLoginLocalhostRegistraLoteEConfirmaSnapshotDoServidor() async throws {
        guard ProcessInfo.processInfo.environment["SANIFLOW_TEST_LOCALHOST"] == "1" else {
            throw XCTSkip("Ative SANIFLOW_TEST_LOCALHOST=1 com a API local em localhost:8080 para executar este fluxo autenticado.")
        }
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["SANIFLOW_UI_RESET_SESSION"] = "1"
        app.launchEnvironment["SANIFLOW_API_URL"] = "http://localhost:8080"
        app.launch()

        let email = app.textFields["login.email"]
        XCTAssertTrue(email.waitForExistence(timeout: 10))
        email.tap()
        email.typeText("teste@example.invalid")
        let senha = app.secureTextFields["login.password"]
        XCTAssertTrue(senha.exists)
        senha.tap()
        // Done encerra o foco do campo; o teclado não pode encobrir Entrar.
        senha.typeText("LocalTeste123!\n")
        let entrar = app.buttons["login.submit"]
        revelar(entrar, em: app)
        entrar.tap()

        // O iOS oferece guardar a senha ao remover os campos da entrada.
        // É uma folha remota de Passwords que bloqueia a lista de unidades.
        // Não desativamos AutoFill no aplicativo para contornar o teste.
        if salvarSenha(em: app).waitForExistence(timeout: 5) {
            try dispensarSalvarSenha(em: app)
        }
        try escolherUnidade("00000000-0000-0000-0000-000000000011", em: app)
        // A conta local é de responsável técnica: Produção fica em Mais, não na barra.
        let mais = aba("Mais", em: app)
        XCTAssertTrue(mais.waitForExistence(timeout: 10))
        XCTAssertFalse(aba("Produção", em: app).exists)
        mais.tap()
        let producao = app.buttons["mais.producao"]
        XCTAssertTrue(producao.waitForExistence(timeout: 10))
        revelar(producao, em: app)
        producao.tap()
        // Produção abre o Etiquetar; o registro de um lote avulso segue no passo a passo.
        try abrirPassoAPasso(em: app)
        let registrar = app.buttons["production.save"]
        XCTAssertTrue(registrar.waitForExistence(timeout: 10))
        revelar(registrar, em: app)
        XCTAssertTrue(registrar.isEnabled)
        dispensarAvisoDeSenha(em: app)
        registrar.tap()
        XCTAssertTrue(app.staticTexts["Rastreio do lote"].waitForExistence(timeout: 20))
        let codigo = app.staticTexts["lot.code"]
        XCTAssertTrue(codigo.exists)
        let codigoCriado = codigo.label
        XCTAssertFalse(codigoCriado.isEmpty)

        // Nova sessão HTTP da mesma conta confirma que o app enviou o lote,
        // independente do banco local que apresentou a tela de rastreio.
        let base = URL(string: "http://localhost:8080")!
        var login = URLRequest(url: base.appending(path: "v1/acesso/entrar"))
        login.httpMethod = "POST"
        login.timeoutInterval = 15
        login.setValue("application/json", forHTTPHeaderField: "Content-Type")
        login.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        login.httpBody = try JSONSerialization.data(withJSONObject: ["email": "teste@example.invalid", "senha": "LocalTeste123!"])
        let (dados, resposta) = try await URLSession.shared.data(for: login)
        XCTAssertEqual((resposta as? HTTPURLResponse)?.statusCode, 200)
        let entrada = try XCTUnwrap(JSONSerialization.jsonObject(with: dados) as? [String: Any])
        let token = try XCTUnwrap(entrada["token"] as? String)
        var pedido = URLRequest(url: base.appending(path: "v1/sincronizacao/snapshot"))
        pedido.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        pedido.timeoutInterval = 10
        var confirmado = false
        for _ in 0..<40 {
            let (snapshot, resposta) = try await URLSession.shared.data(for: pedido)
            XCTAssertEqual((resposta as? HTTPURLResponse)?.statusCode, 200)
            let raiz = try XCTUnwrap(JSONSerialization.jsonObject(with: snapshot) as? [String: Any])
            let registros = try XCTUnwrap(raiz["registros"] as? [String: [[String: Any]]])
            confirmado = (registros["lote"] ?? []).contains { linha in
                guard let corpo = linha["corpo"] as? [String: Any] else { return false }
                return corpo["codigo"] as? String == codigoCriado
            }
            if confirmado { break }
            try await Task.sleep(for: .seconds(1))
        }
        XCTAssertTrue(confirmado, "O código criado pela interface deve aparecer no snapshot HTTP do servidor local.")
    }

    func testEntradaUnidadeRegistroERastreioSemImpressora() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["SANIFLOW_UI_RESET_SESSION"] = "1"
        // A demonstração abre na responsável técnica; este fluxo é da cozinha.
        app.launchEnvironment["SANIFLOW_UI_PERFIL_DEMO"] = "EQUIPE_COZINHA"
        app.launch()

        let demo = app.buttons["login.demo"]
        XCTAssertTrue(demo.waitForExistence(timeout: 10))
        revelar(demo, em: app)
        demo.tap()

        try escolherUnidade("unidade-vila-nova", em: app)

        let producao = aba("Produção", em: app)
        XCTAssertTrue(producao.waitForExistence(timeout: 10))
        XCTAssertFalse(aba("Etiquetar", em: app).exists)
        producao.tap()
        try abrirPassoAPasso(em: app)

        let registrar = app.buttons["production.save"]
        XCTAssertTrue(registrar.waitForExistence(timeout: 10))
        revelar(registrar, em: app)
        XCTAssertTrue(registrar.isEnabled)
        XCTAssertFalse(app.buttons["Impressoras"].exists)
        registrar.tap()

        XCTAssertTrue(app.staticTexts["Rastreio do lote"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Quantidade"].exists)
        XCTAssertFalse(app.buttons["Imprimir"].exists)
        XCTAssertTrue(aba("Validades", em: app).isSelected)
    }

    /// Etiquetar: dois toques num produto, a revisão mostra o botão com as duas etiquetas.
    func testEtiquetarJuntaEtiquetasEMostraARevisao() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["SANIFLOW_UI_RESET_SESSION"] = "1"
        // A demonstração abre na responsável técnica; este fluxo é da cozinha.
        app.launchEnvironment["SANIFLOW_UI_PERFIL_DEMO"] = "EQUIPE_COZINHA"
        app.launch()
        let demo = app.buttons["login.demo"]
        XCTAssertTrue(demo.waitForExistence(timeout: 10))
        revelar(demo, em: app)
        demo.tap()
        try escolherUnidade("unidade-vila-nova", em: app)
        let producao = aba("Produção", em: app)
        XCTAssertTrue(producao.waitForExistence(timeout: 10))
        producao.tap()
        XCTAssertTrue(app.staticTexts["Escolha o que foi produzido"].waitForExistence(timeout: 10))
        let todas = app.buttons["Todas"]
        XCTAssertTrue(todas.waitForExistence(timeout: 10))
        todas.tap()
        let adicionar = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Adicionar ")).firstMatch
        XCTAssertTrue(adicionar.waitForExistence(timeout: 10))
        let produto = String(adicionar.label.dropFirst("Adicionar ".count))
        adicionar.tap()
        let mais = app.buttons["Mais uma etiqueta de \(produto)"]
        XCTAssertTrue(mais.waitForExistence(timeout: 5))
        mais.tap()
        XCTAssertTrue(app.staticTexts["2 etiquetas"].waitForExistence(timeout: 5))
        app.buttons["Revisar e imprimir"].tap()
        XCTAssertTrue(app.buttons["etiquetar.emitir"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.buttons["etiquetar.emitir"].label, "Gerar 2 etiquetas")
    }

    /// Validades: marcar um lote já etiquetado e reimprimir pede o motivo antes do PDF.
    func testReimpressaoEmLotePedeOMotivo() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["SANIFLOW_UI_RESET_SESSION"] = "1"
        // A demonstração abre na responsável técnica; este fluxo é da cozinha.
        app.launchEnvironment["SANIFLOW_UI_PERFIL_DEMO"] = "EQUIPE_COZINHA"
        app.launch()
        let demo = app.buttons["login.demo"]
        XCTAssertTrue(demo.waitForExistence(timeout: 10))
        revelar(demo, em: app)
        demo.tap()
        try escolherUnidade("unidade-vila-nova", em: app)
        let validades = aba("Validades", em: app)
        XCTAssertTrue(validades.waitForExistence(timeout: 10))
        validades.tap()
        let selecionar = app.buttons["validades.selecionar"]
        XCTAssertTrue(selecionar.waitForExistence(timeout: 10))
        selecionar.tap()
        let lote = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Selecionar o lote ")).firstMatch
        XCTAssertTrue(lote.waitForExistence(timeout: 10))
        lote.tap()
        XCTAssertTrue(app.staticTexts["1 lote selecionado"].waitForExistence(timeout: 5))
        // A barra fina não cobre a lista: o lote marcado continua à vista.
        XCTAssertTrue(lote.isHittable)
        let abrir = app.buttons["validades.abrirReimpressao"]
        XCTAssertEqual(abrir.label, "Reimprimir 1 lote")
        abrir.tap()
        let reimprimir = app.buttons["validades.reimprimir"]
        XCTAssertTrue(reimprimir.waitForExistence(timeout: 5))
        XCTAssertEqual(reimprimir.label, "Reimprimir 1 etiqueta")
        revelar(reimprimir, em: app)
        reimprimir.tap()
        XCTAssertTrue(app.staticTexts["Escolha o motivo da reimpressão."].waitForExistence(timeout: 5))
    }

    /// Capturas das telas principais para avaliação visual (Jev). Só roda no
    /// disparo manual do CI com `capturas_ios`, que passa SANIFLOW_CAPTURAS=1.
    func testCapturasDasTelas() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["SANIFLOW_CAPTURAS"] == "1", "Capturas só no disparo manual.")
        continueAfterFailure = true
        let app = XCUIApplication()
        app.launchEnvironment["SANIFLOW_UI_RESET_SESSION"] = "1"
        app.launchEnvironment["SANIFLOW_UI_PERFIL_DEMO"] = "EQUIPE_COZINHA"
        app.launch()
        func capturar(_ nome: String) {
            RunLoop.current.run(until: Date().addingTimeInterval(1.2))
            let anexo = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            anexo.name = nome
            anexo.lifetime = .keepAlways
            add(anexo)
        }
        let demo = app.buttons["login.demo"]
        XCTAssertTrue(demo.waitForExistence(timeout: 10))
        capturar("01-entrada")
        revelar(demo, em: app)
        demo.tap()
        try escolherUnidade("unidade-vila-nova", em: app)
        XCTAssertTrue(aba("Início", em: app).waitForExistence(timeout: 10))
        capturar("02-inicio")
        app.swipeUp()
        capturar("03-inicio-rolado")

        aba("Produção", em: app).tap()
        XCTAssertTrue(app.staticTexts["Escolha o que foi produzido"].waitForExistence(timeout: 10))
        capturar("04-etiquetar-catalogo")
        let todas = app.buttons["Todas"]
        if todas.waitForExistence(timeout: 5) { todas.tap() }
        let adicionar = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Adicionar ")).firstMatch
        if adicionar.waitForExistence(timeout: 5) {
            let produto = String(adicionar.label.dropFirst("Adicionar ".count))
            adicionar.tap()
            let mais = app.buttons["Mais uma etiqueta de \(produto)"]
            if mais.waitForExistence(timeout: 5) { mais.tap() }
            let outro = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Adicionar ")).firstMatch
            if outro.waitForExistence(timeout: 3) { outro.tap() }
        }
        capturar("05-etiquetar-lista")
        let revisar = app.buttons["Revisar e imprimir"]
        if revisar.waitForExistence(timeout: 5) {
            revisar.tap()
            capturar("06-etiquetar-revisao")
            let configurar = app.buttons.matching(NSPredicate(format: "label IN %@", ["Configurar impressora térmica", "Trocar impressora"])).firstMatch
            if configurar.waitForExistence(timeout: 3) {
                revelar(configurar, em: app)
                configurar.tap()
                RunLoop.current.run(until: Date().addingTimeInterval(1))
                capturar("07-impressoras")
                app.swipeUp()
                capturar("08-impressoras-rolado")
            }
        }

        aba("Validades", em: app).tap()
        RunLoop.current.run(until: Date().addingTimeInterval(1))
        capturar("09-validades")
        let selecionar = app.buttons["validades.selecionar"]
        if selecionar.waitForExistence(timeout: 5) {
            selecionar.tap()
            let lote = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Selecionar o lote ")).firstMatch
            if lote.waitForExistence(timeout: 5) { lote.tap() }
            capturar("10-validades-reimpressao")
            selecionar.tap()
        }
        let primeiraLinha = app.scrollViews.buttons.matching(NSPredicate(format: "label CONTAINS %@", "L-")).firstMatch
        if primeiraLinha.waitForExistence(timeout: 3) {
            primeiraLinha.tap()
            RunLoop.current.run(until: Date().addingTimeInterval(1))
            capturar("11-rastreio")
        }

        aba("Temperaturas", em: app).tap()
        RunLoop.current.run(until: Date().addingTimeInterval(1))
        capturar("12-temperaturas")
        // A demonstração das capturas entra como equipe da cozinha: Visitas
        // não é aba dela, então a captura segue pela tela Mais.
        aba("Mais", em: app).tap()
        RunLoop.current.run(until: Date().addingTimeInterval(1))
        capturar("13-mais")

        // Dois toques na aba voltam a pilha da Produção (estava em Impressoras) à raiz.
        aba("Produção", em: app).tap()
        aba("Produção", em: app).tap()
        let passoAPasso = app.buttons["etiquetar.passoAPasso"]
        if passoAPasso.waitForExistence(timeout: 5) {
            revelar(passoAPasso, em: app)
            passoAPasso.tap()
            RunLoop.current.run(until: Date().addingTimeInterval(1))
            capturar("14-registrar-lote")
        }
    }

    /// A barra muda com o perfil: a responsável técnica navega por agenda,
    /// visitas e ações; trocada para a equipe da cozinha na demonstração, a
    /// barra volta a produção, validades e temperaturas, e o plano de ação e as
    /// ocorrências ficam em Mais.
    func testTrocaDePerfilMudaAsAbasEMaisAbrePlanoEOcorrencias() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["SANIFLOW_UI_RESET_SESSION"] = "1"
        app.launch()
        let demo = app.buttons["login.demo"]
        XCTAssertTrue(demo.waitForExistence(timeout: 10))
        revelar(demo, em: app)
        demo.tap()
        try escolherUnidade("unidade-vila-nova", em: app)

        let acoes = aba("Ações", em: app)
        XCTAssertTrue(acoes.waitForExistence(timeout: 10))
        XCTAssertTrue(aba("Agenda", em: app).exists)
        XCTAssertFalse(aba("Produção", em: app).exists)
        acoes.tap()
        XCTAssertTrue(app.staticTexts["Ações corretivas"].waitForExistence(timeout: 10))

        aba("Mais", em: app).tap()
        // Minha conta fica no fim da tela Mais, numa lista preguiçosa: a linha só
        // existe depois de rolar até ela.
        XCTAssertTrue(app.buttons["mais.planoDeAcao"].waitForExistence(timeout: 10))
        let conta = app.buttons["mais.minhaConta"]
        for _ in 0..<8 where !(conta.exists && conta.isHittable) { app.swipeUp() }
        revelar(conta, em: app)
        conta.tap()
        let cozinha = app.buttons["conta.demo.equipeCozinha"]
        XCTAssertTrue(cozinha.waitForExistence(timeout: 10))
        revelar(cozinha, em: app)
        cozinha.tap()
        try escolherUnidade("unidade-vila-nova", em: app)

        let producao = aba("Produção", em: app)
        XCTAssertTrue(producao.waitForExistence(timeout: 10))
        XCTAssertFalse(aba("Ações", em: app).exists)
        XCTAssertFalse(aba("Visitas", em: app).exists)

        aba("Mais", em: app).tap()
        let plano = app.buttons["mais.planoDeAcao"]
        XCTAssertTrue(plano.waitForExistence(timeout: 10))
        revelar(plano, em: app)
        plano.tap()
        XCTAssertTrue(app.staticTexts["Ações corretivas"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["plano.filtro.atrasadas"].exists)
        app.navigationBars.buttons.firstMatch.tap()

        let ocorrencias = app.buttons["mais.ocorrencias"]
        XCTAssertTrue(ocorrencias.waitForExistence(timeout: 10))
        revelar(ocorrencias, em: app)
        ocorrencias.tap()
        XCTAssertTrue(app.staticTexts["Ocorrências"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["ocorrencias.registrar"].waitForExistence(timeout: 5))
    }

    private func abrirPassoAPasso(em app: XCUIApplication) throws {
        let passoAPasso = app.buttons["etiquetar.passoAPasso"]
        guard passoAPasso.waitForExistence(timeout: 10) else {
            registrarDiagnostico(em: app, etapa: "etiquetar-sem-passo-a-passo")
            throw FalhaDoFluxo.elementoIndisponivel
        }
        revelar(passoAPasso, em: app)
        passoAPasso.tap()
    }

    private func escolherUnidade(_ id: String, em app: XCUIApplication) throws {
        let unidade = app.buttons["unit.choice.\(id)"]
        if !unidade.waitForExistence(timeout: 10) {
            // O preparo tem um botão só antes da caixa do sistema (5.1.1(iv)):
            // "Continuar" abre a caixa, o teste recusa, e o preparo oferece seguir sem os avisos.
            let continuar = app.buttons["preparo.continuar"]
            if continuar.exists {
                revelar(continuar, em: app)
                continuar.tap()
                let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
                let recusar = springboard.buttons.matching(
                    NSPredicate(format: "label IN %@", ["Don’t Allow", "Don't Allow", "Não Permitir", "Não permitir"])
                ).firstMatch
                if recusar.waitForExistence(timeout: 5) { recusar.tap() }
            }
            let pular = ["Seguir sem os avisos", "Começar"]
                .map { app.buttons[$0] }.first { $0.waitForExistence(timeout: 5) }
            let botao = try XCTUnwrap(pular, "O preparo deve permitir seguir sem notificação.")
            revelar(botao, em: app)
            botao.tap()
        }
        guard unidade.waitForExistence(timeout: 10) else {
            registrarDiagnostico(em: app, etapa: "unidade-ausente")
            throw FalhaDoFluxo.elementoIndisponivel
        }
        // A troca do banco e da tela após login é assíncrona. Existir na
        // hierarquia não garante que a nova lista já possa receber o toque.
        // Num runner lento a folha de salvar senha pode surgir depois da
        // espera inicial e cobrir a lista: ela é dispensada quando aparecer.
        let limite = Date().addingTimeInterval(20)
        while !unidade.isHittable && Date() < limite {
            if salvarSenha(em: app).exists {
                try dispensarSalvarSenha(em: app)
            } else {
                RunLoop.current.run(until: Date().addingTimeInterval(0.5))
            }
        }
        guard unidade.isHittable else {
            registrarDiagnostico(em: app, etapa: "unidade-sem-toque")
            XCTFail("A unidade está presente, mas não aceita toque após a entrada.")
            throw FalhaDoFluxo.elementoIndisponivel
        }
        unidade.tap()
    }

    private func salvarSenha(em app: XCUIApplication) -> XCUIElement {
        app.sheets.matching(
            NSPredicate(format: "label IN %@", ["Save Password?", "Salvar senha?", "Salvar Senha?"])
        ).firstMatch
    }

    private func dispensarSalvarSenha(em app: XCUIApplication) throws {
        let agoraNao = salvarSenha(em: app).buttons.matching(
            NSPredicate(format: "label IN %@", ["Not Now", "Agora não", "Agora Não"])
        ).firstMatch
        guard agoraNao.waitForExistence(timeout: 5), agoraNao.isHittable else {
            registrarDiagnostico(em: app, etapa: "salvar-senha")
            XCTFail("O diálogo de salvar senha deve permitir seguir com Not Now.")
            throw FalhaDoFluxo.elementoIndisponivel
        }
        agoraNao.tap()
    }

    /// A aba pelo nome. No iPhone ela fica na barra de abas embaixo; no iPad
    /// (iPadOS 18 em diante) a barra flutua no topo e não é exposta como
    /// TabBar, então o botão é procurado pelo rótulo, e o primeiro é o da barra.
    private func aba(_ nome: String, em app: XCUIApplication) -> XCUIElement {
        if UIDevice.current.userInterfaceIdiom == .pad {
            return app.buttons.matching(NSPredicate(format: "label == %@", nome)).firstMatch
        }
        return app.tabBars.buttons[nome]
    }

    /// Depois do login com senha o iOS oferece guardar a senha numa folha do
    /// sistema, às vezes vários segundos depois e já por cima da Produção. O
    /// teste não é sobre isso: dispensa a folha onde ela aparecer.
    private func dispensarAvisoDeSenha(em app: XCUIApplication) {
        // Na máquina do CI a folha pode chegar depois dos 5 s que o login espera.
        guard salvarSenha(em: app).exists else { return }
        try? dispensarSalvarSenha(em: app)
    }

    private func revelar(_ elemento: XCUIElement, em app: XCUIApplication) {
        dispensarAvisoDeSenha(em: app)
        for _ in 0..<5 {
            if elemento.isHittable { return }
            app.swipeUp()
        }
        XCTAssertTrue(elemento.isHittable)
    }

    private enum FalhaDoFluxo: Error { case elementoIndisponivel }

    private func registrarDiagnostico(em app: XCUIApplication, etapa: String) {
        let hierarquia = app.debugDescription
        print("Saniflow UI diagnóstico [\(etapa)]:\n\(hierarquia)")
        let texto = XCTAttachment(string: hierarquia)
        texto.name = etapa + "-hierarquia"
        texto.lifetime = .keepAlways
        add(texto)
        let imagem = XCTAttachment(screenshot: app.screenshot())
        imagem.name = etapa + "-tela"
        imagem.lifetime = .keepAlways
        add(imagem)
    }
}
