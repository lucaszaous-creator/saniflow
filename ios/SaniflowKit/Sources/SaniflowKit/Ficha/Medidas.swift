import Foundation

/// Valor monetário em centavos.
///
/// Custo de ficha técnica é somado dezenas de vezes por preparação e comparado
/// mês a mês. Guardar em ponto flutuante acumula erro e faz a folha de produção
/// discordar do relatório de custo, então tudo trafega em centavos inteiros e o
/// arredondamento acontece uma única vez, na fronteira.
public struct Dinheiro: Hashable, Codable, Sendable, Comparable {
    public let centavos: Int

    public init(centavos: Int) { self.centavos = centavos }

    public static let zero = Dinheiro(centavos: 0)

    /// Arredondamento comercial: meio para cima.
    public static func de(centavos valor: Double) -> Dinheiro {
        Dinheiro(centavos: Int(valor.rounded(.toNearestOrAwayFromZero)))
    }

    public static func deReais(_ reais: Double) -> Dinheiro { de(centavos: reais * 100) }

    public static func + (a: Dinheiro, b: Dinheiro) -> Dinheiro {
        Dinheiro(centavos: a.centavos + b.centavos)
    }

    public static func - (a: Dinheiro, b: Dinheiro) -> Dinheiro {
        Dinheiro(centavos: a.centavos - b.centavos)
    }

    public static func * (a: Dinheiro, fator: Double) -> Dinheiro {
        .de(centavos: Double(a.centavos) * fator)
    }

    public static func / (a: Dinheiro, divisor: Int) -> Dinheiro {
        divisor == 0 ? a : .de(centavos: Double(a.centavos) / Double(divisor))
    }

    public static func < (a: Dinheiro, b: Dinheiro) -> Bool { a.centavos < b.centavos }

    public static func soma(_ valores: [Dinheiro]) -> Dinheiro {
        Dinheiro(centavos: valores.reduce(0) { $0 + $1.centavos })
    }

    /// `R$ 49,52`
    public func formatado(comSimbolo: Bool = true) -> String {
        let negativo = centavos < 0
        let absoluto = abs(centavos)
        let corpo = Self.agrupa(absoluto / 100) + String(format: ",%02d", absoluto % 100)
        let sinal = negativo ? "−" : ""
        return comSimbolo ? "\(sinal)R$ \(corpo)" : sinal + corpo
    }

    /// Separador de milhar brasileiro, sem depender da região do aparelho.
    static func agrupa(_ valor: Int) -> String {
        let texto = String(valor)
        guard texto.count > 3 else { return texto }
        var resultado = ""
        for (indice, caractere) in texto.reversed().enumerated() {
            if indice > 0 && indice % 3 == 0 { resultado.append(".") }
            resultado.append(caractere)
        }
        return String(resultado.reversed())
    }
}

public enum UnidadeBase: String, Codable, Sendable { case massa, volume, contagem }

/// Unidade de medida usada em insumo, ingrediente e porção.
public enum UnidadeDeMedida: String, Codable, CaseIterable, Sendable {
    case grama, quilo, mililitro, litro, unidade

    public var sigla: String {
        switch self {
        case .grama: "g"
        case .quilo: "kg"
        case .mililitro: "ml"
        case .litro: "L"
        case .unidade: "un."
        }
    }

    public var base: UnidadeBase {
        switch self {
        case .grama, .quilo: .massa
        case .mililitro, .litro: .volume
        case .unidade: .contagem
        }
    }

    public var emBase: Double {
        switch self {
        case .grama, .mililitro, .unidade: 1
        case .quilo, .litro: 1000
        }
    }

    public func paraBase(_ quantidade: Double) -> Double { quantidade * emBase }
    public func deBase(_ quantidadeNaBase: Double) -> Double { quantidadeNaBase / emBase }
}

/// Quantidade com unidade, convertível para a base sem perder a unidade de origem.
public struct Quantidade: Hashable, Codable, Sendable {
    public let valor: Double
    public let unidade: UnidadeDeMedida

    public init(_ valor: Double, _ unidade: UnidadeDeMedida) {
        self.valor = valor
        self.unidade = unidade
    }

    public var naBase: Double { unidade.paraBase(valor) }

    /// `6,300 kg`, `1,2 L`, `40 un.`
    ///
    /// A formatação fica no domínio porque a mesma quantidade aparece na folha
    /// de produção, na etiqueta impressa e nas duas telas — e número com vírgula
    /// decimal escrito em quatro lugares vira quatro formatos na terceira
    /// revisão. Três casas no máximo: grama é a menor unidade que a cozinha
    /// pesa, e casas além disso são ruído de ponto flutuante.
    public func rotulo() -> String {
        let arredondado = (valor * 1000).rounded() / 1000
        let texto: String
        if arredondado == arredondado.rounded(.down) {
            texto = String(Int(arredondado))
        } else {
            texto = String(format: "%.3f", arredondado)
                .replacingOccurrences(of: "0+$", with: "", options: .regularExpression)
                .replacingOccurrences(of: "\\.$", with: "", options: .regularExpression)
                .replacingOccurrences(of: ".", with: ",")
        }
        return "\(texto) \(unidade.sigla)"
    }

    /// Converte entre unidades. Massa e volume só se atravessam com a densidade
    /// do insumo declarada — leite não é água, e assumir que é distorce o custo.
    public func convertida(para destino: UnidadeDeMedida, densidade: Double = 1) -> Quantidade? {
        if destino == unidade { return self }

        let emBase: Double
        if destino.base == unidade.base {
            emBase = naBase
        } else if unidade.base == .volume && destino.base == .massa {
            emBase = naBase * densidade
        } else if unidade.base == .massa && destino.base == .volume {
            emBase = naBase / densidade
        } else {
            return nil
        }
        return Quantidade(destino.deBase(emBase), destino)
    }

    /// `6.000 g`, `1.200 ml` — com separador de milhar e sem decimal desnecessário.
    public func formatada(casas: Int = 0) -> String {
        let texto: String
        if casas == 0 || valor == valor.rounded() {
            texto = Dinheiro.agrupa(Int(valor))
        } else {
            let fracao = String(format: "%.\(casas)f", abs(valor) - abs(Double(Int(valor))))
                .replacingOccurrences(of: "0.", with: "")
            texto = Dinheiro.agrupa(Int(valor)) + "," + fracao
        }
        return "\(texto) \(unidade.sigla)"
    }

    public static func * (quantidade: Quantidade, fator: Double) -> Quantidade {
        Quantidade(quantidade.valor * fator, quantidade.unidade)
    }
}

/// Preço de compra do insumo: valor por uma quantidade declarada. `R$ 4,50 / kg`.
public struct Preco: Hashable, Codable, Sendable {
    public let valor: Dinheiro
    public let por: Quantidade

    public init?(valor: Dinheiro, por: Quantidade) {
        guard por.valor > 0 else { return nil }
        self.valor = valor
        self.por = por
    }

    /// Custo de uma quantidade qualquer do mesmo insumo.
    public func custo(de quantidade: Quantidade, densidade: Double = 1) -> Dinheiro {
        guard let convertida = quantidade.convertida(para: por.unidade, densidade: densidade) else {
            return .zero
        }
        return .de(centavos: Double(valor.centavos) * (convertida.valor / por.valor))
    }

    /// `R$ 4,50/kg`
    public var rotulo: String { "\(valor.formatado())/\(por.unidade.sigla)" }
}
