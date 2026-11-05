import Foundation

/*
 Matriz de alérgenos da unidade (varredura de concorrentes, G11): cada
 preparação vigente × cada grupo de alérgenos da RDC 727/2022, com "Contém",
 "Pode conter" ou nada declarado.

 Espelho de `core/alergenos/MatrizDeAlergenos.kt`, conferido pelos casos de
 `core/src/test/resources/alergenos-casos.json` (os mesmos da API e do portal).

 Ausência de marca não é garantia de ausência: só quer dizer que nenhum insumo
 da ficha declarou aquele alérgeno. Por isso uma ficha com ingrediente sem
 insumo cadastrado (ou sem ingredientes) fica "incompleta" e nunca aparece num
 filtro "sem …".
 */
public enum MatrizDeAlergenos {

    public static let gluten = "GLUTEN"

    public enum Marca: String, Sendable {
        case contem = "CONTEM", podeConter = "PODE_CONTER", nada = "NADA"

        public var rotulo: String {
            switch self {
            case .contem: "Contém"
            case .podeConter: "Pode conter"
            case .nada: "—"
            }
        }
    }

    public struct Grupo: Hashable, Sendable {
        public let codigo: String
        public let rotulo: String
        public init(codigo: String, rotulo: String) { self.codigo = codigo; self.rotulo = rotulo }
    }

    /// O código do Kotlin e da API: `castanhaDeCaju` vira `CASTANHA_DE_CAJU`.
    public static func codigo(_ alergenico: Alergenico) -> String {
        alergenico.rawValue.replacingOccurrences(of: "([a-z0-9])([A-Z])", with: "$1_$2", options: .regularExpression).uppercased()
    }

    /// Glúten primeiro, depois os grupos na ordem do anexo da RDC 727/2022.
    public static let grupos: [Grupo] = [Grupo(codigo: gluten, rotulo: "Glúten")] + Alergenico.allCases.map {
        Grupo(codigo: codigo($0), rotulo: $0.rotulo.prefix(1).uppercased() + $0.rotulo.dropFirst())
    }

    public struct Ficha: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let versao: Int
        public let substituiVersao: String?
        public let arquivada: Bool
        /// Um por ingrediente; nulo ou vazio quando o ingrediente não aponta para insumo.
        public let insumoIds: [String?]

        public init(id: String, nome: String, versao: Int = 1, substituiVersao: String? = nil,
                    arquivada: Bool = false, insumoIds: [String?] = []) {
            self.id = id; self.nome = nome; self.versao = versao; self.substituiVersao = substituiVersao
            self.arquivada = arquivada; self.insumoIds = insumoIds
        }
    }

    public struct Insumo: Hashable, Sendable {
        public let id: String
        public let alergenicos: [String]
        public let podeConter: [String]

        public init(id: String, alergenicos: [String] = [], podeConter: [String] = []) {
            self.id = id; self.alergenicos = alergenicos; self.podeConter = podeConter
        }
    }

    public struct Linha: Hashable, Sendable, Identifiable {
        public let nome: String
        public let versao: Int
        /// Códigos na ordem dos grupos, com GLUTEN quando há cereal com glúten.
        public let contem: [String]
        /// Códigos que só aparecem como "pode conter" (nunca repetem `contem`).
        public let podeConter: [String]
        public let incompleta: Bool
        public var id: String { "\(nome)#\(versao)" }

        public func marca(_ grupo: String) -> Marca {
            if contem.contains(grupo) { return .contem }
            if podeConter.contains(grupo) { return .podeConter }
            return .nada
        }
    }

    public struct Matriz: Hashable, Sendable {
        public let grupos: [Grupo]
        public let linhas: [Linha]

        /// Grupos marcados em pelo menos uma preparação, na ordem da matriz.
        public var gruposComOcorrencia: [String] {
            grupos.map(\.codigo).filter { g in linhas.contains { $0.marca(g) != .nada } }
        }

        /// Preparações sem nenhum dos `grupos` declarados ("sem glúten", "sem
        /// leite"…). Preparação incompleta nunca passa: não dá para afirmar.
        public func sem(_ grupos: [String]) -> [Linha] {
            linhas.filter { l in !l.incompleta && grupos.allSatisfy { l.marca($0) == .nada } }
        }

        public func rotulo(_ codigo: String) -> String {
            grupos.first { $0.codigo == codigo }?.rotulo ?? codigo
        }
    }

    public static func normalizar(_ codigo: String) -> String {
        codigo.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
    }

    /// Nome para ordenar: sem acento, minúsculo, espaços simples.
    public static func chave(_ nome: String) -> String { Recall.chave(nome) }

    private static let conhecidos: [String: Alergenico] =
        Dictionary(uniqueKeysWithValues: Alergenico.allCases.map { (codigo($0), $0) })

    private static func rotuloDesconhecido(_ codigo: String) -> String {
        let minusculo = codigo.lowercased()
        return minusculo.prefix(1).uppercased() + minusculo.dropFirst()
    }

    public static func montar(fichas: [Ficha], insumos: [Insumo]) -> Matriz {
        var porId: [String: Insumo] = [:]
        for i in insumos where porId[i.id] == nil { porId[i.id] = i }
        let substituidas = Set(fichas.compactMap { f in f.substituiVersao.flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 } })
        let vigentes = fichas.filter { !substituidas.contains($0.id) && !$0.arquivada }

        var extras = Set<String>()
        let brutas: [(Ficha, Set<String>, Set<String>, Bool)] = vigentes.map { f in
            let usados = f.insumoIds.compactMap { id -> Insumo? in
                guard let id, !id.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
                return porId[id]
            }
            let incompleta = f.insumoIds.isEmpty || usados.count < f.insumoIds.count
            let contem = Set(usados.flatMap(\.alergenicos).map(normalizar).filter { !$0.isEmpty && $0 != gluten })
            let pode = Set(usados.flatMap(\.podeConter).map(normalizar).filter { !$0.isEmpty && $0 != gluten }).subtracting(contem)
            extras.formUnion(contem.union(pode).filter { conhecidos[$0] == nil })
            return (f, contem, pode, incompleta)
        }

        let todos = grupos + extras.sorted().map { Grupo(codigo: $0, rotulo: rotuloDesconhecido($0)) }
        var ordem: [String: Int] = [:]
        for (i, g) in todos.enumerated() { ordem[g.codigo] = i }
        func ordenar(_ codigos: Set<String>) -> [String] { codigos.sorted { (ordem[$0] ?? .max) < (ordem[$1] ?? .max) } }

        let linhas = brutas.map { f, contem, pode, incompleta -> Linha in
            let glutenContem = contem.contains { conhecidos[$0]?.contemGluten == true }
            let glutenPode = !glutenContem && pode.contains { conhecidos[$0]?.contemGluten == true }
            return Linha(
                nome: f.nome.split(whereSeparator: \.isWhitespace).joined(separator: " "),
                versao: f.versao,
                contem: ordenar(glutenContem ? contem.union([gluten]) : contem),
                podeConter: ordenar(glutenPode ? pode.union([gluten]) : pode),
                incompleta: incompleta
            )
        }
        .enumerated()
        .sorted {
            let a = chave($0.element.nome), b = chave($1.element.nome)
            if a != b { return a < b }
            if $0.element.versao != $1.element.versao { return $0.element.versao < $1.element.versao }
            return $0.offset < $1.offset
        }
        .map(\.element)

        return Matriz(grupos: todos, linhas: linhas)
    }
}
