import Foundation

/// Identificador estável, gerado no aparelho para funcionar sem sinal.
public struct Id: Hashable, Codable, Sendable, CustomStringConvertible {
    public let valor: String

    public init(_ valor: String) { self.valor = valor }

    public static func novo() -> Id { Id(UUID().uuidString) }

    public var description: String { valor }
}

/// Perfil de acesso.
///
/// São dois perfis de trabalho e um de leitura. A nutricionista é quem vai à
/// unidade: conduz a inspeção, cumpre a agenda, responde o checklist e abre
/// unidade nova dentro do que o plano contratado permite. O estabelecimento é
/// quem toca a cozinha todo dia: imprime etiqueta, cadastra produto e
/// equipamento e recebe a não conformidade apontada na visita. O portal do
/// cliente só lê.
///
/// A divisão não é hierarquia, é responsabilidade. Quem aponta a não
/// conformidade não é quem a encerra: encerrar é atestar que o problema saiu da
/// cozinha, e atestar o próprio trabalho é como um apontamento vira "resolvido"
/// sem ninguém ter voltado lá.
public enum Perfil: String, Codable, CaseIterable, Sendable {
    case nutricionista
    case estabelecimento
    case cliente

    public var rotulo: String {
        switch self {
        case .nutricionista: "Nutricionista"
        case .estabelecimento: "Estabelecimento"
        case .cliente: "Portal do cliente"
        }
    }

    /// Quem conduz visita técnica, responde o roteiro e assina o relatório.
    public var conduzVisita: Bool { self == .nutricionista }

    /// Quem enxerga custo de insumo e margem.
    public var veCusto: Bool { self == .nutricionista }

    /// Quem abre unidade nova — dentro do teto do plano, ver ``Plano``.
    public var cadastraUnidade: Bool { self == .nutricionista }

    /// Quem cria e altera produto, equipamento e a regra de validade.
    ///
    /// A regra de validade é o que sai impresso na etiqueta e o que a
    /// fiscalização lê, e por muito tempo ela ficou só com a responsável
    /// técnica. O estabelecimento entra aqui porque é ele quem conhece o
    /// próprio cardápio: manter o cadastro trancado do lado de fora fazia a
    /// cozinha etiquetar no produto errado enquanto esperava a próxima visita —
    /// que é pior do que um prazo revisado tarde.
    public var editaCadastro: Bool { self == .nutricionista || self == .estabelecimento }

    /// Quem imprime e reimprime etiqueta na bancada.
    public var imprimeEtiqueta: Bool { self == .nutricionista || self == .estabelecimento }

    /// Quem recebe o apontamento, responde e anexa a evidência do que foi feito.
    public var respondeNaoConformidade: Bool { self == .nutricionista || self == .estabelecimento }

    /// Quem dá o apontamento por encerrado.
    public var encerraNaoConformidade: Bool { self == .nutricionista }

    /// O portal do cliente é somente leitura.
    public var somenteLeitura: Bool { self == .cliente }

    /// Ocupa um dos assentos contados pelo plano.
    ///
    /// Só a nutricionista. O acesso do estabelecimento vem junto com a unidade e
    /// o portal do cliente é leitura — cobrar assento por eles faria o plano
    /// Essencial estourar no primeiro cliente que quisesse imprimir a própria
    /// etiqueta. Ver ``UsoDoPlano``.
    public var ocupaAssento: Bool { self == .nutricionista }

    /// Como os perfis se chamavam antes de virarem dois.
    private static let heranca: [String: Perfil] = [
        "responsaveltecnica": .nutricionista,
        "equipecozinha": .estabelecimento
    ]

    /// Perfil vindo do servidor ou do disco, incluindo os nomes antigos.
    ///
    /// Nome desconhecido cai em ``cliente``, que é somente leitura. Um perfil
    /// que o servidor passou a emitir e esta versão do aplicativo ainda não
    /// conhece não pode virar permissão de escrita por omissão — e a falha
    /// aparece na cara de quem entrou, com o rótulo trocado na tela, em vez de
    /// virar registro gravado por quem não devia. Os nomes antigos estão
    /// mapeados justamente para essa queda não atingir quem já usava o produto.
    ///
    /// A comparação ignora maiúsculas e sublinhados porque o Kotlin guarda
    /// `EQUIPE_COZINHA` e o Swift guarda `equipeCozinha` para o mesmo perfil:
    /// sem normalizar, a mesma resposta do servidor viraria acesso diferente
    /// conforme o aparelho.
    public static func de(_ bruto: String?) -> Perfil {
        guard let chave = normalizar(bruto) else { return .cliente }
        if let conhecido = allCases.first(where: { normalizar($0.rawValue) == chave }) {
            return conhecido
        }
        return heranca[chave] ?? .cliente
    }

    private static func normalizar(_ bruto: String?) -> String? {
        guard let bruto else { return nil }
        let limpo = bruto.lowercased().filter { $0.isLetter || $0.isNumber }
        return limpo.isEmpty ? nil : limpo
    }
}

/// Módulos do produto, usados no controle de permissão por unidade.
public enum Modulo: String, Codable, CaseIterable, Sendable {
    case etiquetagem, validades, visitas, temperaturas
    case documentos, equipe, fichas, rotulagem, agenda

    public var rotulo: String {
        switch self {
        case .etiquetagem: "Etiquetagem"
        case .validades: "Validades"
        case .visitas: "Visitas técnicas"
        case .temperaturas: "Temperaturas"
        case .documentos: "Documentos"
        case .equipe: "Equipe e carteira"
        case .fichas: "Fichas técnicas"
        case .rotulagem: "Rotulagem nutricional"
        case .agenda: "Agenda e roteiro"
        }
    }
}

/// Tipo de operação atendida — define o roteiro de visita sugerido.
public enum Segmento: String, Codable, CaseIterable, Sendable {
    case cozinhaIndustrial, restaurante, alimentacaoEscolar, hospital
    case padaria, hotelaria, rede, catering

    public var rotulo: String {
        switch self {
        case .cozinhaIndustrial: "Cozinha industrial"
        case .restaurante: "Restaurante"
        case .alimentacaoEscolar: "Alimentação escolar"
        case .hospital: "Hospital"
        case .padaria: "Padaria"
        case .hotelaria: "Hotelaria"
        case .rede: "Rede ou franquia"
        case .catering: "Catering"
        }
    }
}

/// Forma de conservação do manipulado. Determina a regra de validade e o texto da etiqueta.
public enum Conservacao: String, Codable, CaseIterable, Sendable {
    case congelado, resfriado, ambiente, descongelamento

    public var rotulo: String {
        switch self {
        case .congelado: "Congelado"
        case .resfriado: "Resfriado"
        case .ambiente: "Ambiente"
        case .descongelamento: "Descongelamento"
        }
    }

    public var descricaoEtiqueta: String {
        switch self {
        case .congelado: "CONGELADO −18°C"
        case .resfriado: "RESFRIADO 0 A 5°C"
        case .ambiente: "TEMPERATURA AMBIENTE"
        case .descongelamento: "EM DESCONGELAMENTO 0 A 5°C"
        }
    }

    /// As três opções oferecidas na tela de nova etiqueta.
    public static let principais: [Conservacao] = [.congelado, .resfriado, .ambiente]
}

/// Faixa aceitável de temperatura de um equipamento, em graus Celsius.
public struct FaixaTemperatura: Hashable, Codable, Sendable {
    public let minimo: Double?
    public let maximo: Double?

    public init?(minimo: Double?, maximo: Double?) {
        guard minimo != nil || maximo != nil else { return nil }
        if let minimo, let maximo, minimo > maximo { return nil }
        self.minimo = minimo
        self.maximo = maximo
    }

    public func contem(_ leitura: Double) -> Bool {
        (minimo.map { leitura >= $0 } ?? true) && (maximo.map { leitura <= $0 } ?? true)
    }

    /// Distância até a faixa, em graus. Zero quando a leitura está dentro.
    public func desvioEmGraus(_ leitura: Double) -> Double {
        if let minimo, leitura < minimo { return minimo - leitura }
        if let maximo, leitura > maximo { return leitura - maximo }
        return 0
    }

    /// Texto curto, no formato que o aplicativo mostra na lista de equipamentos.
    public var rotulo: String {
        switch (minimo, maximo) {
        case let (.some(min), .some(max)): "\(Self.formata(min)) a \(Self.formata(max))°C"
        case let (.some(min), .none): "mínimo \(Self.formata(min))°C"
        case let (.none, .some(max)): "máximo \(Self.formata(max))°C"
        default: ""
        }
    }

    private static func formata(_ valor: Double) -> String {
        let absoluto = abs(valor)
        let texto = absoluto == absoluto.rounded()
            ? String(Int(absoluto))
            : String(format: "%.1f", absoluto).replacingOccurrences(of: ".", with: ",")
        return valor < 0 ? "−\(texto)" : texto
    }

    public static let congelador = FaixaTemperatura(minimo: -22, maximo: -18)!
    public static let camaraFria = FaixaTemperatura(minimo: 2, maximo: 6)!
    public static let geladeira = FaixaTemperatura(minimo: 2, maximo: 6)!
    public static let balcaoQuente = FaixaTemperatura(minimo: 60, maximo: nil)!
    public static let balcaoFrio = FaixaTemperatura(minimo: nil, maximo: 10)!
}

/// Coordenada gravada junto da foto de não conformidade.
public struct Coordenada: Hashable, Codable, Sendable {
    public let latitude: Double
    public let longitude: Double
    public let precisaoEmMetros: Double?

    public init(latitude: Double, longitude: Double, precisaoEmMetros: Double? = nil) {
        self.latitude = latitude
        self.longitude = longitude
        self.precisaoEmMetros = precisaoEmMetros
    }

    /// Formato exibido sobre a foto: `−23.5505, −46.6333`.
    public var rotulo: String {
        func g(_ valor: Double) -> String {
            let texto = String(format: "%.4f", abs(valor))
            return valor < 0 ? "−\(texto)" : texto
        }
        return "\(g(latitude)), \(g(longitude))"
    }
}

/// Autoria de um registro. Nunca é opcional: é o que sustenta o registro na inspeção.
public struct Autoria: Hashable, Codable, Sendable {
    public let profissionalId: Id
    public let nome: String
    public let registroProfissional: String?
    public let em: Date
    public let onde: Coordenada?

    public init(
        profissionalId: Id,
        nome: String,
        registroProfissional: String? = nil,
        em: Date,
        onde: Coordenada? = nil
    ) {
        self.profissionalId = profissionalId
        self.nome = nome
        self.registroProfissional = registroProfissional
        self.em = em
        self.onde = onde
    }

    /// `A. RIBEIRO · CRN-3 12345`, como sai impresso na etiqueta.
    public var rotuloEtiqueta: String {
        let abreviado = Self.abrevia(nome)
        guard let registro = registroProfissional else { return abreviado }
        return "\(abreviado) · \(registro)"
    }

    private static func abrevia(_ completo: String) -> String {
        let partes = completo.split(whereSeparator: \.isWhitespace)
        guard partes.count > 1, let inicial = partes.first?.first else {
            return completo.uppercased()
        }
        return "\(inicial.uppercased()). \(partes.last!.uppercased())"
    }
}

/// Assinatura coletada na tela ao encerrar a visita.
public struct Assinatura: Hashable, Codable, Sendable {
    public let nomeDeQuemRecebeu: String
    public let cargo: String?
    public let tracadoPng: Data?
    public let coletadaEm: Date

    public init(nomeDeQuemRecebeu: String, cargo: String? = nil, tracadoPng: Data? = nil, coletadaEm: Date) {
        self.nomeDeQuemRecebeu = nomeDeQuemRecebeu
        self.cargo = cargo
        self.tracadoPng = tracadoPng
        self.coletadaEm = coletadaEm
    }
}

/// Referência a um arquivo guardado no aparelho até a sincronização.
public struct Anexo: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let caminhoLocal: String
    public let tipo: String
    public let capturadoEm: Date
    public let onde: Coordenada?
    public let enviado: Bool

    public init(
        id: Id = .novo(),
        caminhoLocal: String,
        tipo: String = "image/jpeg",
        capturadoEm: Date,
        onde: Coordenada? = nil,
        enviado: Bool = false
    ) {
        self.id = id
        self.caminhoLocal = caminhoLocal
        self.tipo = tipo
        self.capturadoEm = capturadoEm
        self.onde = onde
        self.enviado = enviado
    }
}

/// Turno de trabalho — a rotina de medição de temperatura é por turno.
public enum Turno: String, Codable, CaseIterable, Sendable {
    case manha, tarde, noite

    public var rotulo: String {
        switch self {
        case .manha: "Manhã"
        case .tarde: "Tarde"
        case .noite: "Noite"
        }
    }

    public static func de(hora: Int) -> Turno {
        switch hora {
        case ..<12: .manha
        case ..<18: .tarde
        default: .noite
        }
    }
}

/// Gravidade de um apontamento, com o prazo sugerido correspondente.
public enum Gravidade: String, Codable, CaseIterable, Sendable {
    case baixa, media, alta

    public var rotulo: String {
        switch self {
        case .baixa: "Baixa"
        case .media: "Média"
        case .alta: "Alta"
        }
    }

    public var prazoSugeridoEmDias: Int {
        switch self {
        case .baixa: 30
        case .media: 15
        case .alta: 3
        }
    }
}

/// Resposta possível a um item do roteiro.
public enum RespostaDeItem: String, Codable, CaseIterable, Sendable {
    case conforme, naoConforme, naoSeAplica

    public var rotulo: String {
        switch self {
        case .conforme: "Conforme"
        case .naoConforme: "Não conforme"
        case .naoSeAplica: "N/A"
        }
    }
}

// MARK: - Formatação brasileira

/// Datas do produto usam sempre o formato brasileiro, montado à mão.
///
/// `DateFormatter` respeitaria a região do aparelho, e um iPhone configurado em
/// inglês passaria a imprimir `08/26/2026` na etiqueta — o que inverte dia e mês
/// num documento que a fiscalização lê.
public enum FormatoBr {

    private static var calendario: Calendar {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = .current
        return calendario
    }

    /// `26/08/2026`
    public static func data(_ data: Date) -> String {
        let p = calendario.dateComponents([.day, .month, .year], from: data)
        return String(format: "%02d/%02d/%04d", p.day ?? 0, p.month ?? 0, p.year ?? 0)
    }

    /// `26/08 14:20`
    public static func curto(_ data: Date) -> String {
        let p = calendario.dateComponents([.day, .month, .hour, .minute], from: data)
        return String(format: "%02d/%02d %02d:%02d", p.day ?? 0, p.month ?? 0, p.hour ?? 0, p.minute ?? 0)
    }

    /// `26/08/2026 · 14:20`
    public static func completo(_ data: Date) -> String {
        let p = calendario.dateComponents([.day, .month, .year, .hour, .minute], from: data)
        return String(
            format: "%02d/%02d/%04d · %02d:%02d",
            p.day ?? 0, p.month ?? 0, p.year ?? 0, p.hour ?? 0, p.minute ?? 0
        )
    }

    /// `14:20`
    public static func hora(_ data: Date) -> String {
        let p = calendario.dateComponents([.hour, .minute], from: data)
        return String(format: "%02d:%02d", p.hour ?? 0, p.minute ?? 0)
    }

    /// `−19°C`, `4°C` — com o sinal de menos tipográfico usado nas telas.
    public static func temperatura(_ valor: Double, casas: Int = 0) -> String {
        let texto = String(format: "%.\(casas)f", abs(valor)).replacingOccurrences(of: ".", with: ",")
        return valor < 0 ? "−\(texto)°C" : "\(texto)°C"
    }
}
