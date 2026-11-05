import Foundation

/// Leitor de JSON que preserva a ordem das chaves, para os catálogos do Plano
/// APPCC e do Manual de Boas Práticas.
///
/// Espelha `JsonSimples.kt`: a ordem das chaves no catálogo é dado — a ordem
/// dos alergênicos é a ordem do plano, a ordem das normas é a ordem do manual e
/// cada variável do manual pode usar as anteriores. `JSONSerialization` devolve
/// dicionário sem ordem, por isso este leitor próprio, pequeno, só para
/// arquivos que o próprio repositório escreve.
public enum JsonOrdenado: Hashable, Sendable {
    case objeto([Par])
    case lista([JsonOrdenado])
    case texto(String)
    case numero(Double)
    case logico(Bool)
    case nulo

    public struct Par: Hashable, Sendable {
        public let chave: String
        public let valor: JsonOrdenado
    }

    public struct Erro: Error, CustomStringConvertible, Sendable {
        public let description: String
        init(_ descricao: String) { description = descricao }
    }

    public static func ler(_ dados: Data) throws -> JsonOrdenado {
        guard let texto = String(data: dados, encoding: .utf8) else { throw Erro("JSON não está em UTF-8") }
        return try ler(texto)
    }

    public static func ler(_ texto: String) throws -> JsonOrdenado {
        var leitor = Leitor(Array(texto.unicodeScalars))
        let valor = try leitor.valor()
        leitor.espacos()
        guard leitor.fim else { throw Erro("JSON com conteúdo depois do fim, posição \(leitor.pos)") }
        return valor
    }

    // MARK: - Acesso

    public subscript(_ chave: String) -> JsonOrdenado? {
        guard case let .objeto(pares) = self else { return nil }
        return pares.first { $0.chave == chave }?.valor
    }

    public var pares: [Par] {
        if case let .objeto(p) = self { return p }
        return []
    }

    public var itens: [JsonOrdenado] {
        if case let .lista(l) = self { return l }
        return []
    }

    public var comoTexto: String? {
        if case let .texto(t) = self { return t }
        return nil
    }

    public var comoNumero: Double? {
        if case let .numero(n) = self { return n }
        return nil
    }

    public var comoLogico: Bool? {
        if case let .logico(b) = self { return b }
        return nil
    }

    func obj(_ chave: String) throws -> JsonOrdenado {
        guard let valor = self[chave], case .objeto = valor else { throw Erro("Campo '\(chave)' ausente ou não é objeto") }
        return valor
    }

    func texto(_ chave: String) throws -> String {
        guard let valor = self[chave]?.comoTexto else { throw Erro("Campo '\(chave)' ausente ou não é texto") }
        return valor
    }

    func textoOuNulo(_ chave: String) -> String? { self[chave]?.comoTexto }

    func textos(_ chave: String) -> [String] { (self[chave]?.itens ?? []).compactMap(\.comoTexto) }

    func objetos(_ chave: String) -> [JsonOrdenado] { self[chave]?.itens ?? [] }

    func numeroOuNulo(_ chave: String) -> Double? { self[chave]?.comoNumero }

    func numero(_ chave: String) throws -> Double {
        guard let valor = numeroOuNulo(chave) else { throw Erro("Campo '\(chave)' ausente ou não é número") }
        return valor
    }

    /// `true` só quando o campo é o literal `true`, como o `== true` do Kotlin.
    func verdadeiro(_ chave: String) -> Bool { self[chave]?.comoLogico == true }

    /// Os pares de um objeto cujo valor é texto, na ordem do arquivo.
    func paresDeTexto(_ chave: String) throws -> ParesDeTexto {
        ParesDeTexto(try obj(chave).pares.compactMap { p in p.valor.comoTexto.map { ParesDeTexto.Item(chave: p.chave, valor: $0) } })
    }

    // MARK: - Leitor

    private struct Leitor {
        let s: [Unicode.Scalar]
        var pos = 0

        init(_ s: [Unicode.Scalar]) { self.s = s }

        static func espaco(_ c: Unicode.Scalar) -> Bool { c.value == 0x20 || c.value == 0x0A || c.value == 0x0D || c.value == 0x09 }
        static func digito(_ c: Unicode.Scalar) -> Bool { c.value >= 0x30 && c.value <= 0x39 }
        /// Ponto, expoente e sinais: o resto de um número JSON.
        static func deNumero(_ c: Unicode.Scalar) -> Bool { c == "." || c == "e" || c == "E" || c == "+" || c == "-" }

        var fim: Bool { pos >= s.count }

        mutating func espacos() {
            while pos < s.count, Self.espaco(s[pos]) { pos += 1 }
        }

        mutating func valor() throws -> JsonOrdenado {
            espacos()
            guard pos < s.count else { throw Erro("JSON terminou antes da hora") }
            let c = s[pos]
            switch c {
            case "{": return try objeto()
            case "[": return try lista()
            case "\"": return .texto(try texto())
            case "t": try palavra("true"); return .logico(true)
            case "f": try palavra("false"); return .logico(false)
            case "n": try palavra("null"); return .nulo
            default:
                if c == "-" || Self.digito(c) { return .numero(try numero()) }
                throw Erro("Caractere inesperado '\(c)' na posição \(pos)")
            }
        }

        private mutating func palavra(_ p: String) throws {
            let alvo = Array(p.unicodeScalars)
            guard pos + alvo.count <= s.count, Array(s[pos..<(pos + alvo.count)]) == alvo else {
                throw Erro("Esperava \(p) na posição \(pos)")
            }
            pos += alvo.count
        }

        private mutating func proximo() throws -> Unicode.Scalar {
            guard pos < s.count else { throw Erro("JSON terminou antes da hora") }
            let c = s[pos]
            pos += 1
            return c
        }

        private mutating func objeto() throws -> JsonOrdenado {
            var pares: [Par] = []
            pos += 1
            espacos()
            if pos < s.count, s[pos] == "}" { pos += 1; return .objeto(pares) }
            while true {
                espacos()
                let chave = try texto()
                espacos()
                guard try proximo() == ":" else { throw Erro("Esperava ':' na posição \(pos - 1)") }
                let v = try valor()
                pares.append(Par(chave: chave, valor: v))
                espacos()
                let c = try proximo()
                if c == "," { continue }
                if c == "}" { return .objeto(pares) }
                throw Erro("Esperava ',' ou '}' na posição \(pos - 1)")
            }
        }

        private mutating func lista() throws -> JsonOrdenado {
            var itens: [JsonOrdenado] = []
            pos += 1
            espacos()
            if pos < s.count, s[pos] == "]" { pos += 1; return .lista(itens) }
            while true {
                itens.append(try valor())
                espacos()
                let c = try proximo()
                if c == "," { continue }
                if c == "]" { return .lista(itens) }
                throw Erro("Esperava ',' ou ']' na posição \(pos - 1)")
            }
        }

        private mutating func hex4() throws -> UInt32 {
            guard pos + 4 <= s.count else { throw Erro("Escape \\u incompleto") }
            let digitos = String(String.UnicodeScalarView(s[pos..<(pos + 4)]))
            guard let n = UInt32(digitos, radix: 16) else { throw Erro("Escape \\u inválido") }
            pos += 4
            return n
        }

        private mutating func texto() throws -> String {
            guard pos < s.count, s[pos] == "\"" else { throw Erro("Esperava texto na posição \(pos)") }
            pos += 1
            var saida = String.UnicodeScalarView()
            while true {
                let c = try proximo()
                if c == "\"" { return String(saida) }
                guard c == "\\" else { saida.append(c); continue }
                let e = try proximo()
                switch e {
                case "\"": saida.append("\"")
                case "\\": saida.append("\\")
                case "/": saida.append("/")
                case "b": saida.append(Unicode.Scalar(UInt8(8)))
                case "f": saida.append(Unicode.Scalar(UInt8(12)))
                case "n": saida.append("\n")
                case "r": saida.append("\r")
                case "t": saida.append("\t")
                case "u":
                    var codigo = try hex4()
                    // Par substituto: 😀 vira um escalar só.
                    if (0xD800...0xDBFF).contains(codigo), pos + 6 <= s.count, s[pos] == "\\", s[pos + 1] == "u" {
                        pos += 2
                        let baixo = try hex4()
                        codigo = 0x10000 + ((codigo - 0xD800) << 10) + (baixo - 0xDC00)
                    }
                    if let escalar = Unicode.Scalar(codigo) { saida.append(escalar) }
                default:
                    throw Erro("Escape inválido '\\\(e)'")
                }
            }
        }

        private mutating func numero() throws -> Double {
            let inicio = pos
            if s[pos] == "-" { pos += 1 }
            while pos < s.count, Self.digito(s[pos]) || Self.deNumero(s[pos]) { pos += 1 }
            let trecho = String(String.UnicodeScalarView(s[inicio..<pos]))
            guard let n = Double(trecho) else { throw Erro("Número inválido '\(trecho)'") }
            return n
        }
    }
}

/// Mapa de texto para texto que guarda a ordem do arquivo (`LinkedHashMap` do Kotlin).
public struct ParesDeTexto: Hashable, Sendable {
    public struct Item: Hashable, Sendable {
        public let chave: String
        public let valor: String
    }

    public let itens: [Item]

    public init(_ itens: [Item]) { self.itens = itens }

    public subscript(_ chave: String) -> String? { itens.first { $0.chave == chave }?.valor }

    public var chaves: [String] { itens.map(\.chave) }
    public var valores: [String] { itens.map(\.valor) }

    public func contem(_ chave: String) -> Bool { itens.contains { $0.chave == chave } }
}
