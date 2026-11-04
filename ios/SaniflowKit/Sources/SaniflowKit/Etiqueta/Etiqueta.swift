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
    public let timeZone: String
    /// Congelado: prazo da regra DESCONGELAMENTO do produto, impresso como "após descongelar".
    public let aposDescongelar: PrazoDaEtiqueta?
    /// Descongelamento: quando o lote de origem foi congelado.
    public let congeladoEm: Date?

    public static let baseDoQr = "https://app.bopra.example/l/"

    public init(
        loteId: Id, nomeDaUnidade: String, nomeDoProduto: String, manipuladoEm: Date,
        venceEm: Date, conservacao: Conservacao, codigoDoLote: String, responsavel: String,
        normas: String = NormasDaEtiqueta.federal, quantidade: String? = nil, urlDoQr: String, timeZone: String = TimeZone.current.identifier,
        aposDescongelar: PrazoDaEtiqueta? = nil, congeladoEm: Date? = nil
    ) {
        self.loteId = loteId; self.nomeDaUnidade = nomeDaUnidade
        self.nomeDoProduto = nomeDoProduto; self.manipuladoEm = manipuladoEm
        self.venceEm = venceEm; self.conservacao = conservacao
        self.codigoDoLote = codigoDoLote; self.responsavel = responsavel
        self.normas = normas; self.quantidade = quantidade; self.urlDoQr = urlDoQr
        self.timeZone = timeZone
        self.aposDescongelar = aposDescongelar; self.congeladoEm = congeladoEm
    }

    public init(
        lote: Lote,
        nomeDaUnidade: String,
        autoria: Autoria? = nil,
        normas: String = NormasDaEtiqueta.federal,
        timeZone: String = TimeZone.current.identifier,
        aposDescongelar: PrazoDaEtiqueta? = nil,
        congeladoEm: Date? = nil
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
            urlDoQr: Self.baseDoQr + lote.id.valor, timeZone: timeZone,
            aposDescongelar: aposDescongelar, congeladoEm: congeladoEm
        )
    }

    /// `MANIPULAÇÃO 26/08/2026 · 14:20`
    private var calendario: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: timeZone) ?? TimeZone(identifier: "America/Sao_Paulo")!
        return c
    }
    public var linhaDeManipulacao: String { FormatoBr.completo(manipuladoEm, calendario: calendario) }

    /// Validade em dia cheio; o horário só aparece quando o prazo é contado em horas.
    public var linhaDeValidade: String {
        let partes = calendario.dateComponents([.hour, .minute], from: venceEm)
        if partes.hour == 23 && partes.minute == 59 { return FormatoBr.data(venceEm, calendario: calendario) }
        return FormatoBr.completo(venceEm, calendario: calendario)
    }

    /// `26/08/2026`: o dia em que o lote de origem foi congelado.
    public var linhaDoCongelamento: String? { congeladoEm.map { FormatoBr.data($0, calendario: calendario) } }

    private static func formataQuantidade(_ valor: Double, _ unidade: String) -> String {
        if valor == valor.rounded() { return "\(Int(valor)) \(unidade)" }
        return String(format: "%.2f", valor).replacingOccurrences(of: ".", with: ",") + " " + unidade
    }
}

/// Prazo de uma regra de validade do produto (quantidade e HORAS ou DIAS).
public struct PrazoDaEtiqueta: Hashable, Sendable {
    public let quantidade: Int
    public let unidade: String
    public init(quantidade: Int, unidade: String) { self.quantidade = quantidade; self.unidade = unidade }

    /// `72 H`, `1 DIA`, `3 DIAS`, como no núcleo Kotlin (`EtiquetaEmPdf.prazo`).
    public var texto: String {
        if unidade.uppercased() == "HORAS" { return "\(quantidade) H" }
        return quantidade == 1 ? "1 DIA" : "\(quantidade) DIAS"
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

    /// Os campos que só existem depois de a pessoa confirmar.
    ///
    /// Os dois derivam do lote: o código vem de `GeradorDeLote` e o QR aponta
    /// para o id do registro. Nenhum dos dois é preenchível na tela anterior.
    public static let camposDoLote: Set<String> = ["lote", "qr"]

    /// As faltas que a pré-visualização pode cobrar.
    ///
    /// A prévia é desenhada antes de o lote existir: quem atribui o código é
    /// `GeradorDeLote`, dentro de `etiquetar`, e reservar a sequência só para
    /// mostrá-la obrigaria a devolvê-la quando a pessoa desistisse. Cobrar «Lote
    /// não gerado» ali travaria o único botão capaz de gerá-lo.
    ///
    /// O que a prévia cobra é o resto — produto, validade, responsável e unidade
    /// —, e é o mesmo `faltas` que continua barrando a impressão de verdade em
    /// `FilaDeImpressao.enfileirar`, já com o lote na mão.
    public static func faltasAntesDoLote(_ etiqueta: EtiquetaDeManipulado) -> [Falta] {
        faltas(etiqueta).filter { !camposDoLote.contains($0.campo) }
    }

    public static func podeConfirmar(_ etiqueta: EtiquetaDeManipulado) -> Bool {
        faltasAntesDoLote(etiqueta).isEmpty
    }
}

/// As normas citadas no rodapé da etiqueta.
///
/// A federal vale em todo o país; a estadual vem da unidade, porque é a
/// vigilância do estado que a cobra. O site imprime «RDC 216/2004 · CVS 5/2013»
/// porque a unidade do exemplo é paulista — imprimir a CVS numa cozinha de outro
/// estado seria citar norma que não se aplica, num documento que existe para
/// sustentar autuação.
public enum NormasDaEtiqueta {

    public static let federal = "RDC 216/2004"

    /// Norma sanitária estadual, por UF. Cresce conforme o produto é vendido.
    private static let estaduais = ["SP": "CVS 5/2013"]

    public static func para(uf: String?) -> String {
        guard let sigla = uf?.trimmingCharacters(in: .whitespaces).uppercased(),
              let estadual = estaduais[sigla]
        else { return federal }
        return "\(federal) · \(estadual)"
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
