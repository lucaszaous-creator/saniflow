import Foundation

/// Fornecedor ativo da organização, como `GET /v1/fornecedores` o devolve.
///
/// Espelha `FornecedoresLocal.kt` do Android. A consulta é feita no recebimento,
/// muitas vezes sem sinal, para conferir se quem entregou está com a licença em
/// dia — por isso a lista fica guardada no aparelho e a situação de cada
/// documento é calculada aqui, no dia de hoje, e não lida da cópia.
public struct Fornecedor: Codable, Hashable, Sendable, Identifiable {
    public struct Documento: Codable, Hashable, Sendable {
        public var tipo: String
        public var numero: String
        /// `2026-12-31`; nulo quando o documento não vence.
        public var validade: String?

        public init(tipo: String, numero: String = "", validade: String? = nil) {
            self.tipo = tipo; self.numero = numero; self.validade = validade
        }

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            tipo = try c.valor(.tipo, ""); numero = try c.valor(.numero, "")
            validade = try c.decodeIfPresent(String.self, forKey: .validade)
        }
    }

    public var id: String
    public var nome: String
    public var cnpj: String
    public var contato: String
    public var categorias: [String]
    public var documentos: [Documento]

    public init(id: String, nome: String, cnpj: String = "", contato: String = "",
                categorias: [String] = [], documentos: [Documento] = []) {
        self.id = id; self.nome = nome; self.cnpj = cnpj; self.contato = contato
        self.categorias = categorias; self.documentos = documentos
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id); nome = try c.decode(String.self, forKey: .nome)
        cnpj = try c.valor(.cnpj, ""); contato = try c.valor(.contato, "")
        categorias = try c.valor(.categorias, []); documentos = try c.valor(.documentos, [])
    }

    /// `12.345.678/0001-90`; nulo quando o CNPJ não tem 14 dígitos.
    public var cnpjFormatado: String? {
        let d = Array(cnpj)
        guard d.count == 14, d.allSatisfy(\.isNumber) else { return nil }
        let s = String(d)
        func p(_ de: Int, _ ate: Int) -> Substring { s[s.index(s.startIndex, offsetBy: de)..<s.index(s.startIndex, offsetBy: ate)] }
        return "\(p(0, 2)).\(p(2, 5)).\(p(5, 8))/\(p(8, 12))-\(p(12, 14))"
    }
}

public enum SituacaoDoDocumentoDoFornecedor: Int, Comparable, Sendable {
    case vencido = 0, venceLogo = 1, valido = 2, semValidade = 3

    public static func < (a: Self, b: Self) -> Bool { a.rawValue < b.rawValue }
}

public enum RegraDeFornecedores {
    /// Mesma régua do portal (fornecedores.js): avisa 30 dias antes.
    public static let avisoDias = 30

    public static func situacao(_ documento: Fornecedor.Documento, hoje: DataCivil) -> (SituacaoDoDocumentoDoFornecedor, String) {
        guard let validade = DataCivil(iso: documento.validade) else { return (.semValidade, "Sem validade") }
        let dias = hoje.dias(ate: validade)
        if dias < 0 { return (.vencido, "Vencido em \(validade.br)") }
        if dias == 0 { return (.venceLogo, "Vence hoje") }
        if dias <= avisoDias { return (.venceLogo, "Vence em \(dias) \(dias == 1 ? "dia" : "dias")") }
        return (.valido, "Válido até \(validade.br)")
    }

    /// Quem tem documento vencido primeiro; depois quem vence logo; depois por nome.
    public static func ordenados(_ lista: [Fornecedor], hoje: DataCivil) -> [Fornecedor] {
        func pior(_ f: Fornecedor) -> Int { f.documentos.map { situacao($0, hoje: hoje).0.rawValue }.min() ?? 4 }
        return lista.enumerated().sorted {
            let a = pior($0.element), b = pior($1.element)
            if a != b { return a < b }
            let na = $0.element.nome.lowercased(), nb = $1.element.nome.lowercased()
            return na != nb ? na < nb : $0.offset < $1.offset
        }.map(\.element)
    }
}
