import SwiftData
import SwiftUI
import SaniflowKit

/// Ponto de entrada do aplicativo.
///
/// Uma cena só. Três origens externas podem abrir uma tela específica: o QR da
/// etiqueta, a Live Activity e o widget. Todas chegam como URL e são convertidas
/// em rota antes de a interface assumir.
@main
struct SaniflowApp: App {

    @State private var sessao = Sessao()
    @State private var rota = Rota()

    /// Contêiner do SwiftData.
    ///
    /// Sem migração destrutiva. A opção existe e é tentadora, mas aqui ela
    /// significaria apagar registro de campo que ainda não subiu — etiqueta
    /// emitida, foto de não conformidade, medição de câmara. Migração quebrada tem
    /// que falhar alto, na atualização, e não sumir com evidência sanitária em
    /// silêncio.
    private let contêiner: ModelContainer = {
        let esquema = Schema([
            UnidadeLocal.self, ProfissionalLocal.self, ProdutoLocal.self, EquipamentoLocal.self,
            LoteLocal.self, MovimentoLocal.self, MedicaoLocal.self, ResfriamentoLocal.self,
            RoteiroLocal.self, VisitaLocal.self, RespostaLocal.self, NaoConformidadeLocal.self,
            DocumentoLocal.self, CompromissoLocal.self, InsumoLocal.self, FichaLocal.self,
            ImpressoraLocal.self, TrabalhoDeImpressaoLocal.self,
            AlteracaoPendenteLocal.self, EventoDeTrilhaLocal.self, FaixaDeSequencialLocal.self
        ])

        /*
         O banco fica no grupo compartilhado para que a extensão possa ler o que
         precisar sem duplicar dado.

         O grupo é verificado antes de ser pedido. Sem a verificação, um perfil
         de provisionamento sem o App Group derruba o aplicativo na abertura —
         e derrubava mesmo: é o que acontecia ao rodar sem assinatura. Cair para
         o domínio privado custa o widget, que passa a mostrar o último resumo
         publicado; matar o aplicativo custa a vistoria inteira.

         A verificação é do contêiner, não do banco. Se o grupo existe e mesmo
         assim a abertura falha, o problema é migração, e aí o erro precisa ser
         alto: apagar e recriar o banco significaria perder etiqueta emitida,
         foto de não conformidade e medição de câmara que ainda não subiram.
         */
        let grupoDisponivel = FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: Sessao.grupo) != nil

        let configuracao =
            grupoDisponivel
            ? ModelConfiguration(
                schema: esquema,
                groupContainer: .identifier(Sessao.grupo),
                cloudKitDatabase: .none
            )
            : ModelConfiguration(schema: esquema, cloudKitDatabase: .none)

        do {
            return try ModelContainer(for: esquema, configurations: configuracao)
        } catch {
            fatalError("Não foi possível abrir o banco local: \(error)")
        }
    }()

    var body: some Scene {
        WindowGroup {
            TelaRaiz()
                .environment(sessao)
                .environment(rota)
                .temaSaniflow()
                .modelContainer(contêiner)
                .onOpenURL { rota.abrir($0) }
                .task { await preparar() }
        }
    }

    /// Preparação da abertura.
    ///
    /// Planta os dados de demonstração na primeira execução, entra com o perfil
    /// semeado enquanto a autenticação de produção não existe, publica o resumo
    /// para o widget e encerra Live Activities órfãs — as que ficaram de pé porque
    /// o aplicativo morreu no meio de um processo.
    @MainActor
    private func preparar() async {
        let repositorio = Repositorio(contexto: contêiner.mainContext)

        if !sessao.dadosDeDemonstracao {
            Semente.plantar(em: contêiner.mainContext)
            sessao.marcarDadosDeDemonstracao()
        }

        if !sessao.autenticado || !sessao.temUnidade {
            sessao.entrar(
                profissionalId: Semente.profissional,
                nome: "Ana Paula Ribeiro",
                registroProfissional: "CRN-3 12345",
                perfil: .responsavelTecnica
            )
            sessao.escolherUnidade(Semente.unidade, nome: "Vila Nova")
        }

        publicarResumoParaWidget(repositorio: repositorio)

        await GerenteDeAtividades.compartilhado.encerrarOrfas(
            resfriamentosAtivos: repositorio.todosResfriamentosAtivos().map(\.id),
            trabalhosAtivos: repositorio
                .buscarModelos(TrabalhoDeImpressaoLocal.self, onde: #Predicate { $0.concluidoEm == nil })
                .map { Id($0.identificador) }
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
        case impressao(Id)
        case checklist(Id)
        case validades
        case agenda
    }

    var aba: Aba = .inicio
    var pilha: [Destino] = []

    enum Aba: Hashable { case inicio, etiquetar, validades, temperaturas, visitas }

    func abrir(_ url: URL) {
        guard let destino = destino(de: url) else { return }

        switch destino {
        case .validades:
            aba = .validades
            pilha = []
        case .agenda:
            aba = .inicio
            pilha = [.agenda]
        case .rastreio:
            aba = .validades
            pilha = [destino]
        case .resfriamento:
            aba = .temperaturas
            pilha = [destino]
        case .impressao:
            aba = .etiquetar
            pilha = [destino]
        case .checklist:
            aba = .visitas
            pilha = [destino]
        }
    }

    private func destino(de url: URL) -> Destino? {
        let componentes = url.pathComponents.filter { $0 != "/" }

        if url.scheme == "https", url.host() == "app.saniflow.com.br",
           componentes.first == "l", let identificador = componentes.dropFirst().first {
            return .rastreio(Id(identificador))
        }

        guard url.scheme == "saniflow" else { return nil }
        let alvo = url.host() ?? componentes.first
        let argumento = url.host() != nil ? componentes.first : componentes.dropFirst().first

        switch alvo {
        case "rastreio": return argumento.map { .rastreio(Id($0)) }
        case "resfriamento": return argumento.map { .resfriamento(Id($0)) }
        case "impressao": return argumento.map { .impressao(Id($0)) }
        case "checklist": return argumento.map { .checklist(Id($0)) }
        case "validades": return .validades
        case "agenda": return .agenda
        default: return nil
        }
    }
}
