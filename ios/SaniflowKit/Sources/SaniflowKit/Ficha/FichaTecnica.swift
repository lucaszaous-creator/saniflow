import Foundation

/// Composição nutricional referida a 100 g ou 100 ml.
///
/// Os campos são exatamente os obrigatórios da tabela nutricional brasileira.
/// Não há campo livre: o que não é obrigatório entra como declaração opcional na
/// camada de rotulagem, para que a soma de ingredientes continue significando a
/// mesma coisa em toda a base.
public struct ComposicaoNutricional: Hashable, Codable, Sendable {
    public var valorEnergeticoKcal: Double
    public var carboidratosTotaisG: Double
    public var acucaresTotaisG: Double
    public var acucaresAdicionadosG: Double
    public var proteinasG: Double
    public var gordurasTotaisG: Double
    public var gordurasSaturadasG: Double
    public var gordurasTransG: Double
    public var fibraAlimentarG: Double
    public var sodioMg: Double

    public init(
        valorEnergeticoKcal: Double = 0,
        carboidratosTotaisG: Double = 0,
        acucaresTotaisG: Double = 0,
        acucaresAdicionadosG: Double = 0,
        proteinasG: Double = 0,
        gordurasTotaisG: Double = 0,
        gordurasSaturadasG: Double = 0,
        gordurasTransG: Double = 0,
        fibraAlimentarG: Double = 0,
        sodioMg: Double = 0
    ) {
        self.valorEnergeticoKcal = valorEnergeticoKcal
        self.carboidratosTotaisG = carboidratosTotaisG
        self.acucaresTotaisG = acucaresTotaisG
        self.acucaresAdicionadosG = acucaresAdicionadosG
        self.proteinasG = proteinasG
        self.gordurasTotaisG = gordurasTotaisG
        self.gordurasSaturadasG = gordurasSaturadasG
        self.gordurasTransG = gordurasTransG
        self.fibraAlimentarG = fibraAlimentarG
        self.sodioMg = sodioMg
    }

    public static let zero = ComposicaoNutricional()

    /// Coerência interna do dado declarado.
    ///
    /// Um insumo com mais açúcar adicionado que açúcar total, ou com saturadas e
    /// trans somando mais que a gordura total, está errado no cadastro. A ficha
    /// marca o insumo em vez de propagar o erro para o rótulo.
    public var consistente: Bool {
        acucaresAdicionadosG <= acucaresTotaisG + 1e-6 &&
            gordurasSaturadasG + gordurasTransG <= gordurasTotaisG + 1e-6
    }

    public static func * (composicao: ComposicaoNutricional, fator: Double) -> ComposicaoNutricional {
        ComposicaoNutricional(
            valorEnergeticoKcal: composicao.valorEnergeticoKcal * fator,
            carboidratosTotaisG: composicao.carboidratosTotaisG * fator,
            acucaresTotaisG: composicao.acucaresTotaisG * fator,
            acucaresAdicionadosG: composicao.acucaresAdicionadosG * fator,
            proteinasG: composicao.proteinasG * fator,
            gordurasTotaisG: composicao.gordurasTotaisG * fator,
            gordurasSaturadasG: composicao.gordurasSaturadasG * fator,
            gordurasTransG: composicao.gordurasTransG * fator,
            fibraAlimentarG: composicao.fibraAlimentarG * fator,
            sodioMg: composicao.sodioMg * fator
        )
    }

    public static func + (a: ComposicaoNutricional, b: ComposicaoNutricional) -> ComposicaoNutricional {
        ComposicaoNutricional(
            valorEnergeticoKcal: a.valorEnergeticoKcal + b.valorEnergeticoKcal,
            carboidratosTotaisG: a.carboidratosTotaisG + b.carboidratosTotaisG,
            acucaresTotaisG: a.acucaresTotaisG + b.acucaresTotaisG,
            acucaresAdicionadosG: a.acucaresAdicionadosG + b.acucaresAdicionadosG,
            proteinasG: a.proteinasG + b.proteinasG,
            gordurasTotaisG: a.gordurasTotaisG + b.gordurasTotaisG,
            gordurasSaturadasG: a.gordurasSaturadasG + b.gordurasSaturadasG,
            gordurasTransG: a.gordurasTransG + b.gordurasTransG,
            fibraAlimentarG: a.fibraAlimentarG + b.fibraAlimentarG,
            sodioMg: a.sodioMg + b.sodioMg
        )
    }

    public static func soma(_ valores: [ComposicaoNutricional]) -> ComposicaoNutricional {
        valores.reduce(.zero, +)
    }

    /// Energia calculada pelos fatores de Atwater a partir dos macronutrientes.
    ///
    /// Serve de conferência: quando o valor declarado destoa em mais de 20% do
    /// calculado, a ficha marca o insumo para revisão em vez de deixar o erro se
    /// propagar para o rótulo.
    public var energiaCalculadaKcal: Double {
        let carboDisponivel = max(0, carboidratosTotaisG - fibraAlimentarG)
        return carboDisponivel * 4 + fibraAlimentarG * 2 + proteinasG * 4 + gordurasTotaisG * 9
    }

    public func energiaConsistente(margem: Double = 0.20) -> Bool {
        let calculada = energiaCalculadaKcal
        if valorEnergeticoKcal <= 0 && calculada <= 0 { return true }
        let referencia = max(valorEnergeticoKcal, calculada)
        guard referencia > 0 else { return true }
        return abs(valorEnergeticoKcal - calculada) / referencia <= margem
    }
}

/// Alergênicos de declaração obrigatória, conforme a RDC nº 26/2015.
public enum Alergenico: String, Codable, CaseIterable, Sendable {
    case trigo, centeio, cevada, aveia, triticale
    case crustaceos, ovos, peixes, amendoim, soja, leite
    case amendoa, avela, castanhaDeCaju, castanhaDoBrasil, macadamia
    case nozes, peca, pistache, pinoli, castanhas, latexNatural

    public var rotulo: String {
        switch self {
        case .trigo: "trigo"
        case .centeio: "centeio"
        case .cevada: "cevada"
        case .aveia: "aveia"
        case .triticale: "triticale"
        case .crustaceos: "crustáceos"
        case .ovos: "ovos"
        case .peixes: "peixes"
        case .amendoim: "amendoim"
        case .soja: "soja"
        case .leite: "leite"
        case .amendoa: "amêndoa"
        case .avela: "avelã"
        case .castanhaDeCaju: "castanha-de-caju"
        case .castanhaDoBrasil: "castanha-do-brasil"
        case .macadamia: "macadâmia"
        case .nozes: "nozes"
        case .peca: "pecã"
        case .pistache: "pistache"
        case .pinoli: "pinoli"
        case .castanhas: "castanhas"
        case .latexNatural: "látex natural"
        }
    }

    public var contemGluten: Bool {
        switch self {
        case .trigo, .centeio, .cevada, .aveia, .triticale: true
        default: false
        }
    }
}

public enum OrigemDaComposicao: String, Codable, CaseIterable, Sendable {
    case tabelaPublica, rotuloDoFornecedor, laudoProprio, estimada

    public var rotulo: String {
        switch self {
        case .tabelaPublica: "Tabela de composição de alimentos"
        case .rotuloDoFornecedor: "Rótulo do fornecedor"
        case .laudoProprio: "Laudo laboratorial próprio"
        case .estimada: "Estimada pela equipe técnica"
        }
    }
}

/// Insumo do almoxarifado: o que se compra, com preço, densidade e composição.
public struct Insumo: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let nome: String
    public let preco: Preco
    /// Composição por 100 g ou 100 ml, conforme a base do preço.
    public let composicaoPor100: ComposicaoNutricional
    /// g/ml. Necessária para converter volume em massa sem inventar equivalência.
    public let densidade: Double
    public let alergenicos: Set<Alergenico>
    public let podeConter: Set<Alergenico>
    public let origemDaComposicao: OrigemDaComposicao
    public let referenciaDaComposicao: String?
    public let transgenico: Bool

    public init(
        id: Id = .novo(), nome: String, preco: Preco,
        composicaoPor100: ComposicaoNutricional = .zero, densidade: Double = 1,
        alergenicos: Set<Alergenico> = [], podeConter: Set<Alergenico> = [],
        origemDaComposicao: OrigemDaComposicao = .tabelaPublica,
        referenciaDaComposicao: String? = nil, transgenico: Bool = false
    ) {
        self.id = id; self.nome = nome; self.preco = preco
        self.composicaoPor100 = composicaoPor100; self.densidade = densidade
        self.alergenicos = alergenicos; self.podeConter = podeConter
        self.origemDaComposicao = origemDaComposicao
        self.referenciaDaComposicao = referenciaDaComposicao; self.transgenico = transgenico
    }
}

/// Ingrediente dentro da preparação.
///
/// A quantidade declarada é a **quantidade bruta**: o que sai do estoque e é
/// pesado. O custo incide sobre ela, porque é ela que se compra. A parte
/// comestível sai do fator de correção — casca de batata custa dinheiro e não
/// vira nutriente, e essa diferença é o que a ficha técnica existe para tornar
/// visível.
public struct IngredienteDaFicha: Hashable, Codable, Sendable {
    public let insumoId: Id
    public let nome: String
    public let quantidadeBruta: Quantidade
    /// Peso bruto dividido pelo peso líquido. 1,0 quando não há perda de limpeza.
    public let fatorDeCorrecao: Double
    public let observacao: String?

    public init?(
        insumoId: Id, nome: String, quantidadeBruta: Quantidade,
        fatorDeCorrecao: Double = 1, observacao: String? = nil
    ) {
        guard fatorDeCorrecao >= 1 else { return nil }
        self.insumoId = insumoId; self.nome = nome
        self.quantidadeBruta = quantidadeBruta
        self.fatorDeCorrecao = fatorDeCorrecao; self.observacao = observacao
    }

    /// Parte comestível, que é o que entra no cálculo nutricional.
    public var quantidadeLiquida: Quantidade { quantidadeBruta * (1 / fatorDeCorrecao) }

    public func custo(insumo: Insumo) -> Dinheiro {
        insumo.preco.custo(de: quantidadeBruta, densidade: insumo.densidade)
    }

    /// Contribuição nutricional da parte comestível deste ingrediente.
    public func composicao(insumo: Insumo) -> ComposicaoNutricional {
        let emCentoDaBase: Double
        switch insumo.preco.por.unidade.base {
        case .massa:
            emCentoDaBase = quantidadeLiquida
                .convertida(para: .grama, densidade: insumo.densidade)?.valor ?? 0
        case .volume:
            emCentoDaBase = quantidadeLiquida
                .convertida(para: .mililitro, densidade: insumo.densidade)?.valor ?? 0
        case .contagem:
            emCentoDaBase = quantidadeLiquida.valor * 100
        }
        return insumo.composicaoPor100 * (emCentoDaBase / 100)
    }
}

public struct PassoDePreparo: Hashable, Codable, Sendable, Identifiable {
    public let ordem: Int
    public let descricao: String
    public let pontoCritico: Bool

    public var id: Int { ordem }

    public init(ordem: Int, descricao: String, pontoCritico: Bool = false) {
        self.ordem = ordem; self.descricao = descricao; self.pontoCritico = pontoCritico
    }
}

/// Ficha técnica de preparação.
///
/// Versionada: alterar ingrediente não sobrescreve a ficha, cria a versão
/// seguinte. Relatórios antigos continuam apontando para a versão vigente quando
/// a produção aconteceu.
public struct FichaTecnica: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id
    public let nome: String
    public let tipo: String?
    public let versao: Int
    public let porcoes: Int
    /// Rendimento final da preparação, depois da cocção.
    public let rendimento: Quantidade
    public let tempoDePreparoEmMinutos: Int?
    public let conservacao: Conservacao
    public let validadeEmDias: Int?
    public let ingredientes: [IngredienteDaFicha]
    public let modoDePreparo: [PassoDePreparo]
    public let utensilios: [String]
    public let atualizadaEm: Date?

    public init?(
        id: Id = .novo(), unidadeId: Id, nome: String, tipo: String? = nil, versao: Int = 1,
        porcoes: Int, rendimento: Quantidade, tempoDePreparoEmMinutos: Int? = nil,
        conservacao: Conservacao = .resfriado, validadeEmDias: Int? = nil,
        ingredientes: [IngredienteDaFicha] = [], modoDePreparo: [PassoDePreparo] = [],
        utensilios: [String] = [], atualizadaEm: Date? = nil
    ) {
        guard porcoes > 0, rendimento.valor > 0 else { return nil }
        self.id = id; self.unidadeId = unidadeId; self.nome = nome; self.tipo = tipo
        self.versao = versao; self.porcoes = porcoes; self.rendimento = rendimento
        self.tempoDePreparoEmMinutos = tempoDePreparoEmMinutos
        self.conservacao = conservacao; self.validadeEmDias = validadeEmDias
        self.ingredientes = ingredientes; self.modoDePreparo = modoDePreparo
        self.utensilios = utensilios; self.atualizadaEm = atualizadaEm
    }

    /// Peso de uma porção, derivado do rendimento — não é digitado à mão.
    public var pesoDaPorcao: Quantidade {
        Quantidade(rendimento.valor / Double(porcoes), rendimento.unidade)
    }
}

/// Ficha com os insumos já resolvidos: é o que a tela e o relatório consomem.
public struct FichaCalculada: Sendable {

    public struct LinhaDeIngrediente: Hashable, Sendable, Identifiable {
        public let ingrediente: IngredienteDaFicha
        public let insumo: Insumo?
        public let custo: Dinheiro
        public let composicao: ComposicaoNutricional

        public var id: String { ingrediente.insumoId.valor }

        /// Insumo apagado do cadastro depois de a ficha ter sido escrita.
        public var insumoAusente: Bool { insumo == nil }
    }

    public let ficha: FichaTecnica
    public let linhas: [LinhaDeIngrediente]

    public init(ficha: FichaTecnica, insumos: [Id: Insumo]) {
        self.ficha = ficha
        self.linhas = ficha.ingredientes.map { ingrediente in
            let insumo = insumos[ingrediente.insumoId]
            return LinhaDeIngrediente(
                ingrediente: ingrediente,
                insumo: insumo,
                custo: insumo.map { ingrediente.custo(insumo: $0) } ?? .zero,
                composicao: insumo.map { ingrediente.composicao(insumo: $0) } ?? .zero
            )
        }
    }

    /// Ingredientes cujo insumo sumiu do cadastro: o custo mostrado está incompleto.
    public var ingredientesSemInsumo: [LinhaDeIngrediente] { linhas.filter(\.insumoAusente) }

    public var custoTotal: Dinheiro { .soma(linhas.map(\.custo)) }

    public var custoPorPorcao: Dinheiro { custoTotal / ficha.porcoes }

    /// Fator de correção médio ponderado pelo peso bruto de cada ingrediente.
    public var fatorDeCorrecaoMedio: Double {
        let bruto = ficha.ingredientes.reduce(0.0) { $0 + $1.quantidadeBruta.naBase }
        let liquido = ficha.ingredientes.reduce(0.0) { $0 + $1.quantidadeLiquida.naBase }
        return liquido <= 0 ? 1 : bruto / liquido
    }

    /// Preço de venda sugerido pelo índice de custo desejado (CMV).
    public func precoSugerido(cmvAlvo: Double = 0.30) -> Dinheiro {
        guard cmvAlvo > 0, cmvAlvo < 1 else { return custoPorPorcao }
        return custoPorPorcao * (1 / cmvAlvo)
    }

    /// Soma nutricional de toda a preparação, na parte comestível.
    public var composicaoTotal: ComposicaoNutricional {
        .soma(linhas.map(\.composicao))
    }

    /// Composição por 100 g do produto pronto.
    ///
    /// Divide pelo rendimento final, não pela soma dos ingredientes: a água que
    /// evapora na cocção concentra o alimento, e ignorar isso subdeclara o rótulo.
    public var composicaoPor100: ComposicaoNutricional {
        let rendimentoEmBase = ficha.rendimento.naBase
        guard rendimentoEmBase > 0 else { return .zero }
        return composicaoTotal * (100 / rendimentoEmBase)
    }

    public var composicaoPorPorcao: ComposicaoNutricional {
        composicaoPor100 * (ficha.pesoDaPorcao.naBase / 100)
    }

    /// Alergênicos presentes, reunidos de todos os insumos.
    public var alergenicos: Set<Alergenico> {
        Set(linhas.compactMap(\.insumo).flatMap(\.alergenicos))
    }

    public var podeConter: Set<Alergenico> {
        Set(linhas.compactMap(\.insumo).flatMap(\.podeConter)).subtracting(alergenicos)
    }

    public var contemTransgenico: Bool {
        linhas.compactMap(\.insumo).contains(where: \.transgenico)
    }

    /// Insumos cuja energia declarada destoa dos macronutrientes.
    public var insumosParaRevisar: [Insumo] {
        linhas.compactMap(\.insumo).filter { !$0.composicaoPor100.energiaConsistente() }
    }

    /// Perda ou ganho de peso entre a soma do que entra e o que rende.
    public var fatorDeCoccao: Double {
        let liquido = ficha.ingredientes.reduce(0.0) { $0 + $1.quantidadeLiquida.naBase }
        return liquido <= 0 ? 1 : ficha.rendimento.naBase / liquido
    }
}
