import Foundation

/// Categorias de produto (proposta aprovada em 04/11/2026): as de partida, na
/// ordem em que aparecem, e as que cada cozinha criou, em ordem alfabética.
/// Espelha `CategoriasDeProduto.kt` e a lista do portal (`CATEGORIAS_PADRAO`).
public enum CategoriasDeProduto {
    public static let padrao: [String] = [
        "Molhos", "Carnes", "Aves", "Peixes", "Guarnições", "Sopas", "Bases e caldos", "Panificação", "Sobremesas"
    ]

    /// As de partida e, depois, as que a unidade já usa (sem repetir e sem vazio).
    public static func sugeridas(_ existentes: [String]) -> [String] {
        var vistas = Set<String>()
        let proprias = existentes
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty && !padrao.contains($0) && vistas.insert($0).inserted }
            .sorted { $0.compare($1, locale: Locale(identifier: "pt_BR")) == .orderedAscending }
        return padrao + proprias
    }
}
