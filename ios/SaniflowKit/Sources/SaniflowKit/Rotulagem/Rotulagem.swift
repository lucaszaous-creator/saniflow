import Foundation

/// Valores diários de referência usados no cálculo do %VD da tabela nutricional.
///
/// A tabela é um parâmetro, não uma constante espalhada pelo código: quando a
/// ANVISA revisa os valores, a revisão entra em um lugar só e todo rótulo já
/// emitido é recalculado na próxima abertura da ficha.
///
/// ATENÇÃO — os valores abaixo refletem a leitura da IN nº 75/2020 feita na
/// construção do produto e precisam ser conferidos contra o texto vigente por
/// profissional habilitado antes de qualquer rótulo ir para impressão.
public struct ValoresDiariosDeReferencia: Hashable, Sendable {
    public let versao: String
    public let valorEnergeticoKcal: Double
    public let carboidratosTotaisG: Double
    public let acucaresAdicionadosG: Double
    public let proteinasG: Double
    public let gordurasTotaisG: Double
    public let gordurasSaturadasG: Double
    public let fibraAlimentarG: Double
    public let sodioMg: Double

    /// Adulto, dieta de 2.000 kcal.
    public static let in75de2020 = ValoresDiariosDeReferencia(
        versao: "IN 75/2020 · adulto · 2.000 kcal",
        valorEnergeticoKcal: 2000,
        carboidratosTotaisG: 300,
        acucaresAdicionadosG: 50,
        proteinasG: 50,
        gordurasTotaisG: 55,
        gordurasSaturadasG: 22,
        fibraAlimentarG: 25,
        sodioMg: 2000
    )

    public static let padrao = in75de2020
}

/// Arredondamento da tabela nutricional.
///
/// A regra de declaração não é a regra de cálculo: internamente tudo é feito com
/// a precisão do insumo, e o arredondamento acontece só na hora de escrever a
/// linha do rótulo. Fazer o contrário faz o erro crescer a cada ingrediente.
public enum ArredondamentoDeRotulo {

    /// Energia em kcal: sempre inteiro.
    public static func energia(_ kcal: Double) -> Double { kcal.rounded() }

    /// Nutriente em gramas. Abaixo do limiar declara-se zero; até 10 g uma casa
    /// decimal; acima disso, inteiro.
    public static func gramas(_ valor: Double) -> Double {
        switch valor {
        case ..<0.5: 0
        case ..<10: (valor * 10).rounded() / 10
        default: valor.rounded()
        }
    }

    /// Sódio em miligramas, em degraus que evitam falsa precisão.
    public static func sodio(_ mg: Double) -> Double {
        switch mg {
        case ..<5: 0
        case ...140: (mg / 5).rounded() * 5
        default: (mg / 10).rounded() * 10
        }
    }

    /// %VD é sempre inteiro.
    public static func percentualDiario(_ valor: Double, referencia: Double) -> Int {
        referencia <= 0 ? 0 : Int((valor * 100 / referencia).rounded())
    }

    /// `97`, `1,2`, `0` — número como aparece na coluna do rótulo.
    public static func formata(_ valor: Double) -> String {
        let arredondado = (valor * 10).rounded() / 10
        if arredondado == arredondado.rounded(.down) {
            return String(Int(arredondado))
        }
        return String(format: "%.1f", arredondado).replacingOccurrences(of: ".", with: ",")
    }
}

public enum ModeloDeTabela: String, CaseIterable, Sendable {
    case vertical, horizontal

    public var rotulo: String {
        switch self {
        case .vertical: "Vertical"
        case .horizontal: "Horizontal"
        }
    }
}

/// Uma linha da tabela nutricional já pronta para desenho.
public struct LinhaNutricional: Hashable, Sendable, Identifiable {
    public let nutriente: String
    public let unidade: String
    public let por100: Double
    public let porPorcao: Double
    /// `nil` quando o nutriente não tem valor diário estabelecido.
    public let percentualDiario: Int?
    public let destaque: Bool
    public let recuada: Bool

    public var id: String { nutriente }

    public var textoPor100: String { "\(ArredondamentoDeRotulo.formata(por100)) \(unidade)" }
    public var textoPorPorcao: String { "\(ArredondamentoDeRotulo.formata(porPorcao)) \(unidade)" }
    public var textoPercentual: String { percentualDiario.map { "\($0)%" } ?? "—" }
}

/// Tabela nutricional calculada a partir da ficha técnica.
///
/// A tabela nunca é digitada: mudou um ingrediente da ficha, a tabela sai
/// diferente na próxima abertura. É essa amarração que o site promete quando diz
/// que a rotulagem e o custo se atualizam juntos.
public struct TabelaNutricional: Sendable {
    public let nomeDaPreparacao: String
    public let versaoDaFicha: Int
    public let porcoesPorEmbalagem: Int
    public let porcao: Quantidade
    public let medidaCaseira: String?
    public let modelo: ModeloDeTabela
    public let linhas: [LinhaNutricional]
    public let valoresDiarios: ValoresDiariosDeReferencia
    public let notaDeRodape: String

    public static let notaPadrao =
        "*Percentual de valores diários com base em dieta de 2.000 kcal ou 8.400 kJ. " +
        "Seus valores diários podem ser maiores ou menores dependendo de suas necessidades energéticas."

    /// `Porção de 200 g (1 concha)`
    public var cabecalhoDaPorcao: String {
        let base = "Porção de \(porcao.formatada())"
        return medidaCaseira.map { "\(base) (\($0))" } ?? base
    }

    /// `Porções por embalagem: 40 porções`
    public var cabecalhoDasPorcoes: String {
        "Porções por embalagem: \(porcoesPorEmbalagem) " +
            (porcoesPorEmbalagem == 1 ? "porção" : "porções")
    }

    public static func de(
        ficha: FichaCalculada,
        modelo: ModeloDeTabela = .vertical,
        medidaCaseira: String? = nil,
        valoresDiarios: ValoresDiariosDeReferencia = .padrao
    ) -> TabelaNutricional {
        TabelaNutricional(
            nomeDaPreparacao: ficha.ficha.nome,
            versaoDaFicha: ficha.ficha.versao,
            porcoesPorEmbalagem: ficha.ficha.porcoes,
            porcao: ficha.ficha.pesoDaPorcao,
            medidaCaseira: medidaCaseira,
            modelo: modelo,
            linhas: linhas(
                por100: ficha.composicaoPor100,
                porPorcao: ficha.composicaoPorPorcao,
                vd: valoresDiarios
            ),
            valoresDiarios: valoresDiarios,
            notaDeRodape: notaPadrao
        )
    }

    /// As dez linhas obrigatórias, na ordem em que devem aparecer.
    ///
    /// Açúcares e gorduras específicas entram recuadas sob o nutriente que as
    /// contém, como manda a diagramação do rótulo brasileiro.
    public static func linhas(
        por100: ComposicaoNutricional,
        porPorcao: ComposicaoNutricional,
        vd: ValoresDiariosDeReferencia
    ) -> [LinhaNutricional] {
        [
            LinhaNutricional(
                nutriente: "Valor energético", unidade: "kcal",
                por100: ArredondamentoDeRotulo.energia(por100.valorEnergeticoKcal),
                porPorcao: ArredondamentoDeRotulo.energia(porPorcao.valorEnergeticoKcal),
                percentualDiario: ArredondamentoDeRotulo.percentualDiario(
                    porPorcao.valorEnergeticoKcal, referencia: vd.valorEnergeticoKcal
                ),
                destaque: true, recuada: false
            ),
            LinhaNutricional(
                nutriente: "Carboidratos totais", unidade: "g",
                por100: ArredondamentoDeRotulo.gramas(por100.carboidratosTotaisG),
                porPorcao: ArredondamentoDeRotulo.gramas(porPorcao.carboidratosTotaisG),
                percentualDiario: ArredondamentoDeRotulo.percentualDiario(
                    porPorcao.carboidratosTotaisG, referencia: vd.carboidratosTotaisG
                ),
                destaque: false, recuada: false
            ),
            LinhaNutricional(
                nutriente: "Açúcares totais", unidade: "g",
                por100: ArredondamentoDeRotulo.gramas(por100.acucaresTotaisG),
                porPorcao: ArredondamentoDeRotulo.gramas(porPorcao.acucaresTotaisG),
                percentualDiario: nil, destaque: false, recuada: true
            ),
            LinhaNutricional(
                nutriente: "Açúcares adicionados", unidade: "g",
                por100: ArredondamentoDeRotulo.gramas(por100.acucaresAdicionadosG),
                porPorcao: ArredondamentoDeRotulo.gramas(porPorcao.acucaresAdicionadosG),
                percentualDiario: ArredondamentoDeRotulo.percentualDiario(
                    porPorcao.acucaresAdicionadosG, referencia: vd.acucaresAdicionadosG
                ),
                destaque: false, recuada: true
            ),
            LinhaNutricional(
                nutriente: "Proteínas", unidade: "g",
                por100: ArredondamentoDeRotulo.gramas(por100.proteinasG),
                porPorcao: ArredondamentoDeRotulo.gramas(porPorcao.proteinasG),
                percentualDiario: ArredondamentoDeRotulo.percentualDiario(
                    porPorcao.proteinasG, referencia: vd.proteinasG
                ),
                destaque: false, recuada: false
            ),
            LinhaNutricional(
                nutriente: "Gorduras totais", unidade: "g",
                por100: ArredondamentoDeRotulo.gramas(por100.gordurasTotaisG),
                porPorcao: ArredondamentoDeRotulo.gramas(porPorcao.gordurasTotaisG),
                percentualDiario: ArredondamentoDeRotulo.percentualDiario(
                    porPorcao.gordurasTotaisG, referencia: vd.gordurasTotaisG
                ),
                destaque: false, recuada: false
            ),
            LinhaNutricional(
                nutriente: "Gorduras saturadas", unidade: "g",
                por100: ArredondamentoDeRotulo.gramas(por100.gordurasSaturadasG),
                porPorcao: ArredondamentoDeRotulo.gramas(porPorcao.gordurasSaturadasG),
                percentualDiario: ArredondamentoDeRotulo.percentualDiario(
                    porPorcao.gordurasSaturadasG, referencia: vd.gordurasSaturadasG
                ),
                destaque: false, recuada: true
            ),
            LinhaNutricional(
                nutriente: "Gorduras trans", unidade: "g",
                por100: ArredondamentoDeRotulo.gramas(por100.gordurasTransG),
                porPorcao: ArredondamentoDeRotulo.gramas(porPorcao.gordurasTransG),
                percentualDiario: nil, destaque: false, recuada: true
            ),
            LinhaNutricional(
                nutriente: "Fibra alimentar", unidade: "g",
                por100: ArredondamentoDeRotulo.gramas(por100.fibraAlimentarG),
                porPorcao: ArredondamentoDeRotulo.gramas(porPorcao.fibraAlimentarG),
                percentualDiario: ArredondamentoDeRotulo.percentualDiario(
                    porPorcao.fibraAlimentarG, referencia: vd.fibraAlimentarG
                ),
                destaque: false, recuada: false
            ),
            LinhaNutricional(
                nutriente: "Sódio", unidade: "mg",
                por100: ArredondamentoDeRotulo.sodio(por100.sodioMg),
                porPorcao: ArredondamentoDeRotulo.sodio(porPorcao.sodioMg),
                percentualDiario: ArredondamentoDeRotulo.percentualDiario(
                    porPorcao.sodioMg, referencia: vd.sodioMg
                ),
                destaque: false, recuada: false
            )
        ]
    }
}

/// Estado físico da preparação — muda o limiar da declaração frontal.
public enum EstadoFisico: Sendable {
    case solido, liquido

    public static func de(rendimento: Quantidade) -> EstadoFisico {
        rendimento.unidade.base == .volume ? .liquido : .solido
    }
}

/// Os três selos de advertência da rotulagem frontal.
public enum SeloFrontal: String, CaseIterable, Sendable {
    case altoEmAcucarAdicionado, altoEmGorduraSaturada, altoEmSodio

    public var texto: String {
        switch self {
        case .altoEmAcucarAdicionado: "ALTO EM AÇÚCAR ADICIONADO"
        case .altoEmGorduraSaturada: "ALTO EM GORDURA SATURADA"
        case .altoEmSodio: "ALTO EM SÓDIO"
        }
    }
}

/// Declaração frontal (a "lupa") conforme a RDC nº 429/2020.
///
/// O limiar é por 100 g em alimento sólido e por 100 ml em líquido — a mesma
/// preparação pode levar selo como creme e não levar como bebida, então o estado
/// físico é obrigatório na entrada e não é adivinhado a partir do nome.
///
/// Escopo: a regra vale para alimento embalado na ausência do consumidor.
/// Preparação porcionada na frente de quem vai comer costuma ficar fora dela. O
/// produto calcula o selo sempre e deixa a decisão de aplicá-lo com quem assina —
/// calcular e não aplicar é reversível, o contrário não é.
public enum DeclaracaoFrontal {

    public struct Limiares: Hashable, Sendable {
        public let acucaresAdicionadosG: Double
        public let gordurasSaturadasG: Double
        public let sodioMg: Double

        public static let solido = Limiares(
            acucaresAdicionadosG: 15, gordurasSaturadasG: 6, sodioMg: 600
        )
        public static let liquido = Limiares(
            acucaresAdicionadosG: 7.5, gordurasSaturadasG: 3, sodioMg: 300
        )

        public static func de(_ estado: EstadoFisico) -> Limiares {
            estado == .solido ? .solido : .liquido
        }
    }

    public struct Resultado: Sendable {
        public let selos: [SeloFrontal]
        public let estado: EstadoFisico
        public let limiares: Limiares
        public let margens: [SeloFrontal: Double]

        public var temSelo: Bool { !selos.isEmpty }

        /// `2 selos aplicáveis · RDC 429/2020`
        public var resumo: String {
            switch selos.count {
            case 0: "Nenhum selo aplicável · RDC 429/2020"
            case 1: "1 selo aplicável · RDC 429/2020"
            default: "\(selos.count) selos aplicáveis · RDC 429/2020"
            }
        }

        /// Nutrientes a menos de 10% do limiar sem ultrapassá-lo.
        ///
        /// Serve de aviso na tela: uma alteração pequena na receita coloca o selo
        /// na embalagem, e é melhor a nutricionista saber disso antes de mandar a
        /// arte para impressão.
        public var quaseNoLimite: [SeloFrontal] {
            SeloFrontal.allCases.filter { selo in
                !selos.contains(selo) && (margens[selo] ?? 0) >= 0.9
            }
        }
    }

    public static func avaliar(por100: ComposicaoNutricional, estado: EstadoFisico) -> Resultado {
        let limiares = Limiares.de(estado)
        let margens: [SeloFrontal: Double] = [
            .altoEmAcucarAdicionado: por100.acucaresAdicionadosG / limiares.acucaresAdicionadosG,
            .altoEmGorduraSaturada: por100.gordurasSaturadasG / limiares.gordurasSaturadasG,
            .altoEmSodio: por100.sodioMg / limiares.sodioMg
        ]
        let selos = SeloFrontal.allCases.filter { (margens[$0] ?? 0) >= 1 }
        return Resultado(selos: selos, estado: estado, limiares: limiares, margens: margens)
    }

    public static func avaliar(ficha: FichaCalculada) -> Resultado {
        avaliar(
            por100: ficha.composicaoPor100,
            estado: EstadoFisico.de(rendimento: ficha.ficha.rendimento)
        )
    }
}

/// Declaração de alergênicos conforme a RDC nº 26/2015, somada à declaração de
/// glúten exigida pela Lei nº 10.674/2003.
///
/// O texto é montado a partir dos insumos da ficha. Ninguém digita a frase —
/// digitar é onde o erro acontece, e um erro aqui é o mais grave que este produto
/// pode cometer.
public enum DeclaracaoDeAlergenicos {

    public struct Resultado: Sendable {
        public let contem: [Alergenico]
        public let podeConter: [Alergenico]
        public let contemGluten: Bool
        public let podeConterGluten: Bool

        public init(
            contem: [Alergenico], podeConter: [Alergenico],
            contemGluten: Bool, podeConterGluten: Bool
        ) {
            self.contem = contem; self.podeConter = podeConter
            self.contemGluten = contemGluten; self.podeConterGluten = podeConterGluten
        }

        /// `ALÉRGICOS: CONTÉM LEITE.`
        public var textoContem: String? {
            contem.isEmpty ? nil : "ALÉRGICOS: CONTÉM " + Self.lista(contem) + "."
        }

        /// `ALÉRGICOS: PODE CONTER SOJA.`
        public var textoPodeConter: String? {
            podeConter.isEmpty ? nil : "ALÉRGICOS: PODE CONTER " + Self.lista(podeConter) + "."
        }

        /// Frase obrigatória de glúten, sempre presente — em um sentido ou no outro.
        public var textoGluten: String {
            if contemGluten { return "CONTÉM GLÚTEN." }
            if podeConterGluten { return "PODE CONTER GLÚTEN." }
            return "NÃO CONTÉM GLÚTEN."
        }

        /// As frases na ordem em que vão para o rótulo.
        public var linhas: [String] {
            [textoContem, textoPodeConter, textoGluten].compactMap { $0 }
        }

        private static func lista(_ alergenicos: [Alergenico]) -> String {
            let nomes = Array(Set(alergenicos.map { $0.rotulo.uppercased() })).sorted()
            guard nomes.count > 1 else { return nomes.first ?? "" }
            return nomes.dropLast().joined(separator: ", ") + " E " + nomes.last!
        }
    }

    public static func de(ficha: FichaCalculada) -> Resultado {
        Resultado(
            contem: ficha.alergenicos.sorted { $0.rotulo < $1.rotulo },
            podeConter: ficha.podeConter.sorted { $0.rotulo < $1.rotulo },
            contemGluten: ficha.alergenicos.contains(where: \.contemGluten),
            podeConterGluten: ficha.podeConter.contains(where: \.contemGluten)
        )
    }
}
