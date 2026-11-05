import Foundation

/// O corpo de `GET /v1/manutencao`, como o Android o guarda (`ManutencaoLocal.kt`).
///
/// Os campos calculados pela API (`prazo`, `vigente`, rótulos) são ignorados: o
/// aparelho calcula com `RegraDeManutencao`, para a cópia guardada continuar
/// certa no dia seguinte, sem sinal. Campo ausente vale o padrão do Kotlin, e um
/// código desconhecido (servidor mais novo) faz o registro sair do cálculo, não
/// a tela inteira cair.
public struct ManutencaoRemota: Codable, Hashable, Sendable {
    public var planos: [Plano]
    public var chamados: [Chamado]
    public var calibracoes: [Calibracao]

    public init(planos: [Plano] = [], chamados: [Chamado] = [], calibracoes: [Calibracao] = []) {
        self.planos = planos; self.chamados = chamados; self.calibracoes = calibracoes
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        planos = try c.valor(.planos, [])
        chamados = try c.valor(.chamados, [])
        calibracoes = try c.valor(.calibracoes, [])
    }

    public struct Realizacao: Codable, Hashable, Sendable {
        public var feitaEm: String
        public var porNome: String
        public var observacao: String?

        public init(feitaEm: String, porNome: String, observacao: String? = nil) {
            self.feitaEm = feitaEm; self.porNome = porNome; self.observacao = observacao
        }

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            feitaEm = try c.valor(.feitaEm, ""); porNome = try c.valor(.porNome, "")
            observacao = try c.decodeIfPresent(String.self, forKey: .observacao)
        }
    }

    public struct Plano: Codable, Hashable, Sendable, Identifiable {
        public var id: String
        public var unidadeId: String
        public var equipamentoId: String
        public var equipamentoNome: String
        public var titulo: String
        public var periodicidade: String
        public var inicio: String
        public var ultimaRealizacao: String?
        public var realizacoes: [Realizacao]
        public var observacoes: String
        public var ativo: Bool
        public var versao: Int64

        public init(id: String, unidadeId: String, equipamentoId: String, equipamentoNome: String, titulo: String,
                    periodicidade: String, inicio: String, ultimaRealizacao: String? = nil, realizacoes: [Realizacao] = [],
                    observacoes: String = "", ativo: Bool = true, versao: Int64 = 1) {
            self.id = id; self.unidadeId = unidadeId; self.equipamentoId = equipamentoId; self.equipamentoNome = equipamentoNome
            self.titulo = titulo; self.periodicidade = periodicidade; self.inicio = inicio; self.ultimaRealizacao = ultimaRealizacao
            self.realizacoes = realizacoes; self.observacoes = observacoes; self.ativo = ativo; self.versao = versao
        }

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            unidadeId = try c.valor(.unidadeId, ""); equipamentoId = try c.valor(.equipamentoId, "")
            equipamentoNome = try c.valor(.equipamentoNome, "Equipamento"); titulo = try c.valor(.titulo, "")
            periodicidade = try c.valor(.periodicidade, "MENSAL"); inicio = try c.valor(.inicio, "")
            ultimaRealizacao = try c.decodeIfPresent(String.self, forKey: .ultimaRealizacao)
            realizacoes = try c.valor(.realizacoes, []); observacoes = try c.valor(.observacoes, "")
            ativo = try c.valor(.ativo, true); versao = try c.valor(.versao, 1)
        }

        /// Para a regra; nulo quando a periodicidade ou o início não se leem.
        public var dominio: PlanoPreventivo? {
            guard let periodicidade = PeriodicidadeDeManutencao.de(periodicidade), let inicio = DataCivil(iso: inicio) else { return nil }
            return PlanoPreventivo(id: id, unidadeId: unidadeId, equipamentoId: equipamentoId, equipamentoNome: equipamentoNome,
                titulo: titulo, periodicidade: periodicidade, inicio: inicio,
                ultimaRealizacao: DataCivil(iso: ultimaRealizacao), ativo: ativo)
        }
    }

    public struct Chamado: Codable, Hashable, Sendable, Identifiable {
        public var id: String
        public var unidadeId: String
        public var equipamentoId: String
        public var equipamentoNome: String
        public var medicaoId: String?
        public var medicaoLeitura: Double?
        public var medicaoEmMillis: Int64?
        public var descricao: String
        public var urgencia: String
        public var situacao: String
        public var resolucao: String?
        public var abertoPorNome: String
        public var abertoEmMillis: Int64
        public var atendimentoPorNome: String?
        public var atendimentoEmMillis: Int64?
        public var resolvidoPorNome: String?
        public var resolvidoEmMillis: Int64?
        public var versao: Int64

        public init(id: String, unidadeId: String, equipamentoId: String, equipamentoNome: String, descricao: String,
                    urgencia: String, situacao: String = "ABERTO", abertoPorNome: String, abertoEmMillis: Int64,
                    medicaoId: String? = nil, medicaoLeitura: Double? = nil, medicaoEmMillis: Int64? = nil, resolucao: String? = nil,
                    atendimentoPorNome: String? = nil, atendimentoEmMillis: Int64? = nil,
                    resolvidoPorNome: String? = nil, resolvidoEmMillis: Int64? = nil, versao: Int64 = 1) {
            self.id = id; self.unidadeId = unidadeId; self.equipamentoId = equipamentoId; self.equipamentoNome = equipamentoNome
            self.medicaoId = medicaoId; self.medicaoLeitura = medicaoLeitura; self.medicaoEmMillis = medicaoEmMillis
            self.descricao = descricao; self.urgencia = urgencia; self.situacao = situacao; self.resolucao = resolucao
            self.abertoPorNome = abertoPorNome; self.abertoEmMillis = abertoEmMillis
            self.atendimentoPorNome = atendimentoPorNome; self.atendimentoEmMillis = atendimentoEmMillis
            self.resolvidoPorNome = resolvidoPorNome; self.resolvidoEmMillis = resolvidoEmMillis; self.versao = versao
        }

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            unidadeId = try c.valor(.unidadeId, ""); equipamentoId = try c.valor(.equipamentoId, "")
            equipamentoNome = try c.valor(.equipamentoNome, "Equipamento")
            medicaoId = try c.decodeIfPresent(String.self, forKey: .medicaoId)
            medicaoLeitura = try c.decodeIfPresent(Double.self, forKey: .medicaoLeitura)
            medicaoEmMillis = try c.decodeIfPresent(Int64.self, forKey: .medicaoEmMillis)
            descricao = try c.valor(.descricao, ""); urgencia = try c.valor(.urgencia, "MEDIA")
            situacao = try c.valor(.situacao, "ABERTO"); resolucao = try c.decodeIfPresent(String.self, forKey: .resolucao)
            abertoPorNome = try c.valor(.abertoPorNome, ""); abertoEmMillis = try c.valor(.abertoEmMillis, 0)
            atendimentoPorNome = try c.decodeIfPresent(String.self, forKey: .atendimentoPorNome)
            atendimentoEmMillis = try c.decodeIfPresent(Int64.self, forKey: .atendimentoEmMillis)
            resolvidoPorNome = try c.decodeIfPresent(String.self, forKey: .resolvidoPorNome)
            resolvidoEmMillis = try c.decodeIfPresent(Int64.self, forKey: .resolvidoEmMillis)
            versao = try c.valor(.versao, 1)
        }

        public var dominio: ChamadoDeManutencao? {
            guard let urgencia = UrgenciaDoChamado.de(urgencia), let situacao = SituacaoDoChamado.de(situacao) else { return nil }
            return ChamadoDeManutencao(id: id, unidadeId: unidadeId, equipamentoId: equipamentoId,
                equipamentoNome: equipamentoNome, urgencia: urgencia, situacao: situacao)
        }
    }

    public struct Calibracao: Codable, Hashable, Sendable, Identifiable {
        public var id: String
        public var unidadeId: String
        public var equipamentoId: String
        public var equipamentoNome: String
        public var instrumento: String
        public var calibradoEm: String
        public var padraoDeReferencia: String
        public var desvioC: Double
        public var toleranciaC: Double
        public var aprovada: Bool
        public var validadeMeses: Int
        public var proximaEm: String
        public var certificadoDocumentoId: String?
        public var certificadoTitulo: String?
        public var registradaPorNome: String
        public var registradaEmMillis: Int64
        public var versao: Int64

        public init(id: String, unidadeId: String, equipamentoId: String, equipamentoNome: String, instrumento: String = "",
                    calibradoEm: String, padraoDeReferencia: String, desvioC: Double, toleranciaC: Double = 1,
                    aprovada: Bool = true, validadeMeses: Int = 12, proximaEm: String = "",
                    certificadoDocumentoId: String? = nil, certificadoTitulo: String? = nil,
                    registradaPorNome: String = "", registradaEmMillis: Int64 = 0, versao: Int64 = 1) {
            self.id = id; self.unidadeId = unidadeId; self.equipamentoId = equipamentoId; self.equipamentoNome = equipamentoNome
            self.instrumento = instrumento; self.calibradoEm = calibradoEm; self.padraoDeReferencia = padraoDeReferencia
            self.desvioC = desvioC; self.toleranciaC = toleranciaC; self.aprovada = aprovada; self.validadeMeses = validadeMeses
            self.proximaEm = proximaEm; self.certificadoDocumentoId = certificadoDocumentoId
            self.certificadoTitulo = certificadoTitulo; self.registradaPorNome = registradaPorNome
            self.registradaEmMillis = registradaEmMillis; self.versao = versao
        }

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            unidadeId = try c.valor(.unidadeId, ""); equipamentoId = try c.valor(.equipamentoId, "")
            equipamentoNome = try c.valor(.equipamentoNome, "Equipamento"); instrumento = try c.valor(.instrumento, "")
            calibradoEm = try c.valor(.calibradoEm, ""); padraoDeReferencia = try c.valor(.padraoDeReferencia, "")
            desvioC = try c.numero(.desvioC, 0); toleranciaC = try c.numero(.toleranciaC, 1)
            aprovada = try c.valor(.aprovada, true); validadeMeses = try c.valor(.validadeMeses, 12)
            proximaEm = try c.valor(.proximaEm, "")
            certificadoDocumentoId = try c.decodeIfPresent(String.self, forKey: .certificadoDocumentoId)
            certificadoTitulo = try c.decodeIfPresent(String.self, forKey: .certificadoTitulo)
            registradaPorNome = try c.valor(.registradaPorNome, ""); registradaEmMillis = try c.valor(.registradaEmMillis, 0)
            versao = try c.valor(.versao, 1)
        }

        public var dominio: CalibracaoDeInstrumento? {
            guard let em = DataCivil(iso: calibradoEm) else { return nil }
            return CalibracaoDeInstrumento(id: id, unidadeId: unidadeId, equipamentoId: equipamentoId, equipamentoNome: equipamentoNome,
                calibradoEm: em, desvioC: desvioC, toleranciaC: toleranciaC, validadeMeses: validadeMeses,
                registradaEmMillis: registradaEmMillis)
        }
    }

    /// Pendências de uma unidade (nula: todas), com a regra do núcleo.
    public func pendencias(daUnidade unidadeId: String?, hoje: DataCivil) -> [PendenciaDeManutencao] {
        let daUnidade: (String) -> Bool = { unidadeId == nil || $0 == unidadeId }
        return RegraDeManutencao.pendencias(
            planos: planos.filter { daUnidade($0.unidadeId) }.compactMap(\.dominio),
            calibracoes: calibracoes.filter { daUnidade($0.unidadeId) }.compactMap(\.dominio),
            chamados: chamados.filter { daUnidade($0.unidadeId) }.compactMap(\.dominio),
            hoje: hoje
        )
    }

    /// Só o que é do equipamento.
    public func doEquipamento(_ equipamentoId: String) -> ManutencaoRemota {
        ManutencaoRemota(planos: planos.filter { $0.equipamentoId == equipamentoId },
                         chamados: chamados.filter { $0.equipamentoId == equipamentoId },
                         calibracoes: calibracoes.filter { $0.equipamentoId == equipamentoId })
    }
}

/// Área do `POST /v1/manutencao/{area}`.
public enum AreaDeManutencao: String, CaseIterable, Sendable {
    case chamados, planos, calibracoes
}

extension KeyedDecodingContainer {
    /// Campo opcional com o padrão do `@Serializable` do Kotlin.
    func valor<T: Decodable>(_ chave: Key, _ padrao: T) throws -> T {
        try decodeIfPresent(T.self, forKey: chave) ?? padrao
    }

    /// Número que a API pode mandar como texto (`numeric` do PostgreSQL vira "0.30").
    func numero(_ chave: Key, _ padrao: Double) throws -> Double {
        if let n = try? decodeIfPresent(Double.self, forKey: chave) { return n }
        if let texto = try? decodeIfPresent(String.self, forKey: chave), let n = Double(texto) { return n }
        return padrao
    }
}
