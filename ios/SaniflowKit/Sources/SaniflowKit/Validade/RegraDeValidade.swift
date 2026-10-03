import Foundation

/// Unidade em que o prazo é expresso. Manipulado de consumo rápido é contado em horas.
public enum UnidadeDePrazo: String, Codable, CaseIterable, Sendable {
    case horas, dias

    public var rotulo: String {
        switch self {
        case .horas: "horas"
        case .dias: "dias"
        }
    }
}

/// A partir de quando o prazo é contado.
///
/// A distinção importa: um produto congelado que entra em descongelamento passa a
/// ter prazo novo, contado do fim do descongelamento, e não recupera o prazo
/// antigo se for recongelado.
public enum BaseDeContagem: String, Codable, CaseIterable, Sendable {
    case manipulacao, producao, abertura, fimDoDescongelamento

    public var rotulo: String {
        switch self {
        case .manipulacao: "Manipulação"
        case .producao: "Produção"
        case .abertura: "Abertura da embalagem"
        case .fimDoDescongelamento: "Fim do descongelamento"
        }
    }
}

/// Regra de validade secundária de um produto para uma forma de conservação.
///
/// Toda regra é cadastrada pela unidade e revisada pelo responsável técnico. O
/// sistema não decide prazo sozinho: aplica a regra que a profissional habilitada
/// cadastrou e registra qual regra foi aplicada em cada etiqueta, para que a
/// etiqueta continue explicável meses depois.
public struct RegraDeValidade: Hashable, Codable, Sendable {
    public let quantidade: Int
    public let unidade: UnidadeDePrazo
    public let base: BaseDeContagem
    /// Prazo em dias vence no fim do dia; prazo em horas vence na hora exata.
    public let venceNoFimDoDia: Bool
    public let normaReferencia: String?
    public let observacao: String?

    public init?(
        quantidade: Int,
        unidade: UnidadeDePrazo,
        base: BaseDeContagem = .manipulacao,
        venceNoFimDoDia: Bool? = nil,
        normaReferencia: String? = nil,
        observacao: String? = nil
    ) {
        guard quantidade > 0 else { return nil }
        self.quantidade = quantidade
        self.unidade = unidade
        self.base = base
        self.venceNoFimDoDia = venceNoFimDoDia ?? (unidade == .dias)
        self.normaReferencia = normaReferencia
        self.observacao = observacao
    }

    /// Calcula o vencimento a partir do instante base.
    public func aplicar(a instanteBase: Date, calendario: Calendar = .brasileiro) -> Date {
        let bruto: Date
        switch unidade {
        case .horas:
            bruto = calendario.date(byAdding: .hour, value: quantidade, to: instanteBase) ?? instanteBase
        case .dias:
            bruto = calendario.date(byAdding: .day, value: quantidade, to: instanteBase) ?? instanteBase
        }
        guard venceNoFimDoDia else { return bruto }
        return calendario.date(
            bySettingHour: 23, minute: 59, second: 0, of: bruto
        ) ?? bruto
    }

    /// `90 dias` / `24 horas`, como aparece na tela de cadastro do produto.
    public var rotulo: String { "\(quantidade) \(unidade.rotulo)" }

    /// Sugestão inicial de prazo por forma de conservação.
    ///
    /// ATENÇÃO: são valores de partida para a implantação, não parecer técnico. O
    /// prazo real depende do produto, do processo e da legislação estadual e
    /// municipal aplicável, e precisa ser validado e assinado pelo responsável
    /// técnico antes de entrar em produção.
    public static let sugestaoPorConservacao: [Conservacao: RegraDeValidade] = [
        .congelado: RegraDeValidade(
            quantidade: 90, unidade: .dias,
            normaReferencia: "Sugestão de implantação · validar com o manual de boas práticas"
        )!,
        .resfriado: RegraDeValidade(
            quantidade: 3, unidade: .dias,
            normaReferencia: "Sugestão de implantação · validar com o manual de boas práticas"
        )!,
        .ambiente: RegraDeValidade(
            quantidade: 4, unidade: .horas,
            normaReferencia: "Sugestão de implantação · validar com o manual de boas práticas"
        )!,
        .descongelamento: RegraDeValidade(
            quantidade: 24, unidade: .horas, base: .fimDoDescongelamento,
            normaReferencia: "Sugestão de implantação · validar com o manual de boas práticas"
        )!
    ]

    public static func sugestao(para conservacao: Conservacao) -> RegraDeValidade {
        sugestaoPorConservacao[conservacao]!
    }
}

/// Resultado do cálculo, guardado junto da etiqueta para que ela siga explicável.
public struct ValidadeCalculada: Hashable, Codable, Sendable {
    public let manipuladoEm: Date
    public let venceEm: Date
    public let regraAplicada: RegraDeValidade?
    public let conservacao: Conservacao
    /// Verdadeiro quando a regra veio da sugestão do sistema, e não do cadastro da unidade.
    public let regraSugerida: Bool

    public init(
        manipuladoEm: Date,
        venceEm: Date,
        regraAplicada: RegraDeValidade?,
        conservacao: Conservacao,
        regraSugerida: Bool = false
    ) {
        self.manipuladoEm = manipuladoEm
        self.venceEm = venceEm
        self.regraAplicada = regraAplicada
        self.conservacao = conservacao
        self.regraSugerida = regraSugerida
    }
}

/// Calcula a validade secundária no momento da etiquetagem.
public enum CalculadoraDeValidade {

    public static func calcular(
        manipuladoEm: Date,
        conservacao: Conservacao,
        regraDoProduto: RegraDeValidade?,
        calendario: Calendar = .brasileiro
    ) -> ValidadeCalculada {
        let regra = regraDoProduto ?? RegraDeValidade.sugestao(para: conservacao)
        return ValidadeCalculada(
            manipuladoEm: manipuladoEm,
            venceEm: regra.aplicar(a: manipuladoEm, calendario: calendario),
            regraAplicada: regra,
            conservacao: conservacao,
            regraSugerida: regraDoProduto == nil
        )
    }
}

public extension Calendar {
    /// Calendário gregoriano no fuso do aparelho — o mesmo em todas as contas do produto.
    static var brasileiro: Calendar {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = .current
        return calendario
    }
}
