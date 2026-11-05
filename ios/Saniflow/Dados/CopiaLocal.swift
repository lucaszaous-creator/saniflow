import CryptoKit
import Foundation
import SaniflowKit

/// Última resposta do servidor guardada no aparelho, por conta.
///
/// Espelha `FornecedoresLocal` e `ManutencaoLocal` do Android: o que a tela lê
/// direto da rede (manutenção, fornecedores) também precisa abrir na câmara fria
/// e no recebimento, sem sinal. Fica fora do banco SwiftData de propósito — é
/// cópia de leitura, não registro de campo, e não entra na fila de envio.
///
/// O nome do arquivo é o hash do escopo do banco (`BancoLocal.escopo`), então
/// cada conta, e a demonstração, tem a sua cópia; trocar de conta não mostra a
/// lista de outra pessoa.
struct CopiaLocal<Dados: Codable & Sendable>: Sendable {

    struct Copia: Codable, Sendable {
        let atualizadaEm: Date
        let dados: Dados
    }

    let area: String
    let escopo: String
    var raiz: URL = URL.applicationSupportDirectory

    var arquivo: URL {
        let nome = SHA256.hash(data: Data(escopo.utf8)).map { String(format: "%02x", $0) }.joined().prefix(32)
        return raiz.appending(path: "\(area)/\(nome).json")
    }

    func ler() -> Copia? {
        guard let dados = try? Data(contentsOf: arquivo) else { return nil }
        return try? Self.decodificador.decode(Copia.self, from: dados)
    }

    @discardableResult
    func guardar(_ dados: Dados, em agora: Date = .now) throws -> Copia {
        let copia = Copia(atualizadaEm: agora, dados: dados)
        try FileManager.default.createDirectory(at: arquivo.deletingLastPathComponent(), withIntermediateDirectories: true)
        #if os(iOS)
        try Self.codificador.encode(copia).write(to: arquivo, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
        try Self.codificador.encode(copia).write(to: arquivo, options: [.atomic])
        #endif
        return copia
    }

    private static var codificador: JSONEncoder {
        let c = JSONEncoder(); c.dateEncodingStrategy = .millisecondsSince1970; return c
    }

    private static var decodificador: JSONDecoder {
        let d = JSONDecoder(); d.dateDecodingStrategy = .millisecondsSince1970; return d
    }
}

extension CopiaLocal.Copia {
    /// `05/11/2026 às 14:30`, como no Android.
    var rotuloDaAtualizacao: String {
        let formato = DateFormatter()
        formato.locale = Locale(identifier: "pt_BR")
        formato.timeZone = Calendar.brasileiro.timeZone
        formato.dateFormat = "dd/MM/yyyy 'às' HH:mm"
        return formato.string(from: atualizadaEm)
    }
}

/// As cópias que as telas de gestão usam, com o nome de pasta de cada uma.
enum CopiasDeGestao {
    static func manutencao(escopo: String) -> CopiaLocal<ManutencaoRemota> { CopiaLocal(area: "manutencao", escopo: escopo) }
    static func fornecedores(escopo: String) -> CopiaLocal<[Fornecedor]> { CopiaLocal(area: "fornecedores", escopo: escopo) }
    static func mural(escopo: String) -> CopiaLocal<MuralRemoto> { CopiaLocal(area: "mural", escopo: escopo) }
    static func treinamentos(escopo: String) -> CopiaLocal<TreinamentosNoAparelho> { CopiaLocal(area: "treinamentos", escopo: escopo) }
}

/// A última situação dos treinamentos recebida do servidor e as tentativas que
/// ainda não subiram, por conta. Espelha `TreinamentosLocal.kt`: arquivo próprio,
/// fora do banco e da fila de sincronização — a nota quem dá é o servidor.
struct TreinamentosNoAparelho: Codable, Sendable, Equatable {
    var ultima: MeusTreinamentos?
    var atualizadaEm: Date?
    var pendentes: [TentativaPendente]

    init(ultima: MeusTreinamentos? = nil, atualizadaEm: Date? = nil, pendentes: [TentativaPendente] = []) {
        self.ultima = ultima; self.atualizadaEm = atualizadaEm; self.pendentes = pendentes
    }

    func comPendente(_ tentativa: TentativaPendente) -> TreinamentosNoAparelho {
        var novo = self
        novo.pendentes = pendentes.filter { $0.id != tentativa.id } + [tentativa]
        return novo
    }

    func semPendente(_ id: String) -> TreinamentosNoAparelho {
        var novo = self
        novo.pendentes = pendentes.filter { $0.id != id }
        return novo
    }
}

extension CopiaLocal where Dados == TreinamentosNoAparelho {
    /// O que está guardado, ou o estado vazio.
    func estado() -> TreinamentosNoAparelho { ler()?.dados ?? TreinamentosNoAparelho() }
}
