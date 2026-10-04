import BackgroundTasks
import Foundation
import SwiftData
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
    private var enviando = false
    private static var profissionaisEmEnvio: Set<String> = []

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
            let envio = Task { @MainActor in
                let sincronizacao = criar()
                let sucesso = await sincronizacao.enviarPendentes()
                sincronizacao.agendar()
                tarefa.setTaskCompleted(success: sucesso && !Task.isCancelled)
            }
            tarefa.expirationHandler = { envio.cancel() }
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
        guard ConfiguracaoDeServidor.atual.url != nil else { return false }
        guard !enviando else { return false }
        enviando = true
        defer { enviando = false }
        guard !sessao.emDemonstracao,
              let profissionalId = sessao.profissionalId?.valor,
              var credencial = Cofre().ler(), credencial.profissionalId == profissionalId
        else { return true }
        guard !Self.profissionaisEmEnvio.contains(profissionalId) else { return false }
        Self.profissionaisEmEnvio.insert(profissionalId)
        defer { Self.profissionaisEmEnvio.remove(profissionalId) }
        if credencial.precisaRenovar(em: .now, folga: 120), credencial.renovacao != nil {
            do {
                let renovada = try await api.renovar(credencial)
                guard sessao.profissionalId?.valor == profissionalId, Cofre().ler()?.token == credencial.token,
                      renovada.profissionalId == profissionalId, Cofre().guardar(renovada) else { return false }
                credencial = renovada
            } catch { if !credencial.valida(em: .now) { return false } }
        }
        guard credencial.valida(em: .now) else { return false }
        let tokenDaConta = credencial.token
        let cliente = ApiSaniflow(base: api.base, token: { tokenDaConta }, sessaoDeRede: api.sessaoDeRede)
        var trilhaConfirmada = true
        do {
            let autor = profissionalId
            var consulta = FetchDescriptor<EventoDeTrilhaLocal>(predicate: #Predicate { $0.pendente && $0.autorId == autor }, sortBy: [SortDescriptor(\.registradoEm)])
            consulta.fetchLimit = 200
            let eventos = try repositorio.contexto.fetch(consulta)
            if !eventos.isEmpty {
                try await cliente.enviarTrilha(eventos.map(\.dominio))
                for evento in eventos { evento.pendente = false }
                try repositorio.contexto.save()
                trilhaConfirmada = try repositorio.contexto.fetchCount(FetchDescriptor<EventoDeTrilhaLocal>(predicate: #Predicate { $0.pendente && $0.autorId == autor })) == 0
            }
        } catch { trilhaConfirmada = false }

        let criacoesDeVisita = FilaDeSaida.proximoLote(repositorio.alteracoesPendentes().filter {
            $0.autoria.profissionalId.valor == profissionalId && $0.entidade == .visita && $0.tipo == .criacao
        }, agora: .now)
        if !criacoesDeVisita.isEmpty {
            do {
                let pais = try await cliente.enviar(criacoesDeVisita)
                repositorio.confirmarAlteracoes(pais.aceitos, enviadas: criacoesDeVisita)
                let faltantes = criacoesDeVisita.map(\.id.valor).filter { !pais.aceitos.contains($0) }
                for id in faltantes { repositorio.registrarFalhaDeEnvio([id], erro: pais.recusados.first { $0.id == id }?.motivo ?? "Visita não confirmada.", em: .now) }
                if !faltantes.isEmpty { return false }
            } catch { repositorio.registrarFalhaDeEnvio(criacoesDeVisita.map(\.id.valor), erro: error.localizedDescription, em: .now); return false }
        }
        let arquivos = SincronizadorDeAnexos(repositorio: repositorio, sessao: sessao, api: cliente)
        let anexosEnviados = await arquivos.enviar(profissionalId: profissionalId)
        let fila = repositorio.alteracoesPendentes()
        let daConta = fila.filter { $0.autoria.profissionalId.valor == profissionalId }
        let semReserva = Repositorio.bloqueiosDeLotesSemReserva(daConta)
        if !semReserva.isEmpty { repositorio.registrarFalhaDeEnvio(Array(semReserva), erro: Repositorio.motivoLoteSemReserva, em: .now) }
        let pendentes = daConta.filter { !semReserva.contains($0.id.valor) }
        guard !pendentes.isEmpty else {
            let atualizou = await atualizar(cliente, profissionalId: profissionalId, trilhaConfirmada: trilhaConfirmada)
            return trilhaConfirmada && atualizou && anexosEnviados && semReserva.isEmpty
        }

        let lote = FilaDeSaida.proximoLote(
            FilaDeSaida.colapsarCadastros(pendentes),
            agora: .now
        ).filter { arquivos.dependenciasEnviadas($0) }
        guard !lote.isEmpty else { return false }

        do {
            let resposta = try await cliente.enviar(lote)
            repositorio.confirmarAlteracoes(resposta.aceitos, enviadas: lote, filaAntes: pendentes)
            let faltantes = Set(lote.map(\.id.valor)).subtracting(resposta.aceitos)
            for id in faltantes {
                repositorio.registrarFalhaDeEnvio([id], erro: resposta.recusados.first { $0.id == id }?.motivo ?? "Servidor não confirmou o registro.", em: .now)
            }
            let atualizou = await atualizar(cliente, profissionalId: profissionalId, trilhaConfirmada: trilhaConfirmada)
            return trilhaConfirmada && faltantes.isEmpty && atualizou && anexosEnviados && repositorio.alteracoesPendentes().isEmpty
        } catch {
            repositorio.registrarFalhaDeEnvio(
                lote.map(\.id.valor),
                erro: error.localizedDescription,
                em: .now
            )
            return false
        }
    }

    private func atualizar(_ api: ApiSaniflow, profissionalId: String, trilhaConfirmada: Bool) async -> Bool {
        do {
            let dados = try await api.baixarSnapshot()
            guard !sessao.emDemonstracao, sessao.profissionalId?.valor == profissionalId else { return false }
            try ImportadorDeSnapshot.aplicar(dados, em: repositorio.contexto, profissionalId: profissionalId)
            await repositorio.prepararFaixasDeHoje(sessao: sessao, api: api)
            if let unidade = sessao.unidadeAtual, repositorio.unidade(unidade) == nil { sessao.trocarDeUnidade() }
            let baixou = await SincronizadorDeAnexos(repositorio: repositorio, sessao: sessao, api: api).baixar(profissionalId: profissionalId)
            if baixou, trilhaConfirmada, repositorio.alteracoesPendentes().isEmpty,
               repositorio.buscarModelos(AnexoLocal.self, onde: #Predicate { !$0.enviado }).isEmpty { sessao.registrarSincronizacao(em: .now) }
            return baixou
        } catch { return false }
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
    let sessaoDeRede: URLSession

    init(
        base: URL = ConfiguracaoDeServidor.atual.url ?? ConfiguracaoDeServidor.local,
        token: @escaping @Sendable () async -> String? = { nil },
        sessaoDeRede: URLSession = .shared
    ) {
        self.base = base
        self.token = token
        self.sessaoDeRede = sessaoDeRede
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

    struct RespostaDeEnvio: Decodable {
        let aceitos: [String]
        let recusados: [Recusa]
    }
    struct Recusa: Decodable {
        let id: String
        let motivo: String
        let versaoNoServidor: Int?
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

        let (dados, resposta) = try await sessaoDeRede.data(for: requisicao)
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
    func enviar(_ lote: [AlteracaoPendente]) async throws -> RespostaDeEnvio {
        var pedido = URLRequest(url: base.appending(path: "v1/sincronizacao/alteracoes"))
        pedido.httpMethod = "POST"
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")

        guard let credencial = await token()?.trimmingCharacters(in: .whitespacesAndNewlines),
              !credencial.isEmpty
        else { throw ErroDaApi.sessaoExpirada }
        pedido.setValue("Bearer \(credencial)", forHTTPHeaderField: "Authorization")

        /*
         Trinta segundos de leitura.

         Sinal de cozinha industrial oscila entre uma barra e nenhuma. Um tempo
         limite curto transforma conexão ruim em falha e faz a fila queimar
         tentativas à toa.
         */
        pedido.timeoutInterval = 30

        pedido.httpBody = try JSONEncoder().encode(
            try lote.map {
                AlteracaoParaEnvio(
                    id: $0.id.valor,
                    entidade: $0.entidade.rawValue,
                    registroId: $0.registroId.valor,
                    tipo: $0.tipo.rawValue,
                    corpo: try CorpoDeSincronizacao.preparar($0.corpo, entidade: $0.entidade),
                    criadaEmMillis: Int($0.criadaEm.timeIntervalSince1970 * 1000),
                    autorId: $0.autoria.profissionalId.valor,
                    versaoBase: $0.versaoBase
                )
            }
        )

        let (dados, resposta) = try await sessaoDeRede.data(for: pedido)
        guard let http = resposta as? HTTPURLResponse else {
            throw ErroDaApi.respostaInesperada(0)
        }

        switch http.statusCode {
        case 200, 202:
            let resposta = try JSONDecoder().decode(RespostaDeEnvio.self, from: dados)
            let enviados = Set(lote.map(\.id.valor))
            let aceitos = Array(Set(resposta.aceitos).intersection(enviados))
            guard resposta.recusados.allSatisfy({ !aceitos.contains($0.id) }) else { throw ErroDaApi.respostaInesperada(0) }
            return RespostaDeEnvio(aceitos: aceitos, recusados: resposta.recusados.filter { enviados.contains($0.id) })
        case 401:
            throw ErroDaApi.sessaoExpirada
        default:
            throw ErroDaApi.respostaInesperada(http.statusCode)
        }
    }

    func baixarSnapshot() async throws -> Data {
        guard let token = await token(), !token.isEmpty else { throw ErroDaApi.sessaoExpirada }
        var pedido = URLRequest(url: base.appending(path: "v1/sincronizacao/snapshot"))
        pedido.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        pedido.timeoutInterval = 30
        let (dados, resposta) = try await sessaoDeRede.data(for: pedido)
        guard let http = resposta as? HTTPURLResponse else { throw ErroDaApi.respostaInesperada(0) }
        guard http.statusCode == 200 else { throw ErroDaApi.respostaInesperada(http.statusCode) }
        return dados
    }

    func enviarTrilha(_ eventos: [EventoDeTrilha]) async throws {
        guard let token = await token(), !token.isEmpty else { throw ErroDaApi.sessaoExpirada }
        var pedido = URLRequest(url: base.appending(path: "v1/sincronizacao/trilha"))
        pedido.httpMethod = "POST"; pedido.timeoutInterval = 30
        pedido.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        let corpo: [[String: Any]] = eventos.map { evento in
            var item: [String: Any] = ["id": evento.id.valor, "entidade": evento.entidade.rawValue, "registroId": evento.registroId.valor,
                "acao": evento.acao.rawValue, "descricao": evento.descricao, "autorId": evento.autoria.profissionalId.valor,
                "autorNome": evento.autoria.nome, "registradoEmMillis": Int(evento.registradoEm.timeIntervalSince1970 * 1000)]
            item["unidadeId"] = evento.unidadeId?.valor; item["latitude"] = evento.autoria.onde?.latitude; item["longitude"] = evento.autoria.onde?.longitude
            item["valorAnterior"] = evento.valorAnterior; item["valorNovo"] = evento.valorNovo; item["corrigeEvento"] = evento.corrigeEvento?.valor
            return item
        }
        pedido.httpBody = try JSONSerialization.data(withJSONObject: corpo)
        let (_, resposta) = try await sessaoDeRede.data(for: pedido)
        guard (resposta as? HTTPURLResponse)?.statusCode == 204 else { throw ErroDaApi.respostaInesperada((resposta as? HTTPURLResponse)?.statusCode ?? 0) }
    }

    func renovar(_ credencial: Credencial) async throws -> Credencial {
        guard let renovacao = credencial.renovacao, !renovacao.isEmpty else { throw ErroDaApi.sessaoExpirada }
        var pedido = URLRequest(url: base.appending(path: "v1/acesso/renovar"))
        pedido.httpMethod = "POST"; pedido.timeoutInterval = 30
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        pedido.httpBody = try JSONSerialization.data(withJSONObject: ["renovacao": renovacao])
        let (dados, resposta) = try await sessaoDeRede.data(for: pedido)
        guard (resposta as? HTTPURLResponse)?.statusCode == 200 else { throw ErroDaApi.sessaoExpirada }
        let corpo = try JSONDecoder().decode(RespostaDeEntrada.self, from: dados)
        return Credencial(token: corpo.token, expiraEm: Date(timeIntervalSince1970: corpo.expiraEmMillis / 1000), profissionalId: corpo.profissionalId, renovacao: corpo.renovacao)
    }

    func sair(_ credencial: Credencial) async {
        var pedido = URLRequest(url: base.appending(path: "v1/acesso/sair"))
        pedido.httpMethod = "POST"; pedido.timeoutInterval = 2.5
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        pedido.setValue("Bearer \(credencial.token)", forHTTPHeaderField: "Authorization")
        pedido.httpBody = try? JSONSerialization.data(withJSONObject: ["renovacao": credencial.renovacao ?? ""])
        _ = try? await sessaoDeRede.data(for: pedido)
    }
}
