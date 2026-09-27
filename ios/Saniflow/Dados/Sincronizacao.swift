import BackgroundTasks
import Foundation
import SaniflowKit

/// Envio do que foi registrado em campo.
///
/// Roda em `BGTaskScheduler` e não em uma tarefa própria: quem decide quando há
/// rede e bateria é o sistema, e brigar com essa decisão só faz o iOS conceder
/// menos tempo ao aplicativo. A ordem de envio e a espera entre tentativas vêm do
/// núcleo, iguais às do Android.
@MainActor
final class Sincronizacao {

    static let identificadorDaTarefa = "br.com.saniflow.sincronizacao"

    private let repositorio: Repositorio
    private let sessao: Sessao
    private let api: ApiSaniflow

    init(repositorio: Repositorio, sessao: Sessao, api: ApiSaniflow = ApiSaniflow()) {
        self.repositorio = repositorio
        self.sessao = sessao
        self.api = api
    }

    /// Registra a tarefa de fundo. Chamado uma vez, na abertura.
    static func registrar(criar: @escaping @MainActor () -> Sincronizacao) {
        BGTaskScheduler.shared.register(
            forTaskWithIdentifier: identificadorDaTarefa,
            using: nil
        ) { tarefa in
            Task { @MainActor in
                let sincronizacao = criar()
                let sucesso = await sincronizacao.enviarPendentes()
                sincronizacao.agendar()
                tarefa.setTaskCompleted(success: sucesso)
            }
        }
    }

    /// Pede ao sistema uma janela para sincronizar.
    ///
    /// Quinze minutos é uma sugestão, não uma promessa: o iOS decide o momento
    /// pela bateria e pelo uso. Por isso o envio imediato depois de cada registro
    /// cobre a urgência, e esta tarefa cobre o aplicativo fechado.
    func agendar() {
        let pedido = BGProcessingTaskRequest(identifier: Self.identificadorDaTarefa)
        pedido.requiresNetworkConnectivity = true
        pedido.requiresExternalPower = false
        pedido.earliestBeginDate = .now.addingTimeInterval(15 * 60)
        try? BGTaskScheduler.shared.submit(pedido)
    }

    /// Sobe o próximo lote da fila.
    ///
    /// Aceite parcial é normal e esperado: o servidor pode recusar um registro por
    /// conflito de versão e aceitar os outros trinta. Remover da fila só o que foi
    /// aceito é o que evita perder registro de campo por causa de um vizinho
    /// problemático.
    @discardableResult
    func enviarPendentes() async -> Bool {
        guard !sessao.emDemonstracao,
              let profissionalId = sessao.profissionalId?.valor,
              let token = await api.token()?.trimmingCharacters(in: .whitespacesAndNewlines),
              !token.isEmpty
        else { return true }

        let fila = repositorio.alteracoesPendentes()
        let pendentes = fila.filter { $0.autoria.profissionalId.valor == profissionalId }
        guard !pendentes.isEmpty else {
            if fila.isEmpty { sessao.registrarSincronizacao(em: .now) }
            return true
        }

        let lote = FilaDeSaida.proximoLote(
            FilaDeSaida.colapsarCadastros(pendentes),
            agora: .now
        )
        guard !lote.isEmpty else { return false }

        do {
            let aceitos = try await api.enviar(lote)
            repositorio.removerAlteracoes(aceitos)
            sessao.registrarSincronizacao(em: .now)
            return true
        } catch {
            repositorio.registrarFalhaDeEnvio(
                lote.map(\.id.valor),
                erro: error.localizedDescription,
                em: .now
            )
            return false
        }
    }

    /// Situação da fila, exibida no cabeçalho do aplicativo.
    func estado() -> EstadoDaSincronizacao {
        FilaDeSaida.estado(
            repositorio.alteracoesPendentes(),
            ultimaSincronizacao: sessao.ultimaSincronizacao
        )
    }
}

/// Cliente do servidor de sincronização.
///
/// A API é deliberadamente estreita: sobe um lote de alterações e baixa o
/// cadastro. Não há endpoint de leitura de registro de campo, porque o aplicativo
/// lê do banco local — buscar na rede o que já está no aparelho é o caminho mais
/// curto para uma tela que fica girando na câmara fria.
struct ApiSaniflow {

    let base: URL
    let token: @Sendable () async -> String?

    init(
        base: URL = URL(string: "https://api.saniflow.com.br")!,
        token: @escaping @Sendable () async -> String? = { nil }
    ) {
        self.base = base
        self.token = token
    }

    private struct AlteracaoParaEnvio: Encodable {
        let id: String
        let entidade: String
        let registroId: String
        let tipo: String
        let corpo: String
        let criadaEmMillis: Int
        let autorId: String
        let versaoBase: Int?
    }

    private struct RespostaDeEnvio: Decodable {
        let aceitos: [String]
    }

    private struct PedidoDeEntradaJson: Encodable {
        let email: String
        let senha: String
    }

    private struct RespostaDeEntrada: Decodable {
        let token: String
        let expiraEmMillis: Double
        let profissionalId: String
        let nome: String
        let registroProfissional: String?
        let perfil: String
        let renovacao: String?
    }

    /// O que a entrada devolve: credencial para o cofre e perfil para a sessão.
    struct Entrada {
        let credencial: Credencial
        let nome: String
        let registroProfissional: String?
        let perfilBruto: String
    }

    /// Falha com o vocabulário do núcleo, para a tela não traduzir código HTTP.
    struct FalhaDeEntrada: LocalizedError {
        let motivo: ErroDeEntrada
        var errorDescription: String? { motivo.mensagem }
    }

    /// Entrada com e-mail e senha.
    ///
    /// É a única chamada do aplicativo que exige rede: sem credencial não há o
    /// que sincronizar depois. O erro devolvido é do vocabulário do núcleo, e não
    /// o código HTTP cru, porque é ele que a tela mostra — e a tela precisa dizer
    /// "e-mail ou senha não conferem", não "401".
    func entrar(_ pedido: PedidoDeEntrada) async throws -> Entrada {
        let limpo = pedido.normalizado()
        var requisicao = URLRequest(url: base.appending(path: "v1/acesso/entrar"))
        requisicao.httpMethod = "POST"
        requisicao.setValue("application/json", forHTTPHeaderField: "Content-Type")
        requisicao.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        requisicao.timeoutInterval = 30
        requisicao.httpBody = try JSONEncoder().encode(
            PedidoDeEntradaJson(email: limpo.email, senha: limpo.senha)
        )

        let (dados, resposta) = try await URLSession.shared.data(for: requisicao)
        guard let http = resposta as? HTTPURLResponse else {
            throw FalhaDeEntrada(motivo: .servidorIndisponivel)
        }

        switch http.statusCode {
        case 200:
            guard let corpo = try? JSONDecoder().decode(RespostaDeEntrada.self, from: dados) else {
                throw FalhaDeEntrada(motivo: .servidorIndisponivel)
            }
            return Entrada(
                credencial: Credencial(
                    token: corpo.token,
                    expiraEm: Date(timeIntervalSince1970: corpo.expiraEmMillis / 1000),
                    profissionalId: corpo.profissionalId,
                    renovacao: corpo.renovacao
                ),
                nome: corpo.nome,
                registroProfissional: corpo.registroProfissional,
                perfilBruto: corpo.perfil
            )
        case 401, 403:
            throw FalhaDeEntrada(motivo: .credencialRecusada)
        default:
            throw FalhaDeEntrada(motivo: .servidorIndisponivel)
        }
    }

    enum ErroDaApi: LocalizedError {
        case sessaoExpirada
        case respostaInesperada(Int)

        var errorDescription: String? {
            switch self {
            case .sessaoExpirada:
                "Sessão expirada. Entre novamente para retomar a sincronização."
            case let .respostaInesperada(codigo):
                "O servidor respondeu \(codigo)."
            }
        }
    }

    /// Sobe um lote e devolve os ids aceitos.
    func enviar(_ lote: [AlteracaoPendente]) async throws -> [String] {
        var pedido = URLRequest(url: base.appending(path: "v1/sincronizacao/alteracoes"))
        pedido.httpMethod = "POST"
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")

        guard let credencial = await token()?.trimmingCharacters(in: .whitespacesAndNewlines),
              !credencial.isEmpty
        else { throw ErroDaApi.sessaoExpirada }
        pedido.setValue("Bearer \\(credencial)", forHTTPHeaderField: "Authorization")

        /*
         Trinta segundos de leitura.

         Sinal de cozinha industrial oscila entre uma barra e nenhuma. Um tempo
         limite curto transforma conexão ruim em falha e faz a fila queimar
         tentativas à toa.
         */
        pedido.timeoutInterval = 30

        pedido.httpBody = try JSONEncoder().encode(
            lote.map {
                AlteracaoParaEnvio(
                    id: $0.id.valor,
                    entidade: $0.entidade.rawValue,
                    registroId: $0.registroId.valor,
                    tipo: $0.tipo.rawValue,
                    corpo: $0.corpo,
                    criadaEmMillis: Int($0.criadaEm.timeIntervalSince1970 * 1000),
                    autorId: $0.autoria.profissionalId.valor,
                    versaoBase: $0.versaoBase
                )
            }
        )

        let (dados, resposta) = try await URLSession.shared.data(for: pedido)
        guard let http = resposta as? HTTPURLResponse else {
            throw ErroDaApi.respostaInesperada(0)
        }

        switch http.statusCode {
        case 200, 202:
            return try JSONDecoder().decode(RespostaDeEnvio.self, from: dados).aceitos
        case 401:
            throw ErroDaApi.sessaoExpirada
        default:
            throw ErroDaApi.respostaInesperada(http.statusCode)
        }
    }
}
