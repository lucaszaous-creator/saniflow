import Foundation

/// Acompanhamento da curva de resfriamento.
///
/// O processo tem alvo e limite: chegar à temperatura alvo dentro do tempo
/// definido no manual da unidade. O aplicativo mantém o cronômetro visível fora
/// dele — Live Activity na tela de bloqueio e na Dynamic Island — porque quem
/// está na cozinha não vai abrir o app a cada dez minutos.
public enum AnaliseDeResfriamento {

    public enum Situacao: String, Sendable {
        case emAndamento, concluidoNoPrazo, concluidoForaDoPrazo, estourado

        public var rotulo: String {
            switch self {
            case .emAndamento: "Resfriamento ativo"
            case .concluidoNoPrazo: "Concluído no prazo"
            case .concluidoForaDoPrazo: "Concluído fora do prazo"
            case .estourado: "Limite de tempo estourado"
            }
        }
    }

    public struct Estado: Hashable, Sendable {
        public let situacao: Situacao
        public let temperaturaAtual: Double
        public let temperaturaAlvo: Double
        public let decorrido: TimeInterval
        public let restante: TimeInterval
        public let progresso: Double
        /// Projeção pela taxa média observada. `nil` enquanto não há duas leituras.
        public let previsaoDeChegada: Date?

        /// `14:00` — o tempo restante como aparece na Dynamic Island.
        public var rotuloDoRestante: String {
            let minutos = Int(max(0, restante) / 60)
            return String(format: "%02d:%02d", minutos / 60, minutos % 60)
        }

        public var alcancouAlvo: Bool { temperaturaAtual <= temperaturaAlvo }
    }

    public static func estado(de resfriamento: Resfriamento, agora: Date) -> Estado {
        let leituras = ([
            LeituraDeResfriamento(em: resfriamento.iniciadoEm, temperatura: resfriamento.temperaturaInicial)
        ] + resfriamento.leituras).sorted { $0.em < $1.em }

        let atual = leituras.last!
        let limite = resfriamento.iniciadoEm.addingTimeInterval(Double(resfriamento.limiteEmHoras) * 3600)
        let referencia = resfriamento.concluidoEm ?? agora
        let decorrido = max(0, referencia.timeIntervalSince(resfriamento.iniciadoEm))
        let restante = limite.timeIntervalSince(referencia)

        let situacao: Situacao
        if let concluido = resfriamento.concluidoEm {
            situacao = concluido <= limite ? .concluidoNoPrazo : .concluidoForaDoPrazo
        } else if restante < 0 {
            situacao = .estourado
        } else {
            situacao = .emAndamento
        }

        let faixaTotal = resfriamento.temperaturaInicial - resfriamento.temperaturaAlvo
        let progresso = faixaTotal <= 0
            ? 1.0
            : min(max((resfriamento.temperaturaInicial - atual.temperatura) / faixaTotal, 0), 1)

        return Estado(
            situacao: situacao,
            temperaturaAtual: atual.temperatura,
            temperaturaAlvo: resfriamento.temperaturaAlvo,
            decorrido: decorrido,
            restante: restante,
            progresso: progresso,
            previsaoDeChegada: preveChegada(leituras: leituras, alvo: resfriamento.temperaturaAlvo)
        )
    }

    /// Projeção linear pela taxa média entre a primeira e a última leitura.
    ///
    /// Resfriamento real não é linear, então isto serve para avisar cedo que o
    /// processo vai estourar — não para substituir a medição.
    private static func preveChegada(leituras: [LeituraDeResfriamento], alvo: Double) -> Date? {
        guard leituras.count >= 2, let primeira = leituras.first, let ultima = leituras.last else {
            return nil
        }
        let segundos = ultima.em.timeIntervalSince(primeira.em)
        guard segundos > 0 else { return nil }

        let queda = primeira.temperatura - ultima.temperatura
        guard queda > 0 else { return nil }

        let grausPorSegundo = queda / segundos
        let faltam = ultima.temperatura - alvo
        guard faltam > 0 else { return ultima.em }

        return ultima.em.addingTimeInterval(faltam / grausPorSegundo)
    }

    /// Avisa quando a projeção não cabe no limite — dispara alerta antes de estourar.
    public static func vaiEstourar(_ resfriamento: Resfriamento, agora: Date) -> Bool {
        let atual = estado(de: resfriamento, agora: agora)
        guard atual.situacao == .emAndamento, let previsao = atual.previsaoDeChegada else {
            return false
        }
        let limite = resfriamento.iniciadoEm.addingTimeInterval(Double(resfriamento.limiteEmHoras) * 3600)
        return previsao > limite
    }
}

/// Rotina de medição por turno.
///
/// A pendência é por equipamento e por turno, não por dia: medir o freezer de
/// manhã não dispensa a leitura da tarde.
public enum RotinaDeMedicao {

    public struct Pendencia: Hashable, Sendable, Identifiable {
        public let equipamentoId: Id
        public let nome: String
        public let turno: Turno

        public var id: String { equipamentoId.valor + turno.rawValue }
    }

    public static func pendencias(
        equipamentos: [Equipamento],
        medicoesDoDia: [MedicaoDeTemperatura],
        turnoCorrente: Turno
    ) -> [Pendencia] {
        let jaMedidos = Set(
            medicoesDoDia.filter { $0.turno == turnoCorrente }.map(\.equipamentoId)
        )
        return equipamentos
            .filter { $0.ativo && $0.turnosObrigatorios.contains(turnoCorrente) }
            .filter { !jaMedidos.contains($0.id) }
            .map { Pendencia(equipamentoId: $0.id, nome: $0.nome, turno: turnoCorrente) }
    }

    /// Desvios do dia que ainda não têm ação corretiva registrada.
    public static func desviosEmAberto(_ medicoes: [MedicaoDeTemperatura]) -> [MedicaoDeTemperatura] {
        medicoes.filter(\.pendente)
    }
}
