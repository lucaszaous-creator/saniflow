import Foundation
import SwiftData
import Security
import SaniflowKit

struct PedidoDeFaixa: Codable, Sendable {
    let unidadeId: String
    let deviceId: String
    let data: String
    let requestId: String
}

struct ReservaDeFaixa: Codable, Sendable {
    let reservaId: String
    let unidadeId: String
    let data: String
    let inicio: Int
    let fim: Int
    let timeZone: String
    init(reservaId: String, unidadeId: String, data: String, inicio: Int, fim: Int, timeZone: String = "America/Sao_Paulo") {
        self.reservaId = reservaId; self.unidadeId = unidadeId; self.data = data
        self.inicio = inicio; self.fim = fim; self.timeZone = timeZone
    }
    func validar(_ pedido: PedidoDeFaixa) throws {
        guard TimeZone(identifier: timeZone) != nil, UUID(uuidString: reservaId) != nil, unidadeId.lowercased() == pedido.unidadeId.lowercased(),
              data == pedido.data, inicio >= 1, inicio <= 999, fim >= inicio, fim <= 999, fim - inicio < 99
        else { throw FalhaDeFaixa.invalida }
    }
}

enum FalhaDeFaixa: LocalizedError {
    case invalida, conexao, esgotada, semPermissao, data, conta, armazenamento
    var errorDescription: String? {
        switch self {
        case .invalida: "O servidor não confirmou uma faixa válida. Tente novamente."
        case .conexao: "Conecte-se para reservar códigos de lote antes de emitir uma etiqueta."
        case .esgotada: "Os 999 códigos de lote desta unidade já foram reservados para este dia."
        case .semPermissao: "Sua conta não pode reservar lotes nesta unidade."
        case .data: "A data do lote deve estar entre hoje e os próximos sete dias da unidade."
        case .conta: "A conta mudou durante a reserva. Tente novamente."
        case .armazenamento: "Não foi possível guardar a reserva neste aparelho."
        }
    }
}

extension ApiSaniflow {
    func reservarFaixa(_ corpo: PedidoDeFaixa) async throws -> ReservaDeFaixa {
        guard let bearer = await token(), !bearer.isEmpty else { throw FalhaDeFaixa.conexao }
        var pedido = URLRequest(url: base.appending(path: "v1/lotes/faixa"))
        pedido.httpMethod = "POST"; pedido.timeoutInterval = 15
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization")
        pedido.httpBody = try JSONEncoder().encode(corpo)
        let dados: Data, resposta: URLResponse
        do { (dados, resposta) = try await sessaoDeRede.data(for: pedido) }
        catch is CancellationError { throw CancellationError() }
        catch { throw FalhaDeFaixa.conexao }
        guard let http = resposta as? HTTPURLResponse else { throw FalhaDeFaixa.invalida }
        switch http.statusCode {
        case 200...299: break
        case 409: throw FalhaDeFaixa.esgotada
        case 403: throw FalhaDeFaixa.semPermissao
        case 400: throw FalhaDeFaixa.data
        default: throw FalhaDeFaixa.conexao
        }
        let faixa = try JSONDecoder().decode(ReservaDeFaixa.self, from: dados)
        try faixa.validar(corpo)
        return faixa
    }
}

struct IdentidadeDoAparelho {
    func obter() throws -> String {
        let consulta: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "br.com.saniflow.aparelho", kSecAttrAccount as String: "uuid"]
        func ler() -> String? {
            var objeto: AnyObject?
            var leitura = consulta; leitura[kSecReturnData as String] = true
            guard SecItemCopyMatching(leitura as CFDictionary, &objeto) == errSecSuccess,
                  let dados = objeto as? Data, let texto = String(data: dados, encoding: .utf8),
                  let uuid = UUID(uuidString: texto) else { return nil }
            return uuid.uuidString.lowercased()
        }
        if let atual = ler() { return atual }
        let id = UUID().uuidString.lowercased()
        var item = consulta
        item[kSecValueData as String] = Data(id.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(item as CFDictionary, nil)
        if status == errSecSuccess { return id }
        if status == errSecDuplicateItem, let atual = ler() { return atual }
        throw FalhaDeFaixa.armazenamento
    }
}

@MainActor
final class ReservadorDeFaixas {
    let contexto: ModelContext
    let deviceId: () throws -> String
    let reservar: (PedidoDeFaixa) async throws -> ReservaDeFaixa
    let exigirContaAtiva: () throws -> Void
    let timeZone: String
    init(contexto: ModelContext, deviceId: @escaping () throws -> String,
         reservar: @escaping (PedidoDeFaixa) async throws -> ReservaDeFaixa, exigirContaAtiva: @escaping () throws -> Void,
         timeZone: String = "America/Sao_Paulo") {
        self.contexto = contexto; self.deviceId = deviceId; self.reservar = reservar; self.exigirContaAtiva = exigirContaAtiva
        self.timeZone = timeZone
    }
    static func calendario(_ timeZone: String) -> Calendar {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = TimeZone(identifier: timeZone) ?? TimeZone(identifier: "America/Sao_Paulo")!
        return calendario
    }
    static func dia(_ data: Date, timeZone: String = "America/Sao_Paulo") -> Date { calendario(timeZone).startOfDay(for: data) }
    static func chave(_ unidade: String, _ data: Date, timeZone: String = "America/Sao_Paulo") -> String { "\(unidade):\(dataCivil(data, timeZone: timeZone))" }
    static func dataCivil(_ data: Date, timeZone: String = "America/Sao_Paulo") -> String {
        let formato = DateFormatter(); formato.locale = Locale(identifier: "en_US_POSIX")
        formato.timeZone = calendario(timeZone).timeZone; formato.dateFormat = "yyyy-MM-dd"
        return formato.string(from: data)
    }
    func garantir(unidade: String, data: Date) async throws {
        try exigirContaAtiva()
        guard TimeZone(identifier: timeZone) != nil else { throw FalhaDeFaixa.invalida }
        let aparelho = try deviceId()
        if try Self.aprovada(contexto, unidade: unidade, instante: data, deviceId: aparelho) != nil { return }
        let chave = Self.chave(unidade, data, timeZone: timeZone)
        var consulta = FetchDescriptor<FaixaDeSequencialLocal>(predicate: #Predicate { $0.chave == chave })
        consulta.fetchLimit = 1
        let atual = try contexto.fetch(consulta).first
        let pendente: FaixaDeSequencialLocal
        if let atual, atual.deviceId == aparelho, atual.reservaId == nil, atual.requestId != nil { pendente = atual }
        else {
            pendente = atual ?? FaixaDeSequencialLocal(chave: chave, unidadeId: unidade, data: Self.dia(data, timeZone: timeZone), inicio: 0, fim: 0, proximo: 0)
            if atual == nil { contexto.insert(pendente) }
            pendente.inicio = 0; pendente.fim = 0; pendente.proximo = 0; pendente.reservaId = nil
            pendente.timeZone = nil
            pendente.deviceId = aparelho; pendente.requestId = UUID().uuidString.lowercased()
            try contexto.save()
        }
        guard let requestId = pendente.requestId else { throw FalhaDeFaixa.armazenamento }
        let pedido = PedidoDeFaixa(unidadeId: unidade, deviceId: aparelho, data: Self.dataCivil(data, timeZone: timeZone), requestId: requestId)
        let faixa = try await reservar(pedido)
        try faixa.validar(pedido); try exigirContaAtiva()
        guard pendente.requestId == requestId, pendente.deviceId == aparelho else { throw FalhaDeFaixa.conta }
        // Duas chamadas concorrentes podem receber o mesmo ACK; não reinicia códigos já consumidos.
        if let confirmada = pendente.reservaId {
            guard confirmada == faixa.reservaId else { throw FalhaDeFaixa.invalida }
            return
        }
        pendente.inicio = faixa.inicio; pendente.fim = faixa.fim; pendente.proximo = faixa.inicio
        pendente.reservaId = faixa.reservaId.lowercased()
        pendente.timeZone = faixa.timeZone
        let formato = DateFormatter(); formato.locale = Locale(identifier: "en_US_POSIX")
        formato.timeZone = TimeZone(identifier: faixa.timeZone); formato.dateFormat = "yyyy-MM-dd"
        guard let diaAprovado = formato.date(from: faixa.data) else { throw FalhaDeFaixa.invalida }
        pendente.data = diaAprovado
        do { try contexto.save() } catch { contexto.rollback(); throw FalhaDeFaixa.armazenamento }
    }

    static func aprovada(_ contexto: ModelContext, unidade: String, instante: Date, deviceId: String) throws -> FaixaDeSequencialLocal? {
        let linhas = try contexto.fetch(FetchDescriptor<FaixaDeSequencialLocal>(predicate: #Predicate { $0.unidadeId == unidade }))
        return linhas.first {
            guard $0.deviceId == deviceId, $0.reservaId != nil, let fuso = $0.timeZone, TimeZone(identifier: fuso) != nil,
                  $0.inicio >= 1, $0.fim <= 999, $0.fim >= $0.inicio, ($0.inicio...$0.fim).contains($0.proximo) else { return false }
            return dataCivil($0.data, timeZone: fuso) == dataCivil(instante, timeZone: fuso)
        }
    }
}

extension Repositorio {
    func calendarioDoLote(_ unidade: Id, instante: Date) -> Calendar {
        if let aparelho = try? IdentidadeDoAparelho().obter(),
           let faixa = try? ReservadorDeFaixas.aprovada(contexto, unidade: unidade.valor, instante: instante, deviceId: aparelho),
           let fuso = faixa.timeZone { return ReservadorDeFaixas.calendario(fuso) }
        return calendarioDaUnidade(unidade)
    }
    func fusoDoLoteImpresso(_ id: Id, unidade: Id) -> String {
        let chave = id.valor
        return primeiroModelo(LoteLocal.self, onde: #Predicate { $0.identificador == chave })?.timeZone ?? calendarioDaUnidade(unidade).timeZone.identifier
    }
    func calendarioDaUnidade(_ unidade: Id) -> Calendar {
        let id = unidade.valor
        let fuso = primeiroModelo(UnidadeLocal.self, onde: #Predicate { $0.identificador == id })?.timeZone ?? "America/Sao_Paulo"
        return ReservadorDeFaixas.calendario(fuso)
    }
    static let motivoLoteSemReserva = "LOTE_SEM_RESERVA: Código legado sem reserva aprovada. Revise o lote e a etiqueta já impressa; o código foi preservado e não será substituído automaticamente."
    static func bloqueiosDeLotesSemReserva(_ fila: [AlteracaoPendente]) -> Set<String> {
        func campo(_ item: AlteracaoPendente, _ nome: String) -> String? {
            guard let objeto = try? JSONSerialization.jsonObject(with: Data(item.corpo.utf8)) as? [String: Any] else { return nil }
            if let texto = objeto[nome] as? String { return texto }
            return (objeto[nome] as? [String: Any])?["valor"] as? String
        }
        let lotes = Set(fila.filter {
            $0.entidade == .lote && $0.tipo == .criacao && campo($0, "reservaId").flatMap { UUID(uuidString: $0) } == nil
        }.map(\.registroId.valor))
        return Set(fila.filter {
            $0.entidade == .lote && lotes.contains($0.registroId.valor) ||
            $0.entidade == .movimentoDeLote && campo($0, "loteId").map(lotes.contains) == true
        }.map(\.id.valor))
    }
    func prepararFaixa(unidade: Id, data: Date, sessao: Sessao, api: ApiSaniflow = ApiSaniflow(token: { Cofre().tokenValido() })) async throws {
        if sessao.emDemonstracao { return }
        let conta = sessao.profissionalId?.valor
        guard podeRegistrar(em: unidade, modulo: .validades, autoria: sessao.autoria()), let conta else { throw FalhaDeFaixa.semPermissao }
        try await ReservadorDeFaixas(contexto: contexto, deviceId: { try IdentidadeDoAparelho().obter() },
            reservar: { try await api.reservarFaixa($0) }, exigirContaAtiva: {
                guard !sessao.emDemonstracao, sessao.profissionalId?.valor == conta, Cofre().ler()?.profissionalId == conta else { throw FalhaDeFaixa.conta }
            }, timeZone: calendarioDaUnidade(unidade).timeZone.identifier).garantir(unidade: unidade.valor, data: data)
    }
    func prepararFaixasDeHoje(sessao: Sessao, api: ApiSaniflow) async {
        guard !sessao.emDemonstracao, !sessao.perfil.somenteLeitura else { return }
        for unidade in unidades() { try? await prepararFaixa(unidade: unidade.id, data: .now, sessao: sessao, api: api) }
    }
}
