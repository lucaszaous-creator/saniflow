import Foundation
import SaniflowKit

/*
 Rotas de gestão que o aplicativo lê direto do servidor: manutenção (G9) e
 fornecedores (onda 2, item 7). Espelham `ApiDeManutencao.kt` e
 `ApiSaniflow.baixarFornecedores` do Android, com o mesmo token do aparelho.

 Ler funciona sem sinal porque a última resposta fica no aparelho
 (`CopiaLocal`); gravar exige rede e é o servidor quem decide: confere o perfil,
 grava quem e quando pela sessão e devolve a frase pronta em `erro`.
 */

/// Valor do corpo JSON enviado ao servidor. `[String: Any]` não é `Sendable`, e
/// o pedido atravessa do ator principal para a rede.
enum ValorJson: Encodable, Sendable, Equatable {
    case texto(String)
    case numero(Double)
    case inteiro(Int)
    case logico(Bool)
    case nulo

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case let .texto(v): try c.encode(v)
        case let .numero(v): try c.encode(v)
        case let .inteiro(v): try c.encode(v)
        case let .logico(v): try c.encode(v)
        case .nulo: try c.encodeNil()
        }
    }
}

extension ApiSaniflow {

    /// Recusa do servidor com a frase pronta para a tela (`erro`); 401 é sessão vencida, 409 é registro alterado.
    struct FalhaComMensagem: LocalizedError, Equatable {
        let status: Int
        let mensagem: String?
        var errorDescription: String? { mensagem ?? "O servidor respondeu \(status)." }
    }

    private struct RespostaDeErro: Decodable { let erro: String? }
    private struct RespostaDeManutencao: Decodable { let manutencao: ManutencaoRemota }
    private struct RespostaDeFornecedores: Decodable { let fornecedores: [Fornecedor]? }
    private struct PedidoDeManutencao: Encodable {
        let id: String
        let versaoBase: Int64
        let dados: [String: ValorJson]
    }

    private func pedidoAutenticado(_ caminho: String, metodo: String = "GET") async throws -> URLRequest {
        guard let token = await token()?.trimmingCharacters(in: .whitespacesAndNewlines), !token.isEmpty else {
            throw ErroDaApi.sessaoExpirada
        }
        var pedido = URLRequest(url: base.appending(path: caminho))
        pedido.httpMethod = metodo
        pedido.timeoutInterval = 30
        pedido.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        return pedido
    }

    private func conferir(_ dados: Data, _ resposta: URLResponse) throws {
        guard let http = resposta as? HTTPURLResponse else { throw ErroDaApi.respostaInesperada(0) }
        guard http.statusCode == 200 else {
            if http.statusCode == 401 { throw ErroDaApi.sessaoExpirada }
            let frase = (try? JSONDecoder().decode(RespostaDeErro.self, from: dados))?.erro
            throw FalhaComMensagem(status: http.statusCode, mensagem: frase)
        }
    }

    func baixarManutencao() async throws -> ManutencaoRemota {
        let pedido = try await pedidoAutenticado("v1/manutencao")
        let (dados, resposta) = try await sessaoDeRede.data(for: pedido)
        try conferir(dados, resposta)
        return try JSONDecoder().decode(RespostaDeManutencao.self, from: dados).manutencao
    }

    /// O id nasce quando o formulário abre: repetir o envio vira "já aplicado", não um segundo chamado.
    func salvarManutencao(_ area: AreaDeManutencao, id: String, versaoBase: Int64, dados: [String: ValorJson]) async throws {
        guard UUID(uuidString: id) != nil else { throw FalhaDeArquivo.identificador }
        var pedido = try await pedidoAutenticado("v1/manutencao/\(area.rawValue)", metodo: "POST")
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.httpBody = try JSONEncoder().encode(PedidoDeManutencao(id: id, versaoBase: versaoBase, dados: dados))
        let (corpo, resposta) = try await sessaoDeRede.data(for: pedido)
        try conferir(corpo, resposta)
    }

    /// Fornecedores ativos da organização, para guardar no aparelho.
    func baixarFornecedores() async throws -> [Fornecedor] {
        let pedido = try await pedidoAutenticado("v1/fornecedores")
        let (dados, resposta) = try await sessaoDeRede.data(for: pedido)
        try conferir(dados, resposta)
        return try JSONDecoder().decode(RespostaDeFornecedores.self, from: dados).fornecedores ?? []
    }

    private struct RespostaDoMural: Decodable { let mural: MuralRemoto }
    private struct RespostaDeLeitura: Decodable { let leitura: LeituraDoMural }
    private struct PedidoDeLeitura: Encodable { let id: String; let versao: Int64 }

    /// Avisos da consultoria para as unidades da pessoa (item 11).
    func baixarMural() async throws -> MuralRemoto {
        let pedido = try await pedidoAutenticado("v1/mural")
        let (dados, resposta) = try await sessaoDeRede.data(for: pedido)
        try conferir(dados, resposta)
        return try JSONDecoder().decode(RespostaDoMural.self, from: dados).mural
    }

    /// "Li e entendi" na versão que a pessoa leu; o servidor grava a hora.
    func confirmarLeitura(id: String, versao: Int64) async throws -> LeituraDoMural {
        var pedido = try await pedidoAutenticado("v1/mural/lido", metodo: "POST")
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.httpBody = try JSONEncoder().encode(PedidoDeLeitura(id: id, versao: versao))
        let (dados, resposta) = try await sessaoDeRede.data(for: pedido)
        try conferir(dados, resposta)
        return try JSONDecoder().decode(RespostaDeLeitura.self, from: dados).leitura
    }

    private struct RespostaDeTreinamentos: Decodable { let treinamentos: MeusTreinamentos }
    private struct RespostaDaTentativa: Decodable { let resultado: ResultadoDaTentativa }
    /// Só as respostas: a nota, a aprovação e a validade quem calcula é o servidor.
    private struct PedidoDeTentativa: Encodable {
        let id: String
        let cursoId: String
        let cursoVersao: Int
        let respostas: [String: Int]
    }

    /// Situação dos cursos da própria pessoa (`GET /v1/treinamentos`, item 12).
    func baixarTreinamentos() async throws -> MeusTreinamentos {
        let pedido = try await pedidoAutenticado("v1/treinamentos")
        let (dados, resposta) = try await sessaoDeRede.data(for: pedido)
        try conferir(dados, resposta)
        return try JSONDecoder().decode(RespostaDeTreinamentos.self, from: dados).treinamentos
    }

    /// Envia as respostas de um questionário. O id nasceu quando o questionário
    /// abriu: reenviar a mesma tentativa devolve o que já foi registrado.
    func enviarTentativa(_ tentativa: TentativaPendente) async throws -> ResultadoDaTentativa {
        guard UUID(uuidString: tentativa.id) != nil else { throw FalhaDeArquivo.identificador }
        var pedido = try await pedidoAutenticado("v1/treinamentos/tentativas", metodo: "POST")
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.httpBody = try JSONEncoder().encode(PedidoDeTentativa(id: tentativa.id, cursoId: tentativa.cursoId,
                                                                     cursoVersao: tentativa.cursoVersao, respostas: tentativa.respostas))
        let (dados, resposta) = try await sessaoDeRede.data(for: pedido)
        try conferir(dados, resposta)
        return try JSONDecoder().decode(RespostaDaTentativa.self, from: dados).resultado
    }

    /// Sem rede, servidor fora do ar ou sessão vencida: vale guardar a tentativa e
    /// mandar depois. Recusa com frase (resposta incompleta, curso de outra
    /// versão) não vale: a pessoa precisa refazer.
    static func valeTentarDepois(_ erro: Error) -> Bool {
        if erro is URLError { return true }
        if let falha = erro as? FalhaComMensagem { return falha.status >= 500 }
        if let api = erro as? ErroDaApi, case .sessaoExpirada = api { return true }
        return false
    }

    /// Cliente com o token da conta que está no aparelho; nulo em demonstração,
    /// sem servidor configurado ou com a credencial de outra pessoa.
    @MainActor
    static func daConta(_ sessao: Sessao, cofre: Cofre = Cofre()) -> ApiSaniflow? {
        guard sessao.autenticado, !sessao.emDemonstracao, ConfiguracaoDeServidor.atual.url != nil,
              let pessoa = sessao.profissionalId, let credencial = cofre.ler(),
              credencial.profissionalId == pessoa.valor, credencial.valida(em: .now) else { return nil }
        let token = credencial.token
        return ApiSaniflow(token: { token })
    }

    /// Frase para a pessoa: a do servidor, quando houver; sem rede, o que fazer.
    static func fraseDeFalha(_ erro: Error, semRede: String) -> String {
        if let falha = erro as? FalhaComMensagem, let frase = falha.mensagem { return frase }
        if let falha = erro as? FalhaComMensagem, falha.status == 409 { return "Outra pessoa alterou este registro. Recarregue antes de salvar." }
        if let api = erro as? ErroDaApi, case .sessaoExpirada = api { return api.errorDescription ?? semRede }
        return semRede
    }
}
