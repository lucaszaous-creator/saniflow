import Foundation
import XCTest

/// Lê as tabelas de casos que o núcleo Kotlin, a API e o portal conferem
/// (`core/src/test/resources/*-casos.json`).
///
/// Lidas do repositório, e não copiadas para o pacote: uma cópia divergiria da
/// tabela na primeira revisão de regra, e o espelho deixaria de provar alguma
/// coisa. O `swift test` roda dentro do repositório, no CI e na máquina.
enum CasosCompartilhados {
    static func ler(_ nome: String, arquivo: StaticString = #filePath) throws -> [String: Any] {
        let raiz = URL(fileURLWithPath: "\(arquivo)")
            .deletingLastPathComponent() // SaniflowKitTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // SaniflowKit
            .deletingLastPathComponent() // ios
            .deletingLastPathComponent() // raiz do repositório
        let url = raiz.appending(path: "core/src/test/resources/\(nome)")
        let dados = try Data(contentsOf: url)
        return try XCTUnwrap(JSONSerialization.jsonObject(with: dados) as? [String: Any], "\(nome) não é um objeto JSON")
    }
}

extension Dictionary where Key == String, Value == Any {
    func texto(_ chave: String) -> String { self[chave] as? String ?? "" }
    func textoOuNulo(_ chave: String) -> String? { self[chave] as? String }
    func textos(_ chave: String) -> [String] { self[chave] as? [String] ?? [] }
    func objetos(_ chave: String) -> [[String: Any]] { self[chave] as? [[String: Any]] ?? [] }
    func objeto(_ chave: String) -> [String: Any] { self[chave] as? [String: Any] ?? [:] }
    func numero(_ chave: String) -> Double { (self[chave] as? NSNumber)?.doubleValue ?? 0 }
    func logico(_ chave: String) -> Bool { (self[chave] as? NSNumber)?.boolValue ?? false }
}
