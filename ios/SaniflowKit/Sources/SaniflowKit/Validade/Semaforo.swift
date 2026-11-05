import Foundation

/// Semáforo de validade — as quatro faixas que o painel e o aplicativo mostram.
///
/// A ordem do enum é a ordem de urgência: o primeiro caso é o mais grave.
public enum SituacaoDeValidade: String, Codable, CaseIterable, Sendable {
    case vencido, venceEm48h, venceEm7Dias, noPrazo

    public var rotulo: String {
        switch self {
        case .vencido: "Vencidos"
        case .venceEm48h: "Vencem em 48h"
        case .venceEm7Dias: "Vencem em 7 dias"
        case .noPrazo: "Dentro do prazo"
        }
    }

    /// O que cabe em quatro colunas de aparelho estreito — a régua de faixas da
    /// tela de validades. `rotulo` continua no painel e no relatório, onde há
    /// largura para a frase inteira.
    ///
    /// Mora aqui, e não na tela, porque é frase voltada à pessoa: se um dia
    /// «48h» virar «2 dias», vira nos dois aplicativos no mesmo commit.
    public var rotuloCurto: String {
        switch self {
        case .vencido: "Vencido"
        case .venceEm48h: "48h"
        case .venceEm7Dias: "7 dias"
        case .noPrazo: "No prazo"
        }
    }

    public var critico: Bool { self == .vencido || self == .venceEm48h }

    public static func de(venceEm: Date, agora: Date) -> SituacaoDeValidade {
        guard venceEm > agora else { return .vencido }
        let horas = venceEm.timeIntervalSince(agora) / 3600
        switch horas {
        case ..<48: return .venceEm48h
        case ..<(24 * 7): return .venceEm7Dias
        default: return .noPrazo
        }
    }
}

/// Contagem por faixa, como sai no cartão "Validades · todas as unidades".
public struct ResumoDeValidades: Hashable, Sendable {
    public var vencidos: Int
    public var vencemEm48h: Int
    public var vencemEm7Dias: Int
    public var noPrazo: Int

    public init(vencidos: Int = 0, vencemEm48h: Int = 0, vencemEm7Dias: Int = 0, noPrazo: Int = 0) {
        self.vencidos = vencidos
        self.vencemEm48h = vencemEm48h
        self.vencemEm7Dias = vencemEm7Dias
        self.noPrazo = noPrazo
    }

    public var total: Int { vencidos + vencemEm48h + vencemEm7Dias + noPrazo }
    public var criticos: Int { vencidos + vencemEm48h }

    public mutating func somar(_ situacao: SituacaoDeValidade) {
        switch situacao {
        case .vencido: vencidos += 1
        case .venceEm48h: vencemEm48h += 1
        case .venceEm7Dias: vencemEm7Dias += 1
        case .noPrazo: noPrazo += 1
        }
    }

    public static func de(vencimentos: [Date], agora: Date) -> ResumoDeValidades {
        var resumo = ResumoDeValidades()
        for vence in vencimentos {
            resumo.somar(SituacaoDeValidade.de(venceEm: vence, agora: agora))
        }
        return resumo
    }
}

/// Alerta escalonado: D-7, D-3, D-1 e no dia do vencimento.
///
/// Cada degrau é disparado uma única vez por lote. O aparelho guarda quais
/// degraus já foram enviados para não repetir alerta quando o app reabre.
public enum DegrauDeAlerta: String, Codable, CaseIterable, Sendable {
    case d7, d3, d1, d0

    public var diasAntes: Int {
        switch self {
        case .d7: 7
        case .d3: 3
        case .d1: 1
        case .d0: 0
        }
    }

    public var rotulo: String {
        switch self {
        case .d7: "Vence em 7 dias"
        case .d3: "Vence em 3 dias"
        case .d1: "Vence amanhã"
        case .d0: "Vence hoje"
        }
    }

    public var critico: Bool { self == .d0 || self == .d1 }

    /// Degraus que já deveriam ter sido notificados, descontando os já enviados.
    public static func pendentes(
        venceEm: Date,
        agora: Date,
        jaEnviados: Set<DegrauDeAlerta> = []
    ) -> [DegrauDeAlerta] {
        guard venceEm > agora else {
            // Já venceu: só faz sentido cobrar a baixa, e uma vez.
            return jaEnviados.contains(.d0) ? [] : [.d0]
        }
        let diasRestantes = Int(venceEm.timeIntervalSince(agora) / 3600) / 24
        return allCases
            .filter { $0.diasAntes >= diasRestantes }
            .filter { !jaEnviados.contains($0) }
            .sorted { $0.diasAntes < $1.diasAntes }
    }
}

/// Motivo obrigatório da baixa. Sem motivo não há baixa: é o que sustenta o relatório de perdas.
public enum MotivoDeBaixa: String, Codable, CaseIterable, Sendable {
    case consumo, transferencia, descartePorVencimento
    case descartePorAvaria, descartePorTemperatura, devolucao
    /// Lote retirado num recolhimento (recall): saiu porque um insumo ou um lote
    /// do fornecedor foi recolhido. Conta como perda e só nasce pela tela de
    /// recolhimento, que registra o insumo, o fornecedor e quem decidiu.
    case recolhimento

    public var rotulo: String {
        switch self {
        case .consumo: "Consumo"
        case .transferencia: "Transferência para outra unidade"
        case .descartePorVencimento: "Descarte por vencimento"
        case .descartePorAvaria: "Descarte por avaria"
        case .descartePorTemperatura: "Descarte por desvio de temperatura"
        case .devolucao: "Devolução ao fornecedor"
        case .recolhimento: "Recolhimento (recall)"
        }
    }

    public var contaComoPerda: Bool {
        switch self {
        case .descartePorVencimento, .descartePorAvaria, .descartePorTemperatura, .recolhimento: true
        case .consumo, .transferencia, .devolucao: false
        }
    }

    /// Os motivos da baixa comum. Recolhimento fica de fora: só a tela de
    /// recolhimento o usa, com o insumo e o fornecedor na observação.
    /// O código do motivo no contrato da API e no Kotlin (`MotivoDeBaixa.name`).
    /// Os três descartes não seguem o nome do caso Swift: lá é
    /// `DESCARTE_VENCIMENTO`, sem o "POR".
    public var codigoDaApi: String {
        switch self {
        case .consumo: "CONSUMO"
        case .transferencia: "TRANSFERENCIA"
        case .descartePorVencimento: "DESCARTE_VENCIMENTO"
        case .descartePorAvaria: "DESCARTE_AVARIA"
        case .descartePorTemperatura: "DESCARTE_TEMPERATURA"
        case .devolucao: "DEVOLUCAO"
        case .recolhimento: "RECOLHIMENTO"
        }
    }

    /// Lê o código da API. Aceita também a grafia antiga que o iOS enviava
    /// (`DESCARTE_POR_AVARIA`), para os registros que já subiram assim.
    public init?(codigoDaApi codigo: String) {
        let normalizado = codigo.uppercased().replacingOccurrences(of: "DESCARTE_POR_", with: "DESCARTE_")
        guard let motivo = Self.allCases.first(where: { $0.codigoDaApi == normalizado }) else { return nil }
        self = motivo
    }

    public static var escolhiveisNaBaixa: [MotivoDeBaixa] { allCases.filter { $0 != .recolhimento } }
}
