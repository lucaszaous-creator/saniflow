import Foundation
import SwiftUI

/// A API local é o ambiente desta fase. O endereço pode ser alterado no build
/// por SANIFLOW_API_URL e, em Debug, na variável de ambiente do scheme.
struct ConfiguracaoDeServidor {
    static let local = URL(string: "http://localhost:8080")!

    static var atual: ConfiguracaoDeServidor {
        let configurado = Bundle.main.object(forInfoDictionaryKey: "SaniflowAPIURL") as? String
        #if DEBUG
        let valor = ProcessInfo.processInfo.environment["SANIFLOW_API_URL"] ?? configurado
        #else
        let valor = configurado
        #endif
        return ConfiguracaoDeServidor(valor: valor ?? local.absoluteString)
    }

    let url: URL?
    let valor: String

    init(valor: String) {
        self.valor = valor.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let partes = URLComponents(string: self.valor),
              ["http", "https"].contains(partes.scheme?.lowercased() ?? ""),
              let host = partes.host, !host.isEmpty,
              partes.user == nil, partes.password == nil,
              partes.query == nil, partes.fragment == nil,
              partes.path.isEmpty || partes.path == "/",
              partes.port.map({ (1...65535).contains($0) }) ?? true
        else { url = nil; return }
        url = partes.url
    }
}

/// Páginas públicas do site que o app abre: a política de privacidade precisa
/// estar a um toque de dentro do aplicativo (App Review 5.1.1(i)).
enum PaginasDoSite {
    static var base: URL {
        let configurado = Bundle.main.object(forInfoDictionaryKey: "SaniflowSiteURL") as? String
        return configurado.flatMap { URL(string: $0.trimmingCharacters(in: .whitespacesAndNewlines)) }
            ?? URL(string: "https://bopra.com.br")!
    }
    static var privacidade: URL { base.appendingPathComponent("privacidade.html") }
    static var termos: URL { base.appendingPathComponent("termos.html") }
    /// Formulário do site em que a empresa pede a avaliação de 14 dias ou uma
    /// conversa (a equipe Bopra cria o espaço da organização).
    static var pedidoDeConta: URL { formularioDeContato(base: base) }
    /// O site como a pessoa o escreveria, sem esquema.
    static var siteParaLer: String { base.host() ?? base.absoluteString }

    static func formularioDeContato(base: URL) -> URL {
        guard var partes = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return base }
        if partes.path.isEmpty { partes.path = "/" }
        partes.fragment = "contato"
        return partes.url ?? base
    }
}

/// Os dois links legais lado a lado, na entrada e na tela inicial.
struct LinksLegais: View {
    @Environment(\.cores) private var cores

    var body: some View {
        HStack(spacing: Medidas.espaco) {
            Link("Política de privacidade", destination: PaginasDoSite.privacidade)
            Link("Termos de uso", destination: PaginasDoSite.termos)
        }
        .font(Tipografia.miudo)
        .foregroundStyle(cores.acento)
        .frame(minHeight: 44)
    }
}
