import Foundation

/// Dia do calendário, sem hora nem fuso: o `LocalDate` do núcleo Kotlin.
///
/// Plano preventivo, calibração, validade de documento de fornecedor e
/// manipulação de lote no recolhimento são datas civis. Guardar como `Date`
/// e converter no fuso do aparelho faria o "vence em 3 dias" mudar conforme a
/// hora em que a pessoa abre a tela, e a soma de meses precisa da regra do
/// Kotlin (`plusMonths`): 31/01 + 1 mês é 28/02, nunca 03/03.
public struct DataCivil: Hashable, Comparable, Codable, Sendable, CustomStringConvertible {
    public let ano: Int
    public let mes: Int
    public let dia: Int

    public init?(ano: Int, mes: Int, dia: Int) {
        guard (1...12).contains(mes), dia >= 1, dia <= Self.diasNoMes(ano: ano, mes: mes) else { return nil }
        self.ano = ano; self.mes = mes; self.dia = dia
    }

    /// `2026-10-29`; aceita também o começo de um carimbo ISO (`2026-10-29T13:00:00Z`).
    public init?(iso: String?) {
        guard let iso else { return nil }
        let partes = iso.prefix(10).split(separator: "-")
        guard iso.count >= 10, partes.count == 3, partes[0].count == 4, partes[1].count == 2, partes[2].count == 2,
              let a = Int(partes[0]), let m = Int(partes[1]), let d = Int(partes[2]) else { return nil }
        self.init(ano: a, mes: m, dia: d)
    }

    /// `29/10/2026`, como a pessoa digita no formulário.
    public init?(br: String) {
        let partes = br.trimmingCharacters(in: .whitespaces).split(separator: "/")
        guard partes.count == 3, partes[2].count == 4,
              let d = Int(partes[0]), let m = Int(partes[1]), let a = Int(partes[2]) else { return nil }
        self.init(ano: a, mes: m, dia: d)
    }

    /// O dia de um instante, no calendário dado (o brasileiro, por padrão).
    public init(_ data: Date, calendario: Calendar = .brasileiro) {
        let c = calendario.dateComponents([.year, .month, .day], from: data)
        ano = c.year ?? 1970; mes = c.month ?? 1; dia = c.day ?? 1
    }

    public static func < (a: DataCivil, b: DataCivil) -> Bool {
        (a.ano, a.mes, a.dia) < (b.ano, b.mes, b.dia)
    }

    /// `2026-10-29`, o formato da API.
    public var iso: String { String(format: "%04d-%02d-%02d", ano, mes, dia) }
    /// `29/10/2026`.
    public var br: String { String(format: "%02d/%02d/%04d", dia, mes, ano) }
    /// `29/10`.
    public var diaEMes: String { String(format: "%02d/%02d", dia, mes) }
    public var description: String { iso }

    public func somandoDias(_ dias: Int) -> DataCivil {
        DataCivil(diaJuliano: diaJuliano + dias)
    }

    /// Soma de meses do `plusMonths` do Kotlin: o dia que não existe no mês de
    /// chegada vira o último dia dele.
    public func somandoMeses(_ meses: Int) -> DataCivil {
        let total = ano * 12 + (mes - 1) + meses
        let novoAno = Int((Double(total) / 12).rounded(.down))
        let novoMes = total - novoAno * 12 + 1
        let novoDia = min(dia, Self.diasNoMes(ano: novoAno, mes: novoMes))
        return DataCivil(validado: novoAno, novoMes, novoDia)
    }

    /// Dias de `self` até `outra` (negativo quando `outra` vem antes).
    public func dias(ate outra: DataCivil) -> Int { outra.diaJuliano - diaJuliano }

    public static func diasNoMes(ano: Int, mes: Int) -> Int {
        switch mes {
        case 2: return (ano % 4 == 0 && ano % 100 != 0) || ano % 400 == 0 ? 29 : 28
        case 4, 6, 9, 11: return 30
        default: return 31
        }
    }

    // MARK: - Dia juliano (algoritmo de Fliegel e Van Flandern)

    private init(validado ano: Int, _ mes: Int, _ dia: Int) {
        self.ano = ano; self.mes = mes; self.dia = dia
    }

    private var diaJuliano: Int {
        let a = (14 - mes) / 12
        let y = ano + 4800 - a
        let m = mes + 12 * a - 3
        return dia + (153 * m + 2) / 5 + 365 * y + y / 4 - y / 100 + y / 400 - 32045
    }

    private init(diaJuliano jd: Int) {
        let a = jd + 32044
        let b = (4 * a + 3) / 146097
        let c = a - 146097 * b / 4
        let d = (4 * c + 3) / 1461
        let e = c - 1461 * d / 4
        let m = (5 * e + 2) / 153
        self.init(validado: 100 * b + d - 4800 + m / 10, m + 3 - 12 * (m / 10), e - (153 * m + 2) / 5 + 1)
    }

    // Codable como texto ISO, igual ao contrato da API.
    public init(from decoder: Decoder) throws {
        let texto = try decoder.singleValueContainer().decode(String.self)
        guard let data = DataCivil(iso: texto) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Data inválida: \(texto)"))
        }
        self = data
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(iso)
    }
}
