import Foundation

/// Plano contratado.
///
/// Os tetos são os que o site vende, e é de lá que eles vêm: a página de planos
/// é o contrato com quem assinou. `ferramentas/conferir-promessas.py` lê os
/// cartões de `site/index.html` e compara com o que está declarado aqui — mexer
/// num teto só no código é recusar no aplicativo uma unidade que a fatura já
/// cobrou, e mexer só no site é o contrário.
///
/// Quem manda no plano é o servidor. O aplicativo guarda o último valor
/// conhecido porque a cozinha trabalha sem sinal, e não é a hora de descobrir
/// que não dá para cadastrar por causa da rede.
public enum Plano: String, Codable, CaseIterable, Sendable {
    case essencial
    case profissional
    case rede

    /// Rótulo e tetos numa linha só, na mesma ordem do construtor do Kotlin.
    ///
    /// A tupla existe para os três números do contrato ficarem lado a lado nos
    /// dois idiomas: é assim que `conferir-promessas.py` consegue ler os dois
    /// arquivos e o site com o mesmo cuidado.
    private var contrato: (rotulo: String, maximoDeUnidades: Int?, maximoDeProfissionais: Int?) {
        switch self {
        case .essencial:
            return (rotulo: "Essencial", maximoDeUnidades: 10, maximoDeProfissionais: 1)
        case .profissional:
            return (rotulo: "Profissional", maximoDeUnidades: 60, maximoDeProfissionais: 5)
        case .rede:
            return (rotulo: "Rede", maximoDeUnidades: nil, maximoDeProfissionais: nil)
        }
    }

    public var rotulo: String { contrato.rotulo }

    public var maximoDeUnidades: Int? { contrato.maximoDeUnidades }

    public var maximoDeProfissionais: Int? { contrato.maximoDeProfissionais }

    /// Plano vindo do servidor. Nome desconhecido cai no menor.
    ///
    /// Errar para cima liberaria cadastro que a assinatura não cobre, e a
    /// cobrança viria depois — descobrir o teto na fatura é pior do que
    /// descobri-lo na tela.
    public static func de(_ bruto: String?) -> Plano {
        let chave = (bruto ?? "").lowercased().filter { $0.isLetter || $0.isNumber }
        return allCases.first { $0.rawValue == chave } ?? .essencial
    }
}

/// O quanto do plano já está gasto.
///
/// A conta mora no núcleo por causa da frase, não do número: a recusa é lida por
/// quem estava tentando crescer, e precisa ser a mesma no iPhone e no Android.
/// Também precisa ser consultada antes de a tela de cadastro abrir — descobrir o
/// teto depois de preencher CNPJ, endereço e responsável é o jeito mais rápido
/// de fazer alguém desistir do produto justamente no dia em que decidiu
/// contratar mais.
public struct UsoDoPlano: Hashable, Codable, Sendable {
    public let plano: Plano
    public let unidadesAtivas: Int
    public let profissionaisAtivos: Int

    public init(plano: Plano, unidadesAtivas: Int, profissionaisAtivos: Int) {
        self.plano = plano
        self.unidadesAtivas = unidadesAtivas
        self.profissionaisAtivos = profissionaisAtivos
    }

    /// Conta o uso a partir dos perfis da conta.
    ///
    /// O teto de profissionais conta **assento de nutricionista**, e não login.
    /// O site vende "1 profissional, até 10 unidades": o acesso do
    /// estabelecimento vem junto com a unidade, senão o plano Essencial
    /// estouraria no primeiro cliente que quisesse imprimir a própria etiqueta —
    /// que é exatamente a função pela qual ele assinou. O portal do cliente,
    /// pela mesma razão, também não ocupa assento: é leitura.
    ///
    /// A regra fica aqui e não em cada tela porque ela é a mesma conta que o
    /// servidor faz para cobrar. Duas contagens diferentes para o mesmo teto é
    /// como o aplicativo libera um cadastro que a fatura recusa.
    public static func de(plano: Plano, perfisAtivos: [Perfil], unidadesAtivas: Int) -> UsoDoPlano {
        UsoDoPlano(
            plano: plano,
            unidadesAtivas: unidadesAtivas,
            profissionaisAtivos: perfisAtivos.filter(\.ocupaAssento).count
        )
    }

    public var podeCadastrarUnidade: Bool { motivoParaNovaUnidade() == nil }

    public var podeCadastrarProfissional: Bool { motivoParaNovoProfissional() == nil }

    /// Nulo quando cabe. Quando não cabe, é o que aparece na tela.
    public func motivoParaNovaUnidade() -> String? {
        guard let teto = plano.maximoDeUnidades else { return nil }
        guard unidadesAtivas >= teto else { return nil }
        let cabem = Self.contagem(teto, singular: "unidade", plural: "unidades")
        return "O plano \(plano.rotulo) vai até \(cabem) e você já tem \(unidadesAtivas). Mude de plano para incluir outra."
    }

    /// Nulo quando cabe. Quando não cabe, é o que aparece na tela.
    public func motivoParaNovoProfissional() -> String? {
        guard let teto = plano.maximoDeProfissionais else { return nil }
        guard profissionaisAtivos >= teto else { return nil }
        let cabem = Self.contagem(teto, singular: "profissional", plural: "profissionais")
        return "O plano \(plano.rotulo) vai até \(cabem) e você já tem \(profissionaisAtivos). Mude de plano para incluir outro."
    }

    /// `7 de 10 unidades` — e só `104 unidades` no plano sem teto.
    public func rotuloDeUnidades() -> String {
        Self.rotuloDeUso(
            atual: unidadesAtivas,
            teto: plano.maximoDeUnidades,
            singular: "unidade",
            plural: "unidades"
        )
    }

    /// `3 de 5 profissionais` — e só `12 profissionais` no plano sem teto.
    public func rotuloDeProfissionais() -> String {
        Self.rotuloDeUso(
            atual: profissionaisAtivos,
            teto: plano.maximoDeProfissionais,
            singular: "profissional",
            plural: "profissionais"
        )
    }

    private static func rotuloDeUso(atual: Int, teto: Int?, singular: String, plural: String) -> String {
        let usados = contagem(atual, singular: singular, plural: plural)
        guard let teto else { return usados }
        let cabem = contagem(teto, singular: singular, plural: plural)
        return "\(atual) de \(cabem)"
    }

    private static func contagem(_ quantidade: Int, singular: String, plural: String) -> String {
        quantidade == 1 ? "1 \(singular)" : "\(quantidade) \(plural)"
    }
}
