import Foundation

/*
 Entrada no aplicativo.

 Espelho de `core/acesso/Entrada.kt`. A validação mora aqui, e não na tela, por
 dois motivos. O primeiro é o de sempre: o iPhone e o Android precisam recusar
 exatamente a mesma senha, com exatamente a mesma frase. O segundo é que a
 mensagem de erro de entrada é a primeira coisa que alguém lê do produto, e
 frase de erro escrita duas vezes vira frase de erro diferente na terceira
 alteração.
 */

/// O que a pessoa digitou na tela de entrada.
public struct PedidoDeEntrada: Hashable, Sendable {
    public let email: String
    public let senha: String

    public init(email: String, senha: String) {
        self.email = email
        self.senha = senha
    }

    /// Normaliza antes de enviar: espaço no fim e maiúscula no e-mail são erro de
    /// digitação, não credencial diferente.
    public func normalizado() -> PedidoDeEntrada {
        PedidoDeEntrada(
            email: email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
            senha: senha
        )
    }
}

public enum CampoDeEntrada: String, Sendable {
    case email, senha, nenhum
}

/// O que impede a entrada de seguir.
///
/// `mensagem` é o que aparece embaixo do campo. Diz o que está errado e o que
/// fazer — nunca só "inválido", que obriga a pessoa a adivinhar qual dos dois
/// campos o aplicativo não gostou.
public enum ErroDeEntrada: String, CaseIterable, Sendable {
    case emailVazio, emailSemFormato, senhaVazia, senhaCurta
    case credencialRecusada, semRede, servidorIndisponivel

    public var campo: CampoDeEntrada {
        switch self {
        case .emailVazio, .emailSemFormato: .email
        case .senhaVazia, .senhaCurta: .senha
        case .credencialRecusada, .semRede, .servidorIndisponivel: .nenhum
        }
    }

    public var mensagem: String {
        switch self {
        case .emailVazio:
            "Informe o e-mail cadastrado."
        case .emailSemFormato:
            "Esse e-mail não parece completo. Confira se falta algo depois do @."
        case .senhaVazia:
            "Informe a senha."
        case .senhaCurta:
            "A senha tem no mínimo 8 caracteres."
        case .credencialRecusada:
            "E-mail ou senha não conferem."
        case .semRede:
            "Sem conexão para entrar agora. A entrada precisa de rede uma vez; depois disso o aplicativo trabalha offline."
        case .servidorIndisponivel:
            "O servidor não respondeu. Tente de novo em alguns minutos."
        }
    }
}

/// Validação do que foi digitado, antes de gastar rede.
///
/// Deliberadamente rasa: confere que há um `@` com algo dos dois lados e um
/// ponto depois dele. Validar e-mail por expressão regular completa é um
/// clássico que recusa endereço legítimo — e quem decide se o endereço existe é
/// o servidor, não o aplicativo.
public enum ValidacaoDeEntrada {

    public static let tamanhoMinimoDaSenha = 8

    public static func validar(_ pedido: PedidoDeEntrada) -> [ErroDeEntrada] {
        let limpo = pedido.normalizado()
        var erros: [ErroDeEntrada] = []

        if limpo.email.isEmpty {
            erros.append(.emailVazio)
        } else if !pareceEmail(limpo.email) {
            erros.append(.emailSemFormato)
        }

        if limpo.senha.isEmpty {
            erros.append(.senhaVazia)
        } else if limpo.senha.count < tamanhoMinimoDaSenha {
            erros.append(.senhaCurta)
        }

        return erros
    }

    public static func pareceEmail(_ valor: String) -> Bool {
        guard valor.filter({ $0 == "@" }).count == 1 else { return false }
        guard !valor.contains(where: \.isWhitespace) else { return false }
        let partes = valor.split(separator: "@", omittingEmptySubsequences: false)
        guard partes.count == 2, !partes[0].isEmpty, !partes[1].isEmpty else { return false }
        let dominio = String(partes[1])
        guard let ponto = dominio.lastIndex(of: ".") else { return false }
        return ponto != dominio.startIndex && dominio.index(after: ponto) != dominio.endIndex
    }
}

/// Credencial de acesso concedida pelo servidor.
///
/// Fica no armazenamento de chaves do sistema — Keychain no iOS, Keystore no
/// Android — e nunca em preferências: celular de cozinha é perdido, emprestado e
/// roubado com frequência, e preferência é um arquivo em disco que qualquer
/// cópia do aparelho carrega junto.
public struct Credencial: Hashable, Codable, Sendable {
    public let token: String
    public let expiraEm: Date
    public let profissionalId: String
    public let renovacao: String?

    /// A renovação é tentada com folga porque a alternativa é a sessão cair no
    /// meio de uma vistoria — e a vistoria é justamente o momento em que a
    /// unidade costuma não ter sinal para reautenticar.
    public static let folgaPadrao: TimeInterval = 2 * 24 * 60 * 60

    public init(token: String, expiraEm: Date, profissionalId: String, renovacao: String? = nil) {
        self.token = token
        self.expiraEm = expiraEm
        self.profissionalId = profissionalId
        self.renovacao = renovacao
    }

    public func valida(em agora: Date) -> Bool { expiraEm > agora }

    public func precisaRenovar(em agora: Date, folga: TimeInterval = Credencial.folgaPadrao) -> Bool {
        expiraEm.addingTimeInterval(-folga) < agora
    }
}
