import Foundation

/// Conteúdo de uma etiqueta de manipulado, já resolvido e pronto para desenho.
///
/// O modelo é independente de impressora: quem sabe falar ZPL ou ESC/POS é o
/// dialeto, não a etiqueta. Sem essa separação cada modelo homologado exigiria
/// reescrever o layout, e a lista de compatíveis nunca cresceria.
public struct EtiquetaDeManipulado: Hashable, Sendable {
    public let loteId: Id
    public let nomeDaUnidade: String
    public let nomeDoProduto: String
    public let manipuladoEm: Date
    public let venceEm: Date
    public let conservacao: Conservacao
    public let codigoDoLote: String
    public let responsavel: String
    public let normas: String
    public let quantidade: String?
    public let urlDoQr: String

    public static let baseDoQr = "https://app.saniflow.com.br/l/"

    public init(
        loteId: Id, nomeDaUnidade: String, nomeDoProduto: String, manipuladoEm: Date,
        venceEm: Date, conservacao: Conservacao, codigoDoLote: String, responsavel: String,
        normas: String = "RDC 216/2004", quantidade: String? = nil, urlDoQr: String
    ) {
        self.loteId = loteId; self.nomeDaUnidade = nomeDaUnidade
        self.nomeDoProduto = nomeDoProduto; self.manipuladoEm = manipuladoEm
        self.venceEm = venceEm; self.conservacao = conservacao
        self.codigoDoLote = codigoDoLote; self.responsavel = responsavel
        self.normas = normas; self.quantidade = quantidade; self.urlDoQr = urlDoQr
    }

    public init(
        lote: Lote,
        nomeDaUnidade: String,
        autoria: Autoria? = nil,
        normas: String = "RDC 216/2004"
    ) {
        self.init(
            loteId: lote.id,
            nomeDaUnidade: nomeDaUnidade,
            nomeDoProduto: lote.nomeDoProduto,
            manipuladoEm: lote.validade.manipuladoEm,
            venceEm: lote.validade.venceEm,
            conservacao: lote.validade.conservacao,
            codigoDoLote: lote.codigo,
            responsavel: (autoria ?? lote.autoria).rotuloEtiqueta,
            normas: normas,
            quantidade: Self.formataQuantidade(lote.quantidade, lote.unidadeDeMedida),
            urlDoQr: Self.baseDoQr + lote.id.valor
        )
    }

    /// `MANIPULAÇÃO 26/08/2026 · 14:20`
    public var linhaDeManipulacao: String { FormatoBr.completo(manipuladoEm) }

    /// Validade em dia cheio; o horário só aparece quando o prazo é contado em horas.
    public var linhaDeValidade: String {
        let partes = Calendar.brasileiro.dateComponents([.hour, .minute], from: venceEm)
        if partes.hour == 23 && partes.minute == 59 { return FormatoBr.data(venceEm) }
        return FormatoBr.completo(venceEm)
    }

    private static func formataQuantidade(_ valor: Double, _ unidade: String) -> String {
        if valor == valor.rounded() { return "\(Int(valor)) \(unidade)" }
        return String(format: "%.2f", valor).replacingOccurrences(of: ".", with: ",") + " " + unidade
    }
}

/// Conferência antes de imprimir.
///
/// A promessa do site é que a etiqueta sai com produto, manipulação, validade,
/// lote e responsável preenchidos. Etiqueta incompleta é pior que etiqueta
/// nenhuma: ela parece registro e não sustenta autuação, então a impressão é
/// barrada aqui e não no visual da tela.
public enum ConferenciaDeEtiqueta {

    public struct Falta: Hashable, Sendable {
        public let campo: String
        public let motivo: String
    }

    public static func faltas(_ etiqueta: EtiquetaDeManipulado) -> [Falta] {
        var faltas: [Falta] = []

        if etiqueta.nomeDoProduto.isEmpty {
            faltas.append(Falta(campo: "produto", motivo: "Produto sem nome"))
        }
        if etiqueta.codigoDoLote.isEmpty {
            faltas.append(Falta(campo: "lote", motivo: "Lote não gerado"))
        }
        if etiqueta.responsavel.isEmpty {
            faltas.append(Falta(campo: "responsável", motivo: "Responsável técnico não identificado"))
        }
        if etiqueta.nomeDaUnidade.isEmpty {
            faltas.append(Falta(campo: "unidade", motivo: "Unidade não identificada"))
        }
        if etiqueta.venceEm <= etiqueta.manipuladoEm {
            faltas.append(Falta(campo: "validade", motivo: "Validade anterior ou igual à manipulação"))
        }
        if etiqueta.urlDoQr.isEmpty {
            faltas.append(Falta(campo: "qr", motivo: "QR sem destino"))
        }
        return faltas
    }

    public static func podeImprimir(_ etiqueta: EtiquetaDeManipulado) -> Bool {
        faltas(etiqueta).isEmpty
    }
}

/// Reimpressão.
///
/// Reimprimir não apaga a emissão anterior: registra um evento novo apontando
/// para o mesmo lote. Se três cópias da mesma etiqueta aparecerem em câmaras
/// diferentes, o histórico explica por quê.
public enum MotivoDeReimpressao: String, Codable, CaseIterable, Sendable {
    case etiquetaDanificada, etiquetaDescolou, fracionamento, erroDeImpressao, outro

    public var rotulo: String {
        switch self {
        case .etiquetaDanificada: "Etiqueta danificada"
        case .etiquetaDescolou: "Etiqueta descolou"
        case .fracionamento: "Fracionamento do lote"
        case .erroDeImpressao: "Falha na impressão"
        case .outro: "Outro"
        }
    }
}
