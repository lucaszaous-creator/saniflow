import Foundation

/// Recuperação de senha dentro do aplicativo. Espelho de `Recuperacao.kt`.
///
/// Duas etapas: pedir o link por e-mail e, ao abrir o link, criar a nova senha.
/// As regras repetem as da API (`/v1/acesso/redefinir`) para recusar no aparelho,
/// com a frase certa, a senha que o servidor recusaria sem explicar o motivo.

/// Onde a frase do erro aparece.
public enum CampoDeRecuperacao: String, Sendable {
    case email, senha, confirmacao, nenhum
}

/// O que impede a recuperação de seguir.
public enum ErroDeRecuperacao: String, CaseIterable, Sendable {
    case emailVazio, emailSemFormato
    case senhaCurta, senhaLonga, senhaFraca, confirmacaoDiferente
    case linkExpirado, senhaRecusada, muitasTentativas, semRede, servidorIndisponivel

    public var campo: CampoDeRecuperacao {
        switch self {
        case .emailVazio, .emailSemFormato: .email
        case .senhaCurta, .senhaLonga, .senhaFraca: .senha
        case .confirmacaoDiferente: .confirmacao
        case .linkExpirado, .senhaRecusada, .muitasTentativas, .semRede, .servidorIndisponivel: .nenhum
        }
    }

    public var mensagem: String {
        switch self {
        case .emailVazio: ErroDeEntrada.emailVazio.mensagem
        case .emailSemFormato: ErroDeEntrada.emailSemFormato.mensagem
        case .senhaCurta: "A nova senha precisa de pelo menos 12 caracteres."
        case .senhaLonga: "A nova senha pode ter no máximo 128 caracteres."
        case .senhaFraca: "Use letra maiúscula, letra minúscula, número e símbolo."
        case .confirmacaoDiferente: "As duas senhas não são iguais."
        case .linkExpirado: "Este link expirou ou já foi utilizado. Peça um novo link."
        case .senhaRecusada: "Não foi possível definir esta senha. Peça outro link e escolha uma senha diferente."
        case .muitasTentativas: "Muitas tentativas seguidas. Espere alguns minutos e tente de novo."
        case .semRede: "Sem conexão agora. A recuperação de senha precisa de rede."
        case .servidorIndisponivel: ErroDeEntrada.servidorIndisponivel.mensagem
        }
    }
}

public enum ValidacaoDeRecuperacao {
    public static let tamanhoMinimoDaNovaSenha = 12
    public static let tamanhoMaximoDaNovaSenha = 128

    public static func validarEmail(_ email: String) -> [ErroDeRecuperacao] {
        let limpo = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if limpo.isEmpty { return [.emailVazio] }
        if !ValidacaoDeEntrada.pareceEmail(limpo) { return [.emailSemFormato] }
        return []
    }

    public static func validarNovaSenha(_ senha: String, confirmacao: String) -> [ErroDeRecuperacao] {
        var erros: [ErroDeRecuperacao] = []
        if senha.count < tamanhoMinimoDaNovaSenha {
            erros.append(.senhaCurta)
        } else if senha.count > tamanhoMaximoDaNovaSenha {
            erros.append(.senhaLonga)
        } else if !forte(senha) {
            erros.append(.senhaFraca)
        }
        if erros.isEmpty && senha != confirmacao { erros.append(.confirmacaoDiferente) }
        return erros
    }

    /// Mesmo critério da API: minúscula, maiúscula, número e algo fora de A–Z/0–9.
    private static func forte(_ senha: String) -> Bool {
        func ascii(_ c: Character, _ de: Character, _ ate: Character) -> Bool { c >= de && c <= ate }
        return senha.contains { ascii($0, "a", "z") } && senha.contains { ascii($0, "A", "Z") }
            && senha.contains { ascii($0, "0", "9") }
            && senha.contains { !ascii($0, "a", "z") && !ascii($0, "A", "Z") && !ascii($0, "0", "9") }
    }
}

/// Link de recuperação aberto pelo e-mail.
///
/// Forma: `https://<portal>/redefinir-senha/#recovery_token=<token>`. O token vem
/// no fragmento, que o navegador nunca envia ao servidor; aqui ele só é lido.
public enum LinkDeRecuperacao {
    public static let caminho = "/redefinir-senha/"

    public static func token(de url: String) -> String? {
        let partes = url.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)
        let semFragmento = String(partes.first ?? "")
        let fragmento = partes.count > 1 ? String(partes[1]) : ""
        guard semFragmento.hasPrefix("https://") else { return nil }
        let endereco = semFragmento.dropFirst("https://".count)
        let caminhoDoLink = endereco.firstIndex(of: "/").map { "/" + endereco[endereco.index(after: $0)...] } ?? "/"
        guard caminhoDoLink.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) == caminho
        else { return nil }
        guard let par = fragmento.split(separator: "&").first(where: { $0.hasPrefix("recovery_token=") }) else { return nil }
        let token = String(par.dropFirst("recovery_token=".count))
        let permitidos = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-")
        guard (20...512).contains(token.count), token.unicodeScalars.allSatisfy(permitidos.contains) else { return nil }
        return token
    }
}
