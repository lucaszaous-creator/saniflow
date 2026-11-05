import Foundation

/// O que a Live Activity do resfriamento diz, separado de como ela é desenhada.
///
/// A tela de bloqueio e a Dynamic Island são lidas de relance, com a mão
/// ocupada, e respondem em ordem: em que pé está (estágio), o quê (produto e
/// temperatura), até quando (prazo e contagem) e o que fazer (registrar a
/// medição). Os estágios, a regra da meia hora e os formatos de temperatura e
/// de hora são os da Live Update do Android (`AvisoDeResfriamento.kt`), e os
/// testes dos dois lados usam o mesmo cenário. A frase daqui é mais curta que a
/// do Android porque a contagem regressiva vem ao lado, desenhada pelo sistema.
///
/// Fica no pacote, e não na extensão, para o `swift test` conferir os textos sem
/// simulador. Recebe valores soltos, e não o `ContentState`, porque o
/// `ActivityKit` não existe no macOS em que o pacote é testado.
public struct PainelDeResfriamento: Hashable, Sendable {

    public enum Estagio: String, Hashable, Sendable {
        case noPrazo, pertoDoLimite, foraDoPrazo, concluidoNoPrazo, concluidoForaDoPrazo

        public var rotulo: String {
            switch self {
            case .noPrazo: "No prazo"
            case .pertoDoLimite: "Perto do limite"
            case .foraDoPrazo: "Fora do prazo"
            case .concluidoNoPrazo: "Concluído"
            case .concluidoForaDoPrazo: "Concluído fora do prazo"
            }
        }

        public var emAndamento: Bool {
            self == .noPrazo || self == .pertoDoLimite || self == .foraDoPrazo
        }
    }

    /// Meia hora antes do prazo o aviso muda de cor: é o tempo de medir de novo,
    /// trocar o recipiente raso ou levar ao ultracongelador.
    public static let antecedenciaDoLimite: TimeInterval = 30 * 60

    public static let acao = "Registrar medição"

    public let estagio: Estagio
    /// `21 °C`
    public let temperatura: String
    /// `4 °C`
    public let alvo: String
    /// `16:30`
    public let prazo: String
    /// A frase do prazo: `Chegar a 4 °C até 16:30`, `Prazo de 16:30 passou às 16:30`…
    public let frase: String
    /// Se a contagem regressiva do sistema acompanha a frase.
    public let mostraContagem: Bool
    /// Queda de temperatura já feita, de 0 a 1.
    public let progresso: Double
    /// O botão; `nil` quando não há mais o que registrar.
    public let acao: String?

    public init(
        temperaturaAtual: Double,
        temperaturaAlvo: Double,
        progresso: Double,
        limite: Date,
        estourado: Bool,
        concluido: Bool,
        concluidoEm: Date? = nil,
        previsaoDeChegada: Date? = nil,
        agora: Date,
        calendario: Calendar = .current
    ) {
        let restante = limite.timeIntervalSince(agora)
        let previsaoAtrasada = previsaoDeChegada.map { $0 > limite } ?? false

        let estagio: Estagio
        if concluido {
            let fim = concluidoEm ?? agora
            estagio = (fim <= limite && !estourado) ? .concluidoNoPrazo : .concluidoForaDoPrazo
        } else if estourado || restante <= 0 {
            // `restante` conta o tempo até agora: quando o sistema redesenha a
            // atividade depois do prazo, ela já diz que estourou, mesmo sem uma
            // medição nova.
            estagio = .foraDoPrazo
        } else if previsaoAtrasada || restante <= Self.antecedenciaDoLimite {
            estagio = .pertoDoLimite
        } else {
            estagio = .noPrazo
        }

        let alvo = Self.temperatura(temperaturaAlvo)
        let prazo = Self.hora(limite, calendario: calendario)
        let atual = Self.temperatura(temperaturaAtual)

        let frase: String
        var mostraContagem = false
        switch estagio {
        case .noPrazo:
            frase = "Chegar a \(alvo) até \(prazo)"
            mostraContagem = true
        case .pertoDoLimite:
            if previsaoAtrasada, let previsao = previsaoDeChegada {
                frase = "No ritmo atual, \(alvo) às \(Self.hora(previsao, calendario: calendario))"
            } else {
                frase = "Chegar a \(alvo) até \(prazo)"
            }
            mostraContagem = true
        case .foraDoPrazo:
            frase = "Prazo de \(prazo) estourado"
        case .concluidoNoPrazo:
            let fim = Self.hora(concluidoEm ?? agora, calendario: calendario)
            frase = "Chegou a \(atual) às \(fim), dentro do prazo"
        case .concluidoForaDoPrazo:
            let fim = Self.hora(concluidoEm ?? agora, calendario: calendario)
            frase = "Chegou a \(atual) às \(fim), depois de \(prazo)"
        }

        self.estagio = estagio
        self.temperatura = atual
        self.alvo = alvo
        self.prazo = prazo
        self.frase = frase
        self.mostraContagem = mostraContagem
        self.progresso = concluido && temperaturaAtual <= temperaturaAlvo ? 1 : min(max(progresso, 0), 1)
        self.acao = estagio.emAndamento ? Self.acao : nil
    }

    /// O que o VoiceOver lê da atividade inteira, numa frase só.
    public func rotuloDeAcessibilidade(produto: String, lote: String?) -> String {
        var partes = ["Resfriamento de \(produto)"]
        if let lote, !lote.isEmpty { partes.append("lote \(lote)") }
        partes.append("\(temperatura), alvo \(alvo)")
        partes.append(estagio.rotulo)
        partes.append(frase)
        return partes.joined(separator: ". ")
    }

    // MARK: - Formatos

    /// `21 °C`, `7,8 °C`, `−2 °C`: vírgula, sinal de menos tipográfico e o
    /// espaço do design system. Igual a `AvisoDeResfriamento.temperatura`.
    public static func temperatura(_ valor: Double) -> String {
        let decimos = Int((valor * 10).rounded())
        let inteiro = abs(decimos) / 10
        let fracao = abs(decimos) % 10
        let numero = fracao == 0 ? "\(inteiro)" : "\(inteiro),\(fracao)"
        return decimos < 0 ? "−\(numero) °C" : "\(numero) °C"
    }

    /// `47 min`, `1 h 12 min`, `2 h`. Arredonda para cima e nunca diz zero.
    public static func duracao(_ intervalo: TimeInterval) -> String {
        let minutos = max(1, Int((max(0, intervalo) / 60).rounded(.up)))
        if minutos < 60 { return "\(minutos) min" }
        let horas = minutos / 60
        let resto = minutos % 60
        return resto == 0 ? "\(horas) h" : "\(horas) h \(resto) min"
    }

    static func hora(_ data: Date, calendario: Calendar) -> String {
        let partes = calendario.dateComponents([.hour, .minute], from: data)
        return String(format: "%02d:%02d", partes.hour ?? 0, partes.minute ?? 0)
    }
}
