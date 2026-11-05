import Foundation

/// Plano de ação em 5W2H (G17). Espelho de `Acao5W2H.kt`.
///
/// O quê, quem e quando já existiam na não conformidade (ação corretiva,
/// responsável e prazo). Por quê, onde, como e quanto são opcionais e só
/// aparecem quando preenchidos. Os mesmos limites estão no banco, na API e no
/// portal; os casos de `core/src/test/resources/acao-5w2h-casos.json` são
/// conferidos aqui também.
public enum Acao5W2H {
    public static let limitePorQue = 500
    public static let limiteOnde = 200
    public static let limiteComo = 1000
    public static let custoMaximoCentavos: Int64 = 10_000_000_000

    public struct Campo: Hashable, Sendable {
        public let rotulo: String
        public let valor: String
    }

    /// Os quatro campos novos, como a tela os entrega. Vazio vira `nil`.
    public struct Detalhes: Hashable, Sendable {
        public var porQue: String?
        public var onde: String?
        public var como: String?
        public var custoEstimadoCentavos: Int64?

        public init(porQue: String? = nil, onde: String? = nil, como: String? = nil, custoEstimadoCentavos: Int64? = nil) {
            self.porQue = porQue; self.onde = onde; self.como = como; self.custoEstimadoCentavos = custoEstimadoCentavos
        }

        public func normalizado() -> Detalhes {
            func limpo(_ s: String?) -> String? {
                guard let t = s?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return nil }
                return t
            }
            return Detalhes(porQue: limpo(porQue), onde: limpo(onde), como: limpo(como), custoEstimadoCentavos: custoEstimadoCentavos)
        }

        public func problema() -> String? {
            Acao5W2H.problema(porQue: porQue, onde: onde, como: como, custoEstimadoCentavos: custoEstimadoCentavos)
        }
    }

    public enum Falha: Error, Equatable {
        case custoInvalido(String)
        public var mensagem: String { switch self { case let .custoInvalido(m): m } }
    }

    /// Os campos preenchidos, na ordem do 5W2H.
    public static func resumo(_ nc: NaoConformidade) -> [Campo] {
        func preenchido(_ s: String?) -> String? {
            guard let t = s?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return nil }
            return t
        }
        var campos: [Campo] = []
        if let v = preenchido(nc.acaoCorretiva) { campos.append(Campo(rotulo: "O quê", valor: v)) }
        if let v = preenchido(nc.porQue) { campos.append(Campo(rotulo: "Por quê", valor: v)) }
        if let v = preenchido(nc.onde) { campos.append(Campo(rotulo: "Onde", valor: v)) }
        if let v = preenchido(nc.responsavel) { campos.append(Campo(rotulo: "Quem", valor: v)) }
        campos.append(Campo(rotulo: "Quando", valor: FormatoBr.data(nc.prazo)))
        if let v = preenchido(nc.como) { campos.append(Campo(rotulo: "Como", valor: v)) }
        if let c = nc.custoEstimadoCentavos { campos.append(Campo(rotulo: "Quanto", valor: custo(c))) }
        return campos
    }

    /// Há algo além do que a ação já tinha? Decide se a tela mostra o bloco 5W2H.
    public static func temDetalhes(_ nc: NaoConformidade) -> Bool {
        func cheio(_ s: String?) -> Bool { !(s?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true) }
        return cheio(nc.porQue) || cheio(nc.onde) || cheio(nc.como) || nc.custoEstimadoCentavos != nil
    }

    /// `R$ 1.234,56`, com ponto de milhar e espaço comum.
    public static func custo(_ centavos: Int64) -> String { "R$ " + valor(centavos, milhar: true) }

    /// `1234,56`, sem milhar, como as outras colunas numéricas do CSV.
    public static func custoNoCsv(_ centavos: Int64?) -> String { centavos.map { valor($0, milhar: false) } ?? "" }

    private static func valor(_ centavos: Int64, milhar: Bool) -> String {
        let inteiro = String(centavos / 100)
        var parte = inteiro
        if milhar {
            var grupos: [String] = []
            var resto = Substring(inteiro)
            while resto.count > 3 {
                grupos.insert(String(resto.suffix(3)), at: 0)
                resto = resto.dropLast(3)
            }
            grupos.insert(String(resto), at: 0)
            parte = grupos.joined(separator: ".")
        }
        let decimal = String(centavos % 100)
        return parte + "," + String(repeating: "0", count: max(0, 2 - decimal.count)) + decimal
    }

    private static let custoBr = try! NSRegularExpression(pattern: #"^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$"#)
    private static let custoComPonto = try! NSRegularExpression(pattern: #"^(?:R\$\s*)?(\d+)\.(\d{1,2})$"#)

    /// Lê o custo digitado: `1.234,56`, `1234,5`, `1234.56`, `R$ 80`. Vazio é
    /// sem custo (`nil`). Texto que não é valor, negativo ou acima do limite
    /// levanta `Falha.custoInvalido` com a frase para a tela.
    public static func lerCusto(_ texto: String) throws -> Int64? {
        let limpo = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpo.isEmpty { return nil }
        let faixa = NSRange(limpo.startIndex..., in: limpo)
        guard let casa = custoBr.firstMatch(in: limpo, range: faixa) ?? custoComPonto.firstMatch(in: limpo, range: faixa) else {
            throw Falha.custoInvalido("Informe o custo em reais, como 150 ou 1.250,90.")
        }
        func grupo(_ i: Int) -> String {
            guard let r = Range(casa.range(at: i), in: limpo) else { return "" }
            return String(limpo[r])
        }
        let reais = grupo(1).replacingOccurrences(of: ".", with: "")
        var centavos = grupo(2)
        while centavos.count < 2 { centavos += "0" }
        // Mais de 12 dígitos já passa do limite e não cabe com folga em Int64 vezes 100.
        guard reais.count <= 12, let r = Int64(reais), let c = Int64(centavos), r * 100 + c <= custoMaximoCentavos else {
            throw Falha.custoInvalido("O custo estimado aceita até R$ 100.000.000,00.")
        }
        return r * 100 + c
    }

    /// Frase do primeiro problema dos campos novos, ou `nil`. Mesmos limites do banco.
    public static func problema(porQue: String?, onde: String?, como: String?, custoEstimadoCentavos: Int64?) -> String? {
        if (porQue?.count ?? 0) > limitePorQue { return "O por quê aceita até \(limitePorQue) caracteres." }
        if (onde?.count ?? 0) > limiteOnde { return "O onde aceita até \(limiteOnde) caracteres." }
        if (como?.count ?? 0) > limiteComo { return "O como aceita até \(limiteComo) caracteres." }
        if let c = custoEstimadoCentavos, !(0...custoMaximoCentavos).contains(c) {
            return "O custo estimado aceita até R$ 100.000.000,00."
        }
        return nil
    }
}

/// Os recortes do plano de ação, na ordem das fichas da tela (como no Android).
public enum FiltroDoPlano: String, CaseIterable, Sendable {
    case abertas, atrasadas, emVerificacao, concluidas, todas

    public var rotulo: String {
        switch self {
        case .abertas: "Abertas"
        case .atrasadas: "Atrasadas"
        case .emVerificacao: "Em verificação"
        case .concluidas: "Concluídas"
        case .todas: "Todas"
        }
    }

    public func aceita(_ nc: NaoConformidade, hoje: Date, calendario: Calendar = .brasileiro) -> Bool {
        switch self {
        case .abertas: nc.aberta
        case .atrasadas: nc.atrasada(hoje: hoje, calendario: calendario)
        case .emVerificacao: nc.aberta && nc.situacaoAcao == .emVerificacao
        case .concluidas: !nc.aberta
        case .todas: true
        }
    }

    /// Abertas primeiro, pelo prazo; depois as concluídas, da mais recente.
    public static func ordenar(_ itens: [NaoConformidade]) -> [NaoConformidade] {
        itens.sorted { a, b in
            if a.aberta != b.aberta { return a.aberta }
            if a.aberta { return a.prazo < b.prazo }
            return (a.fechadaEm ?? a.abertaEm) > (b.fechadaEm ?? b.abertaEm)
        }
    }
}
