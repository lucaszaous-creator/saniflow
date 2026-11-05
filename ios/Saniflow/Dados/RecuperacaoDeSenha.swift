import Foundation
import SaniflowKit

extension ApiSaniflow {

    /// Falha da recuperação no vocabulário do núcleo.
    struct FalhaDeRecuperacao: LocalizedError {
        let motivo: ErroDeRecuperacao
        var errorDescription: String? { motivo.mensagem }
    }

    /// Pede o link de recuperação (`POST /v1/acesso/recuperar`), a mesma chamada
    /// do Android. A resposta é igual com ou sem conta para o e-mail, e o link
    /// leva a `/redefinir-senha/`.
    func pedirRecuperacao(email: String) async throws {
        var pedido = URLRequest(url: base.appending(path: "v1/acesso/recuperar"))
        pedido.httpMethod = "POST"
        pedido.timeoutInterval = 30
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        pedido.httpBody = try JSONSerialization.data(
            withJSONObject: ["email": email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()]
        )
        let (_, resposta) = try await sessaoDeRede.data(for: pedido)
        switch (resposta as? HTTPURLResponse)?.statusCode {
        case 202: return
        case 429: throw FalhaDeRecuperacao(motivo: .muitasTentativas)
        default: throw FalhaDeRecuperacao(motivo: .servidorIndisponivel)
        }
    }
}

/// Pedido de recuperação de senha, como `RepositorioDeAcesso.pedirRecuperacao`
/// do Android: valida no aparelho, chama a API e traduz a falha.
struct RecuperacaoDeSenha {
    let api: ApiSaniflow

    func pedir(email: String) async -> [ErroDeRecuperacao] {
        let locais = ValidacaoDeRecuperacao.validarEmail(email)
        guard locais.isEmpty else { return locais }
        do {
            try await api.pedirRecuperacao(email: email)
            return []
        } catch let falha as ApiSaniflow.FalhaDeRecuperacao {
            return [falha.motivo]
        } catch is URLError {
            // Falha de transporte, como a IOException do Android: sem rede.
            return [.semRede]
        } catch {
            return [.servidorIndisponivel]
        }
    }
}
