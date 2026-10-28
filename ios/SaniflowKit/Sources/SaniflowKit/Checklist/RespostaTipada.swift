import Foundation

/// Traduz o valor dado em campo na resposta que a nota entende.
///
/// A regra mora no domínio, e não na tela, porque app, iOS e servidor precisam
/// chegar ao mesmo resultado: 5,1 °C numa faixa de até 5 °C é não conforme em
/// qualquer um dos três. Espelho de `RespostaTipada.kt`.
public enum RespostaTipada {

    public enum Resultado: Hashable, Sendable {
        case valida(RespostaDeItem, valor: String?)
        case invalida(String)
    }

    public static let sim = "sim"
    public static let nao = "nao"

    public static func classificar(_ item: ItemDeRoteiro, _ bruto: String?) -> Resultado {
        let valor = (bruto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        switch item.tipo {
        case .conformidade:
            return .invalida("Escolha conforme, não conforme ou não se aplica.")

        case .simNao:
            switch valor.lowercased() {
            case sim: return .valida(item.naoConformeQuandoSim ? .naoConforme : .conforme, valor: sim)
            case nao: return .valida(item.naoConformeQuandoSim ? .conforme : .naoConforme, valor: nao)
            default: return .invalida("Responda sim ou não.")
            }

        case .numero:
            guard let numero = Double(valor.replacingOccurrences(of: ",", with: ".")), numero.isFinite else {
                return .invalida("Informe um número, como 4,5.")
            }
            let dentro = item.faixa?.contem(numero) ?? true
            return .valida(dentro ? .conforme : .naoConforme, valor: numeroCanonico(numero))

        case .multiplaEscolha:
            guard let opcao = item.opcoes.first(where: { $0.rotulo == valor }) else {
                return .invalida("Escolha uma das opções.")
            }
            return .valida(opcao.conforme ? .conforme : .naoConforme, valor: opcao.rotulo)

        case .texto:
            if valor.isEmpty { return .invalida("Escreva o registro.") }
            if valor.count > 2_000 { return .invalida("O registro pode ter até 2.000 caracteres.") }
            return .valida(.registrado, valor: valor)

        case .foto:
            return .valida(.registrado, valor: nil)
        }
    }

    /// Confere se uma resposta gravada bate com o item, como o servidor faz.
    public static func coerente(_ item: ItemDeRoteiro, _ resposta: RespostaDeItem, _ valor: String?) -> Bool {
        if resposta == .naoSeAplica { return item.permiteNaoSeAplica && valor == nil }
        switch item.tipo {
        case .conformidade: return valor == nil && resposta != .registrado
        case .foto: return resposta == .registrado
        default:
            if case let .valida(classificada, _) = classificar(item, valor) { return classificada == resposta }
            return false
        }
    }

    /// `4.5`, `5`, `-18`: sem zeros sobrando, sempre com ponto.
    public static func numeroCanonico(_ numero: Double) -> String {
        if numero.truncatingRemainder(dividingBy: 1) == 0, abs(numero) < 1e15 {
            return String(Int64(numero))
        }
        // `String(0.00001)` sai como `1e-05`; o servidor só aceita dígitos e ponto.
        let curto = String(numero)
        return Decimal(string: curto, locale: Locale(identifier: "en_US_POSIX"))?.description ?? curto
    }

    /// Valor gravado para leitura em tela e no PDF: `4,5 °C`, `Sim`.
    public static func rotuloDoValor(_ item: ItemDeRoteiro, _ valor: String?) -> String? {
        guard let valor else { return nil }
        switch item.tipo {
        case .simNao:
            return valor == sim ? "Sim" : "Não"
        case .numero:
            let unidade = item.faixa?.unidade?.trimmingCharacters(in: .whitespaces) ?? ""
            let numero = valor.replacingOccurrences(of: ".", with: ",")
            return unidade.isEmpty ? numero : "\(numero) \(unidade)"
        default:
            return valor
        }
    }
}
