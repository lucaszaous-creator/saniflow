import Foundation

/// Linguagens de impressora térmica suportadas.
///
/// Não existe biblioteca que fale com todas: a Zebra usa ZPL, a maior parte do
/// mercado usa ESC/POS, modelos portáteis usam CPCL e os mais antigos, EPL. A
/// saída é uma camada interna que recebe o layout e traduz para o dialeto do
/// modelo pareado.
public enum Dialeto: String, Codable, CaseIterable, Sendable {
    case zpl, escPos, cpcl, epl

    public var rotulo: String {
        switch self {
        case .zpl: "ZPL II"
        case .escPos: "ESC/POS"
        case .cpcl: "CPCL"
        case .epl: "EPL2 / PPLB"
        }
    }

    public var aceitaUtf8: Bool { self == .zpl }
}

/// Como a impressora é alcançada.
public enum Transporte: String, Codable, CaseIterable, Sendable {
    case bluetoothClassico, bluetoothLE, wifi, usb

    public var rotulo: String {
        switch self {
        case .bluetoothClassico: "Bluetooth"
        case .bluetoothLE: "Bluetooth LE"
        case .wifi: "Wi-Fi"
        case .usb: "USB"
        }
    }
}

/// Modelo homologado.
///
/// A recomendação do plano técnico é começar com três modelos, um por faixa de
/// preço, e só crescer a lista com demanda real — cada modelo novo exige a
/// impressora física em mãos. Por isso a lista é curta e explícita, e não uma
/// promessa de compatibilidade universal.
public struct ModeloDeImpressora: Hashable, Codable, Sendable {
    public let fabricante: String
    public let modelo: String
    public let dialeto: Dialeto
    public let pontosPorMilimetro: Int
    public let larguraMaximaEmMm: Int
    public let transportes: Set<Transporte>
    public let homologado: Bool

    public init(
        fabricante: String, modelo: String, dialeto: Dialeto,
        pontosPorMilimetro: Int, larguraMaximaEmMm: Int,
        transportes: Set<Transporte>, homologado: Bool = true
    ) {
        self.fabricante = fabricante; self.modelo = modelo; self.dialeto = dialeto
        self.pontosPorMilimetro = pontosPorMilimetro
        self.larguraMaximaEmMm = larguraMaximaEmMm
        self.transportes = transportes; self.homologado = homologado
    }

    public var nome: String { "\(fabricante) \(modelo)" }

    /// Converte milímetros em pontos da cabeça de impressão.
    public func pontos(_ milimetros: Double) -> Int {
        Int((milimetros * Double(pontosPorMilimetro)).rounded())
    }

    /*
     No iPhone só o Bluetooth LE está disponível para acessório de terceiro sem
     participação no programa MFi — o Bluetooth clássico com perfil serial exige
     hardware licenciado. Por isso a lista de transportes de cada modelo é a real
     no iOS, e não a do Android: prometer pareamento que o sistema não permite
     seria vender uma função que trava na cozinha do cliente.
     */
    public static let zebraZD220 = ModeloDeImpressora(
        fabricante: "Zebra", modelo: "ZD220", dialeto: .zpl,
        pontosPorMilimetro: 8, larguraMaximaEmMm: 104, transportes: [.wifi]
    )
    public static let zebraZQ220 = ModeloDeImpressora(
        fabricante: "Zebra", modelo: "ZQ220", dialeto: .cpcl,
        pontosPorMilimetro: 8, larguraMaximaEmMm: 72, transportes: [.bluetoothLE]
    )
    public static let argoxOS214 = ModeloDeImpressora(
        fabricante: "Argox", modelo: "OS-214 plus", dialeto: .epl,
        pontosPorMilimetro: 8, larguraMaximaEmMm: 104, transportes: [.wifi]
    )
    /// Elgin L42 Pro: mesma família da Argox OS-214 plus (PPLA e PPLB; o PPLB
    /// fala os comandos do EPL2). Fora dos homologados até sair uma etiqueta numa
    /// L42 Pro de verdade (igual ao núcleo Kotlin).
    public static let elginL42Pro = ModeloDeImpressora(
        fabricante: "Elgin", modelo: "L42 Pro", dialeto: .epl,
        pontosPorMilimetro: 8, larguraMaximaEmMm: 104, transportes: [.wifi], homologado: false
    )

    /// Impressora fora do catálogo, pela linguagem que ela fala.
    public static func generica(_ dialeto: Dialeto, larguraMaximaEmMm: Int = 104) -> ModeloDeImpressora {
        ModeloDeImpressora(
            fabricante: "Outra impressora", modelo: dialeto.rotulo, dialeto: dialeto,
            pontosPorMilimetro: 8, larguraMaximaEmMm: larguraMaximaEmMm,
            transportes: [.bluetoothLE, .wifi], homologado: false
        )
    }
    public static let brotherRJ2050 = ModeloDeImpressora(
        fabricante: "Brother", modelo: "RJ-2050", dialeto: .escPos,
        pontosPorMilimetro: 8, larguraMaximaEmMm: 48, transportes: [.bluetoothLE]
    )

    /// Catálogo exibido na tela de pareamento.
    public static let homologados: [ModeloDeImpressora] = [
        zebraZD220, zebraZQ220, argoxOS214, elginL42Pro, brotherRJ2050
    ]

    /// Reconhece o modelo pelo nome anunciado no Bluetooth.
    ///
    /// Modelo desconhecido não é recusado: cai em ESC/POS, que é o dialeto mais
    /// difundido, e a tela avisa que a impressora não é homologada.
    public static func reconhecer(_ nomeAnunciado: String) -> ModeloDeImpressora? {
        let nome = nomeAnunciado.uppercased()
        let semEspacos = nome.replacingOccurrences(of: " ", with: "")

        for modelo in homologados {
            let chave = modelo.modelo.uppercased().replacingOccurrences(of: " ", with: "")
            if semEspacos.contains(chave) { return modelo }
        }

        func desconhecido(_ base: ModeloDeImpressora) -> ModeloDeImpressora {
            ModeloDeImpressora(
                fabricante: base.fabricante, modelo: nomeAnunciado, dialeto: base.dialeto,
                pontosPorMilimetro: base.pontosPorMilimetro,
                larguraMaximaEmMm: base.larguraMaximaEmMm,
                transportes: base.transportes, homologado: false
            )
        }

        if nome.contains("ZEBRA") || nome.hasPrefix("ZD") || nome.hasPrefix("ZQ") {
            return desconhecido(zebraZD220)
        }
        if nome.contains("ARGOX") || nome.hasPrefix("OS-") { return desconhecido(argoxOS214) }
        if nome.contains("BROTHER") || nome.hasPrefix("RJ-") || nome.hasPrefix("QL-") {
            return desconhecido(brotherRJ2050)
        }
        if nome.contains("ELGIN") { return desconhecido(elginL42Pro) }
        if nome.contains("PRINTER") || nome.contains("POS") {
            let base = generica(.escPos)
            return ModeloDeImpressora(
                fabricante: base.fabricante, modelo: nomeAnunciado, dialeto: .escPos,
                pontosPorMilimetro: base.pontosPorMilimetro, larguraMaximaEmMm: base.larguraMaximaEmMm,
                transportes: base.transportes, homologado: false
            )
        }
        return nil
    }
}

/// Texto para impressora que não fala UTF-8.
///
/// ESC/POS, CPCL e EPL trabalham com página de código. Onde há CP850 disponível o
/// acento é preservado; onde não há, o texto é transliterado em vez de sair como
/// caractere quebrado — `VALIDADE` importa mais que o til.
public enum TextoDeImpressora {

    private static let substituicoes: [Character: Character] = [
        "á": "a", "à": "a", "â": "a", "ã": "a", "ä": "a",
        "é": "e", "ê": "e", "è": "e", "ë": "e",
        "í": "i", "î": "i", "ì": "i", "ï": "i",
        "ó": "o", "ô": "o", "õ": "o", "ò": "o", "ö": "o",
        "ú": "u", "û": "u", "ù": "u", "ü": "u",
        "ç": "c", "ñ": "n",
        "Á": "A", "À": "A", "Â": "A", "Ã": "A", "Ä": "A",
        "É": "E", "Ê": "E", "È": "E", "Ë": "E",
        "Í": "I", "Î": "I", "Ì": "I", "Ï": "I",
        "Ó": "O", "Ô": "O", "Õ": "O", "Ò": "O", "Ö": "O",
        "Ú": "U", "Û": "U", "Ù": "U", "Ü": "U",
        "Ç": "C", "Ñ": "N"
    ]

    /// Troca o sinal de menos tipográfico e os travessões por equivalentes de 7 bits.
    private static let pontuacao: [Character: Character] = [
        "−": "-", "–": "-", "—": "-",
        "·": "*", "•": "*",
        "\u{201C}": "\"", "\u{201D}": "\"", "\u{2018}": "'", "\u{2019}": "'"
    ]

    public static func transliterar(_ texto: String) -> String {
        var resultado = ""
        resultado.reserveCapacity(texto.count)
        for caractere in texto {
            if let substituto = substituicoes[caractere] ?? pontuacao[caractere] {
                resultado.append(substituto)
            } else if let escalar = caractere.unicodeScalars.first,
                      caractere.unicodeScalars.count == 1,
                      (32...126).contains(escalar.value) {
                resultado.append(caractere)
            } else if caractere == "\n" {
                resultado.append(caractere)
            } else {
                resultado.append(" ")
            }
        }
        return resultado
    }

    /// Normaliza a pontuação tipográfica mantendo os acentos, para dialetos com CP850.
    public static func semPontuacaoTipografica(_ texto: String) -> String {
        String(texto.map { pontuacao[$0] ?? $0 })
    }

    /// Converte para os bytes que a impressora entende.
    ///
    /// `usandoCp850` falso significa que o modelo não tem página de código
    /// utilizável e o texto vai transliterado em ASCII.
    public static func bytes(_ texto: String, usandoCp850: Bool) -> Data {
        guard usandoCp850 else {
            return Data(transliterar(texto).utf8)
        }
        let preparado = semPontuacaoTipografica(texto)
        if let dados = preparado.data(using: .dosLatin1) { return dados }
        return Data(transliterar(preparado).utf8)
    }
}

extension String.Encoding {
    /// CP850 cobre o português e é a página de código mais comum nas térmicas.
    static let dosLatin1 = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(
        CFStringEncoding(CFStringEncodings.dosLatin1.rawValue)
    ))
}
