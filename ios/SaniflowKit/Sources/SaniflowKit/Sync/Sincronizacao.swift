import Foundation

/// O que uma alteração faz com o registro.
public enum TipoDeAlteracao: String, Codable, CaseIterable, Sendable {
    case criacao, atualizacao, exclusao
}

/// Tipos de registro que sincronizam. A ordem importa no envio: pai antes de filho.
public enum Entidade: String, Codable, CaseIterable, Sendable {
    case unidade, profissional
    case produto, equipamento, local, insumo, fichaTecnica
    /// Modelo de visita: vale para a organização e sobe com os cadastros.
    case roteiro
    case lote, medicao, resfriamento, visita, documento, compromisso
    case movimentoDeLote, respostaDeVisita, naoConformidade
    /// Ocorrência (G8): cita lotes, então sobe depois deles.
    case ocorrencia
    case anexo

    public var ordemDeEnvio: Int {
        switch self {
        case .unidade, .profissional: 0
        case .produto, .equipamento, .local, .insumo, .fichaTecnica, .roteiro: 1
        case .lote, .medicao, .resfriamento, .visita, .documento, .compromisso: 2
        case .movimentoDeLote, .respostaDeVisita, .naoConformidade, .ocorrencia: 3
        case .anexo: 4
        }
    }
}

/// Uma alteração à espera de subir.
///
/// Guarda o corpo serializado em vez de referenciar o registro vivo: se a
/// profissional editar o mesmo lote três vezes sem sinal, sobem as três versões,
/// e o histórico do servidor reflete o que de fato aconteceu.
public struct AlteracaoPendente: Hashable, Sendable, Identifiable {
    public static let maximoDeTentativas = 8

    public let id: Id
    public let entidade: Entidade
    public let registroId: Id
    public let tipo: TipoDeAlteracao
    public let corpo: String
    public let criadaEm: Date
    public let autoria: Autoria
    public let tentativas: Int
    public let ultimaTentativaEm: Date?
    public let ultimoErro: String?
    /// Versão do registro no servidor quando o aparelho o leu. Base da detecção de conflito.
    public let versaoBase: Int?

    public init(
        id: Id = .novo(), entidade: Entidade, registroId: Id, tipo: TipoDeAlteracao,
        corpo: String, criadaEm: Date, autoria: Autoria, tentativas: Int = 0,
        ultimaTentativaEm: Date? = nil, ultimoErro: String? = nil, versaoBase: Int? = nil
    ) {
        self.id = id; self.entidade = entidade; self.registroId = registroId; self.tipo = tipo
        self.corpo = corpo; self.criadaEm = criadaEm; self.autoria = autoria
        self.tentativas = tentativas; self.ultimaTentativaEm = ultimaTentativaEm
        self.ultimoErro = ultimoErro; self.versaoBase = versaoBase
    }

    public var bloqueada: Bool { tentativas >= Self.maximoDeTentativas }
}

/// Espera entre tentativas.
///
/// Cresce exponencialmente com teto de cinco minutos: sinal de cozinha oscila, e
/// um aparelho que tenta a cada segundo drena bateria sem nunca conseguir subir.
public enum EsperaDeReenvio {
    private static let teto: TimeInterval = 5 * 60

    public static func proxima(tentativas: Int) -> TimeInterval {
        guard tentativas > 0 else { return 0 }
        let expoente = min(tentativas - 1, 20)
        let segundos = TimeInterval(1 << expoente) * 2
        return min(segundos, teto)
    }

    public static func podeTentar(_ alteracao: AlteracaoPendente, agora: Date) -> Bool {
        guard !alteracao.bloqueada else { return false }
        guard let ultima = alteracao.ultimaTentativaEm else { return true }
        return agora >= ultima.addingTimeInterval(proxima(tentativas: alteracao.tentativas))
    }
}

/// Situação da fila, exibida no cabeçalho do aplicativo.
public struct EstadoDaSincronizacao: Hashable, Sendable {
    public let pendentes: Int
    public let bloqueadas: Int
    public let ultimaSincronizacao: Date?
    public let enviando: Bool

    public init(pendentes: Int, bloqueadas: Int, ultimaSincronizacao: Date?, enviando: Bool = false) {
        self.pendentes = pendentes; self.bloqueadas = bloqueadas
        self.ultimaSincronizacao = ultimaSincronizacao; self.enviando = enviando
    }

    public var emDia: Bool { pendentes == 0 && bloqueadas == 0 }

    public func rotulo(agora: Date) -> String {
        if enviando { return "Sincronizando" }
        if bloqueadas > 0 {
            return "\(bloqueadas) registro" + (bloqueadas > 1 ? "s" : "") + " com erro"
        }
        if pendentes > 0 {
            return "\(pendentes) registro" + (pendentes > 1 ? "s" : "") + " aguardando sinal"
        }
        guard let ultima = ultimaSincronizacao else { return "Nunca sincronizado" }
        return "Sincronizado " + Self.haQuantoTempo(ultima, agora: agora)
    }

    private static func haQuantoTempo(_ quando: Date, agora: Date) -> String {
        let minutos = Int(agora.timeIntervalSince(quando) / 60)
        switch minutos {
        case ..<1: return "agora"
        case ..<60: return "há \(minutos)min"
        case ..<(60 * 24): return "há \(minutos / 60)h"
        default: return "há \(minutos / (60 * 24))d"
        }
    }
}

/// Fila de saída.
///
/// Pura de propósito: recebe a lista e devolve a lista. Quem persiste é o
/// aparelho — SwiftData no iOS, Room no Android — e quem decide a ordem e o que
/// pode subir é este tipo, igual nos dois.
public enum FilaDeSaida {

    /// Ordem de envio: entidades pai antes das filhas e, dentro do mesmo nível, a
    /// mais antiga primeiro. Subir uma resposta de visita antes da visita faz o
    /// servidor recusar por chave estrangeira, e o registro fica preso na fila.
    public static func ordenar(_ pendentes: [AlteracaoPendente]) -> [AlteracaoPendente] {
        pendentes.sorted { a, b in
            if a.entidade.ordemDeEnvio != b.entidade.ordemDeEnvio {
                return a.entidade.ordemDeEnvio < b.entidade.ordemDeEnvio
            }
            if a.criadaEm != b.criadaEm { return a.criadaEm < b.criadaEm }
            return a.id.valor < b.id.valor
        }
    }

    /// O próximo lote a enviar, respeitando a espera de reenvio.
    public static func proximoLote(
        _ pendentes: [AlteracaoPendente],
        agora: Date,
        tamanho: Int = 50
    ) -> [AlteracaoPendente] {
        Array(
            ordenar(pendentes.filter { EsperaDeReenvio.podeTentar($0, agora: agora) })
                .prefix(tamanho)
        )
    }

    public static func estado(
        _ pendentes: [AlteracaoPendente],
        ultimaSincronizacao: Date?,
        enviando: Bool = false
    ) -> EstadoDaSincronizacao {
        EstadoDaSincronizacao(
            pendentes: pendentes.filter { !$0.bloqueada }.count,
            bloqueadas: pendentes.filter(\.bloqueada).count,
            ultimaSincronizacao: ultimaSincronizacao,
            enviando: enviando
        )
    }

    /// Colapsa atualizações repetidas do mesmo registro que ainda não subiram.
    ///
    /// Só é seguro para entidades de cadastro, onde o que importa é o estado
    /// final. Registro de campo nunca é colapsado: a sequência de medições de uma
    /// curva de resfriamento é o próprio dado.
    public static func colapsarCadastros(_ pendentes: [AlteracaoPendente]) -> [AlteracaoPendente] {
        let colapsaveis: Set<Entidade> = [
            .unidade, .profissional, .produto, .equipamento, .local, .insumo, .fichaTecnica, .roteiro
        ]

        var resultado: [AlteracaoPendente] = []
        var ultimaPorRegistro: [String: AlteracaoPendente] = [:]
        var ordemDasChaves: [String] = []

        for alteracao in ordenar(pendentes) {
            guard colapsaveis.contains(alteracao.entidade), alteracao.tipo == .atualizacao else {
                resultado.append(alteracao)
                continue
            }
            let chave = alteracao.entidade.rawValue + ":" + alteracao.registroId.valor
            if ultimaPorRegistro[chave] == nil { ordemDasChaves.append(chave) }
            ultimaPorRegistro[chave] = alteracao
        }

        resultado.append(contentsOf: ordemDasChaves.compactMap { ultimaPorRegistro[$0] })
        return ordenar(resultado)
    }
}

// MARK: - Trilha

public enum AcaoDeTrilha: String, Codable, CaseIterable, Sendable {
    case criacao, alteracao, correcao, baixa, assinatura
    case impressao, reimpressao, exportacao, acesso

    public var rotulo: String {
        switch self {
        case .criacao: "Criação"
        case .alteracao: "Alteração"
        case .correcao: "Correção"
        case .baixa: "Baixa"
        case .assinatura: "Assinatura"
        case .impressao: "Impressão"
        case .reimpressao: "Reimpressão"
        case .exportacao: "Exportação"
        case .acesso: "Acesso"
        }
    }
}

/// Trilha de auditoria — o que transforma o trabalho da nutricionista em
/// evidência defensável.
///
/// A regra é uma só e não tem exceção: nada é apagado e nada é editado no lugar.
/// Correção entra como versão nova apontando para a anterior.
public struct EventoDeTrilha: Hashable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id?
    public let entidade: Entidade
    public let registroId: Id
    public let acao: AcaoDeTrilha
    public let descricao: String
    public let autoria: Autoria
    public let valorAnterior: String?
    public let valorNovo: String?
    public let corrigeEvento: Id?
    public let registradoEm: Date

    public init(
        id: Id = .novo(), unidadeId: Id? = nil, entidade: Entidade, registroId: Id,
        acao: AcaoDeTrilha, descricao: String, autoria: Autoria,
        valorAnterior: String? = nil, valorNovo: String? = nil,
        corrigeEvento: Id? = nil, registradoEm: Date
    ) {
        self.id = id; self.unidadeId = unidadeId; self.entidade = entidade
        self.registroId = registroId; self.acao = acao; self.descricao = descricao
        self.autoria = autoria; self.valorAnterior = valorAnterior; self.valorNovo = valorNovo
        self.corrigeEvento = corrigeEvento; self.registradoEm = registradoEm
    }

    public var ehCorrecao: Bool { corrigeEvento != nil }
}

/// Escrita na trilha.
///
/// Não existe método de apagar. A ausência é intencional: uma API que permite
/// remover evento de auditoria acaba sendo usada, e aí a trilha inteira perde
/// valor probatório.
public struct Trilha: Sendable {
    private var interna: [EventoDeTrilha]

    public init(_ eventos: [EventoDeTrilha] = []) { self.interna = eventos }

    public var eventos: [EventoDeTrilha] {
        interna.sorted { $0.registradoEm < $1.registradoEm }
    }

    public mutating func registrar(_ evento: EventoDeTrilha) {
        interna.append(evento)
    }

    /// Registra uma correção mantendo o evento corrigido.
    public mutating func corrigir(
        _ eventoAnterior: EventoDeTrilha,
        valorNovo: String,
        descricao: String,
        autoria: Autoria,
        em: Date
    ) {
        registrar(
            EventoDeTrilha(
                unidadeId: eventoAnterior.unidadeId,
                entidade: eventoAnterior.entidade,
                registroId: eventoAnterior.registroId,
                acao: .correcao,
                descricao: descricao,
                autoria: autoria,
                valorAnterior: eventoAnterior.valorNovo,
                valorNovo: valorNovo,
                corrigeEvento: eventoAnterior.id,
                registradoEm: em
            )
        )
    }

    public func de(registro: Id) -> [EventoDeTrilha] {
        eventos.filter { $0.registroId == registro }
    }

    /// Versão vigente: o último evento que não foi corrigido por nenhum outro.
    public func vigente(registro: Id) -> EventoDeTrilha? {
        let doRegistro = de(registro: registro)
        let corrigidos = Set(doRegistro.compactMap(\.corrigeEvento))
        return doRegistro.last { !corrigidos.contains($0.id) }
    }

    /// Linha do tempo do dia na unidade.
    public func doDia(_ dia: Date, calendario: Calendar = .brasileiro) -> [EventoDeTrilha] {
        eventos.filter { calendario.isDate($0.registradoEm, inSameDayAs: dia) }
    }
}

/// Resolução de conflito.
///
/// Como o aparelho grava primeiro localmente, dois profissionais podem alterar a
/// mesma visita sem sinal e chegar com versões diferentes. A regra escolhida no
/// projeto é travar a visita por profissional: quem abre é dono até encerrar.
public enum ResolucaoDeConflito {

    public enum Decisao: Hashable, Sendable {
        /// A alteração local sobe normalmente.
        case aceitar
        /// O servidor tem a versão boa; o aparelho descarta a local e recarrega.
        case descartarLocal(motivo: String)
        /// Ninguém decide sozinho: a pessoa escolhe na tela.
        case perguntarAoUsuario(motivo: String)
    }

    /// Visita: só o dono escreve. Se o servidor já tem outro dono, a versão local
    /// é descartada — mas o que foi apontado em campo não se perde: vira rascunho
    /// anexado à visita do dono.
    public static func paraVisita(local: Visita, noServidor: Visita?) -> Decisao {
        guard let noServidor else { return .aceitar }
        if noServidor.donoId == local.donoId { return .aceitar }
        if noServidor.situacao == .encerrada {
            return .descartarLocal(motivo: "A visita já foi encerrada por outra profissional")
        }
        return .perguntarAoUsuario(
            motivo: "Outra profissional abriu esta visita antes. Suas respostas ficam guardadas como rascunho."
        )
    }

    /// Registro de campo nunca conflita: cada um é um evento próprio, com id
    /// gerado no aparelho. Dois aparelhos medindo a mesma câmara produzem duas
    /// medições, e as duas são verdadeiras.
    public static func paraRegistroDeCampo() -> Decisao { .aceitar }

    /// Cadastro usa último a escrever vence, com uma condição: se a versão base do
    /// aparelho for anterior à do servidor, a alteração é apresentada à pessoa em
    /// vez de sobrescrever em silêncio.
    public static func paraCadastro(versaoBaseLocal: Int?, versaoNoServidor: Int) -> Decisao {
        guard let versaoBaseLocal else { return .aceitar }
        if versaoBaseLocal >= versaoNoServidor { return .aceitar }
        return .perguntarAoUsuario(
            motivo: "Este cadastro mudou no servidor depois que você abriu a tela."
        )
    }
}
