import Foundation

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
