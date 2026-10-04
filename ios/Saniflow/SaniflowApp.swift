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
    }

    var aba: Aba = .inicio
    private var pilhas: [Aba: [Destino]] = [:]
    var pilha: [Destino] {
        get { pilhas[aba] ?? [] }
        set { pilhas[aba] = newValue }
    }

    enum Aba: Hashable { case inicio, producao, validades, temperaturas, visitas }

    func vinculo(da aba: Aba) -> Binding<[Destino]> {
        Binding(get: { self.pilhas[aba] ?? [] }, set: { self.pilhas[aba] = $0 })
    }

    func reiniciar() {
        pilhas = [:]
        aba = .inicio
    }

    func abrir(_ url: URL) {
        guard let destino = destino(de: url) else { return }

        switch destino {
        case .validades:
            aba = .validades
            pilha = []
        case .agenda:
            aba = .inicio
            pilha = [.agenda]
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
        }
    }

    private func destino(de url: URL) -> Destino? {
        let componentes = url.pathComponents.filter { $0 != "/" }

        if url.scheme == "https", ["app.bopra.example", "app.saniflow.com.br"].contains(url.host() ?? ""),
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
        default: return nil
        }
    }
}
