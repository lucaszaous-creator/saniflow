import CryptoKit
import Foundation
import Observation
import SwiftData
import SaniflowKit

/// Cada conta tem seu próprio arquivo. A fila offline permanece no arquivo da autoria.
@Observable
@MainActor
final class BancoLocal {
    private(set) var contêiner: ModelContainer
    private(set) var escopo: String
    private let pasta: URL?

    static let esquema = Schema([
        UnidadeLocal.self, ProfissionalLocal.self, ProdutoLocal.self, EquipamentoLocal.self,
        LoteLocal.self, MovimentoLocal.self, MedicaoLocal.self, ResfriamentoLocal.self,
        RoteiroLocal.self, VisitaLocal.self, RespostaLocal.self, NaoConformidadeLocal.self,
        DocumentoLocal.self, CompromissoLocal.self, InsumoLocal.self, FichaLocal.self,
        ImpressoraLocal.self, TrabalhoDeImpressaoLocal.self, AlteracaoPendenteLocal.self,
        EventoDeTrilhaLocal.self, FaixaDeSequencialLocal.self, VersaoDeRegistroLocal.self, AnexoLocal.self,
        OcorrenciaLocal.self
    ])

    init(sessao: Sessao, pasta: URL? = nil) {
        self.pasta = pasta
        let credencial = Cofre().ler()
        let inicial: String
        if sessao.emDemonstracao {
            inicial = "demonstracao"
        } else if let id = sessao.profissionalId?.valor, credencial?.profissionalId == id {
            inicial = Self.escopo(daConta: id)
        } else {
            sessao.sair()
            inicial = "sem-sessao"
        }
        escopo = inicial
        do { contêiner = try Self.abrir(escopo: inicial, pasta: pasta) }
        catch { fatalError("Não foi possível abrir o banco desta conta.") }
    }

    static func escopo(daConta id: String) -> String {
        "conta-" + SHA256.hash(data: Data(id.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    func ativarConta(_ id: String) throws { try trocar(para: Self.escopo(daConta: id)) }
    func ativarDemonstracao() throws {
        try trocar(para: "demonstracao")
        if try contêiner.mainContext.fetchCount(FetchDescriptor<UnidadeLocal>()) == 0 {
            Semente.plantar(em: contêiner.mainContext)
        }
    }
    func fecharSessao() throws { try trocar(para: "sem-sessao") }

    private func trocar(para novo: String) throws {
        guard novo != escopo else { return }
        try contêiner.mainContext.save()
        let aberto = try Self.abrir(escopo: novo, pasta: pasta)
        contêiner = aberto
        escopo = novo
    }

    static func abrir(escopo: String, pasta: URL? = nil) throws -> ModelContainer {
        if escopo == "sem-sessao" {
            return try ModelContainer(for: esquema, configurations:
                ModelConfiguration(schema: esquema, isStoredInMemoryOnly: true, cloudKitDatabase: .none))
        }
        let raiz = pasta ?? URL.applicationSupportDirectory.appending(path: "contas", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: raiz, withIntermediateDirectories: true)
        let url = raiz.appending(path: "\(escopo).store")
        let configuracao = ModelConfiguration(schema: esquema, url: url, cloudKitDatabase: .none)
        let container = try ModelContainer(for: esquema, configurations: configuracao)
        if escopo.hasPrefix("conta-") { try NormalizacaoDeIdsLegados.aplicar(container.mainContext) }
        return container
    }
}
