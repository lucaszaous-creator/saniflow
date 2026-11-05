import SwiftData
import SwiftUI
import SaniflowKit

/// Ponto de entrada do aplicativo.
///
/// Uma cena só. Três origens externas podem abrir uma tela específica: o QR da
/// etiqueta, a Live Activity e o widget. Todas chegam como URL e são convertidas
/// em rota antes de a interface assumir.
@main
@MainActor
struct SaniflowApp: App {

    @State private var sessao = Sessao()
    @State private var rota = Rota()

    @State private var banco: BancoLocal
    @Environment(\.scenePhase) private var fase

    init() {
        let sessao = Sessao()
        #if DEBUG
        // O teste de interface reinicia a sessão, preservando todos os bancos.
        if ProcessInfo.processInfo.environment["SANIFLOW_UI_RESET_SESSION"] == "1" {
            Cofre().limpar()
            sessao.sair()
        }
        #endif
        _sessao = State(initialValue: sessao)
        let banco = BancoLocal(sessao: sessao)
        _banco = State(initialValue: banco)
        Sincronizacao.registrar {
            Sincronizacao(repositorio: Repositorio(contexto: banco.contêiner.mainContext), sessao: sessao)
        }
    }

    var body: some Scene {
        WindowGroup {
            PortaoDeAcesso()
                .environment(sessao)
                .environment(rota)
                .environment(banco)
                .temaSaniflow()
                .modelContainer(banco.contêiner)
                .id(banco.escopo)
                .onOpenURL { rota.abrir($0) }
                .task(id: banco.escopo) { await preparar() }
                .task(id: fase) {
                    guard fase == .active else { return }
                    while !Task.isCancelled {
                        let sync = Sincronizacao(repositorio: Repositorio(contexto: banco.contêiner.mainContext), sessao: sessao)
                        await sync.enviarPendentes()
                        if sessao.autenticado, !sessao.emDemonstracao { sync.agendar() }
                        do { try await Task.sleep(for: .seconds(30)) } catch { return }
                    }
                }
                .onChange(of: banco.escopo) { rota.reiniciar() }
                .onChange(of: sessao.unidadeAtual) { rota.reiniciar() }
        }
    }

    /// Preparação da abertura.
    ///
    /// Publica o resumo desta conta e encerra atividades órfãs.
    @MainActor
    private func preparar() async {
        let repositorio = Repositorio(contexto: banco.contêiner.mainContext)

        publicarResumoParaWidget(repositorio: repositorio)

        await GerenteDeAtividades.compartilhado.encerrarOrfas(
            resfriamentosAtivos: repositorio.todosResfriamentosAtivos().map(\.id),
            trabalhosAtivos: []
        )
    }

    @MainActor
    private func publicarResumoParaWidget(repositorio: Repositorio) {
        guard let unidade = sessao.unidadeAtual else { return }

        let agora = Date.now
        let resumo = repositorio.resumo(daUnidade: unidade, nome: sessao.nomeDaUnidadeAtual, agora: agora)

        let proxima = sessao.profissionalId.flatMap { profissional in
            repositorio.compromissos(
                doProfissional: profissional,
                entre: agora,
                e: Calendar.brasileiro.date(byAdding: .day, value: 14, to: agora) ?? agora
            ).first { $0.situacao != .cancelada && $0.situacao != .concluida }
        }

        let vencemHoje = repositorio.lotesAtivos(daUnidade: unidade).filter {
            Calendar.brasileiro.isDate($0.validade.venceEm, inSameDayAs: agora)
        }.count

        ResumoParaWidget.publicar(
            ResumoParaWidget(
                nomeDaUnidade: sessao.nomeDaUnidadeAtual,
                vencemHoje: vencemHoje,
                criticas: resumo.criticas,
                proximaVisitaEm: proxima?.quando,
                proximaVisitaUnidade: proxima?.nomeDaUnidade,
                atualizadoEm: agora
            )
        )
    }
}

/// Rota aberta por origem externa.
///
/// O QR da etiqueta é uma URL `https://app.saniflow.com.br/l/<id>`: funciona no
/// navegador de quem não tem o aplicativo e abre direto no rastreio de quem tem.
/// A Live Activity e o widget usam o esquema `saniflow://`.
///
/// As abas mudam com o perfil, como `Rotas.abasDe` no Android. Uma tela que pede
/// uma área sem aba no perfil atual (a cozinha não tem «Visitas», a responsável
/// técnica não tem «Validades») abre essa área empilhada sobre «Mais», em vez de
/// selecionar uma aba que não existe.
@Observable
@MainActor
final class Rota {

    enum Destino: Hashable {
        case rastreio(Id)
        case resfriamento(Id)
        case checklist(Id)
        case validades
        case agenda
        case documentos
        // Áreas que são aba num perfil e ficam em «Mais» no outro.
        case producao
        case temperaturas
        case visitas
        // Telas da responsável técnica e da nutricionista.
        case planoDeAcao(soAtrasadas: Bool)
        case ocorrencias
        case modelos
        case modelo(Id)
        case editorDeModelo(EdicaoDeModelo)
        case minhaConta
    }

    /// Como o editor de modelo abre: `novo`, ou a partir de um modelo existente.
    enum EdicaoDeModelo: Hashable {
        case novo
        case editar(Id)
        case novaVersao(Id)
        case duplicar(Id)
    }

    enum Aba: Hashable { case inicio, producao, validades, temperaturas, visitas, agenda, acoes, mais }

    private var abaEscolhida: Aba = .inicio
    private var pilhas: [Aba: [Destino]] = [:]
    /// Abas do perfil atual. `nil` antes de a barra aparecer: todas valem.
    private(set) var abasVisiveis: [Aba]?

    /// A aba selecionada. Pedir uma aba que o perfil não tem abre a área em «Mais».
    var aba: Aba {
        get { abaEscolhida }
        set {
            guard let abasVisiveis, !abasVisiveis.contains(newValue), abasVisiveis.contains(.mais),
                  let area = Self.area(da: newValue) else {
                abaEscolhida = newValue
                return
            }
            abaEscolhida = .mais
            pilhas[.mais] = [area]
        }
    }

    var pilha: [Destino] {
        get { pilhas[aba] ?? [] }
        set { pilhas[aba] = newValue }
    }

    func vinculo(da aba: Aba) -> Binding<[Destino]> {
        Binding(get: { self.pilhas[aba] ?? [] }, set: { self.pilhas[aba] = $0 })
    }

    /// A barra do perfil. Um link aberto antes da barra existir, numa área que
    /// este perfil não tem como aba, passa para «Mais» com a pilha que já tinha.
    func definirAbas(_ abas: [Aba]) {
        guard abasVisiveis != abas else { return }
        abasVisiveis = abas
        guard !abas.contains(abaEscolhida) else { return }
        let anterior = abaEscolhida
        let pilhaAnterior = pilhas[anterior] ?? []
        pilhas[anterior] = nil
        if abas.contains(.mais), let area = Self.area(da: anterior) {
            abaEscolhida = .mais
            pilhas[.mais] = pilhaAnterior.isEmpty ? [area] : pilhaAnterior
        } else {
            abaEscolhida = .inicio
        }
    }

    func visivel(_ aba: Aba) -> Bool { abasVisiveis?.contains(aba) ?? true }

    func reiniciar() {
        pilhas = [:]
        abaEscolhida = .inicio
    }

    /// A tela que representa a área quando ela não é aba.
    private static func area(da aba: Aba) -> Destino? {
        switch aba {
        case .producao: .producao
        case .validades: .validades
        case .temperaturas: .temperaturas
        case .visitas: .visitas
        case .agenda: .agenda
        case .acoes: .planoDeAcao(soAtrasadas: false)
        case .inicio, .mais: nil
        }
    }

    func abrir(_ url: URL) {
        guard let destino = destino(de: url) else { return }

        switch destino {
        case .validades:
            aba = .validades
            pilha = visivel(.validades) ? [] : [.validades]
        case .agenda:
            if visivel(.agenda) && abasVisiveis != nil {
                aba = .agenda
                pilha = []
            } else {
                aba = .inicio
                pilha = [.agenda]
            }
        case .documentos:
            aba = .inicio
            pilha = [.documentos]
        case .rastreio:
            aba = .validades
            pilha = [destino]
        case .resfriamento:
            aba = .temperaturas
            pilha = [destino]
        case .checklist:
            aba = .visitas
            pilha = [destino]
        case let .planoDeAcao(soAtrasadas):
            aba = .acoes
            // Na aba «Ações» a raiz já é o plano; o filtro de atrasadas empilha.
            pilha = aba == .acoes ? (soAtrasadas ? [destino] : []) : [destino]
        case .ocorrencias, .modelos, .minhaConta:
            aba = .mais
            pilha = [destino]
        case .producao, .temperaturas, .visitas, .modelo, .editorDeModelo:
            break
        }
    }

    private func destino(de url: URL) -> Destino? {
        let componentes = url.pathComponents.filter { $0 != "/" }

        if url.scheme == "https", ["app.bopra.com.br", "app.saniflow.com.br"].contains(url.host() ?? ""),
           componentes.first == "l", let identificador = componentes.dropFirst().first {
            return .rastreio(Id(identificador))
        }

        guard ["bopra", "saniflow"].contains(url.scheme ?? "") else { return nil }
        let alvo = url.host() ?? componentes.first
        let argumento = url.host() != nil ? componentes.first : componentes.dropFirst().first

        switch alvo {
        case "rastreio": return argumento.map { .rastreio(Id($0)) }
        case "resfriamento": return argumento.map { .resfriamento(Id($0)) }
        case "checklist": return argumento.map { .checklist(Id($0)) }
        case "validades": return .validades
        case "agenda": return .agenda
        case "documentos": return .documentos
        case "plano-de-acao":
            let consulta = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
            return .planoDeAcao(soAtrasadas: consulta.contains { $0.name == "atrasadas" && $0.value == "true" })
        case "ocorrencias": return .ocorrencias
        case "modelos": return .modelos
        case "minha-conta": return .minhaConta
        default: return nil
        }
    }
}
