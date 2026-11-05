import Foundation

/*
 Manutenção, chamados e calibração de termômetros (G9, sem hardware).

 Espelho de `core/manutencao/RegraDeManutencao.kt`. Registro, não automação: a
 consultoria precisa mostrar à fiscalização que a câmara tem manutenção
 preventiva em dia e que o termômetro que mede tudo foi calibrado contra um
 padrão. As mesmas regras valem no servidor, na API (api/src/manutencao.js), no
 Kotlin e aqui; os casos compartilhados estão em
 `core/src/test/resources/manutencao-casos.json`.

 A preventiva conta a partir da última realização (a limpeza feita com uma
 semana de atraso empurra a próxima uma semana), e não do calendário como a
 visita contratual — por isso não reaproveita `Recorrencia`.
 */

public enum PeriodicidadeDeManutencao: String, CaseIterable, Codable, Sendable {
    case semanal = "SEMANAL", quinzenal = "QUINZENAL", mensal = "MENSAL", bimestral = "BIMESTRAL"
    case trimestral = "TRIMESTRAL", semestral = "SEMESTRAL", anual = "ANUAL"

    public var rotulo: String {
        switch self {
        case .semanal: "Semanal"
        case .quinzenal: "Quinzenal"
        case .mensal: "Mensal"
        case .bimestral: "Bimestral"
        case .trimestral: "Trimestral"
        case .semestral: "Semestral"
        case .anual: "Anual"
        }
    }

    public var dias: Int {
        switch self {
        case .semanal: 7
        case .quinzenal: 14
        default: 0
        }
    }

    public var meses: Int {
        switch self {
        case .semanal, .quinzenal: 0
        case .mensal: 1
        case .bimestral: 2
        case .trimestral: 3
        case .semestral: 6
        case .anual: 12
        }
    }

    public static func de(_ codigo: String?) -> PeriodicidadeDeManutencao? { codigo.flatMap(Self.init(rawValue:)) }
}

public enum UrgenciaDoChamado: String, CaseIterable, Codable, Sendable {
    case baixa = "BAIXA", media = "MEDIA", alta = "ALTA"

    public var rotulo: String {
        switch self {
        case .baixa: "Baixa"
        case .media: "Média"
        case .alta: "Alta"
        }
    }

    public static func de(_ codigo: String?) -> UrgenciaDoChamado? { codigo.flatMap(Self.init(rawValue:)) }
}

public enum SituacaoDoChamado: String, CaseIterable, Codable, Sendable {
    case aberto = "ABERTO", emAtendimento = "EM_ATENDIMENTO", resolvido = "RESOLVIDO"

    public var rotulo: String {
        switch self {
        case .aberto: "Aberto"
        case .emAtendimento: "Em atendimento"
        case .resolvido: "Resolvido"
        }
    }

    public static func de(_ codigo: String?) -> SituacaoDoChamado? { codigo.flatMap(Self.init(rawValue:)) }
}

public enum CodigoDoPrazo: String, Sendable {
    case atrasado = "ATRASADO", venceEmBreve = "VENCE_EM_BREVE", emDia = "EM_DIA"
}

/// Situação de uma data de vencimento: `Venceu em 20/10/2026`, `Vence em 3 dias`, `Em dia até 15/12/2026`.
public struct Prazo: Hashable, Sendable {
    public let codigo: CodigoDoPrazo
    public let texto: String
    public let dias: Int
}

public struct PlanoPreventivo: Hashable, Sendable {
    public let id: String
    public let unidadeId: String
    public let equipamentoId: String
    public let equipamentoNome: String
    public let titulo: String
    public let periodicidade: PeriodicidadeDeManutencao
    public let inicio: DataCivil
    public let ultimaRealizacao: DataCivil?
    public let ativo: Bool

    public init(id: String, unidadeId: String, equipamentoId: String, equipamentoNome: String, titulo: String,
                periodicidade: PeriodicidadeDeManutencao, inicio: DataCivil, ultimaRealizacao: DataCivil?, ativo: Bool = true) {
        self.id = id; self.unidadeId = unidadeId; self.equipamentoId = equipamentoId; self.equipamentoNome = equipamentoNome
        self.titulo = titulo; self.periodicidade = periodicidade; self.inicio = inicio
        self.ultimaRealizacao = ultimaRealizacao; self.ativo = ativo
    }
}

public struct CalibracaoDeInstrumento: Hashable, Sendable {
    public let id: String
    public let unidadeId: String
    public let equipamentoId: String
    public let equipamentoNome: String
    public let calibradoEm: DataCivil
    public let desvioC: Double
    public let toleranciaC: Double
    public let validadeMeses: Int
    public let registradaEmMillis: Int64

    public init(id: String, unidadeId: String, equipamentoId: String, equipamentoNome: String, calibradoEm: DataCivil,
                desvioC: Double, toleranciaC: Double, validadeMeses: Int, registradaEmMillis: Int64 = 0) {
        self.id = id; self.unidadeId = unidadeId; self.equipamentoId = equipamentoId; self.equipamentoNome = equipamentoNome
        self.calibradoEm = calibradoEm; self.desvioC = desvioC; self.toleranciaC = toleranciaC
        self.validadeMeses = validadeMeses; self.registradaEmMillis = registradaEmMillis
    }
}

public struct ChamadoDeManutencao: Hashable, Sendable {
    public let id: String
    public let unidadeId: String
    public let equipamentoId: String
    public let equipamentoNome: String
    public let urgencia: UrgenciaDoChamado
    public let situacao: SituacaoDoChamado

    public init(id: String, unidadeId: String, equipamentoId: String, equipamentoNome: String,
                urgencia: UrgenciaDoChamado, situacao: SituacaoDoChamado) {
        self.id = id; self.unidadeId = unidadeId; self.equipamentoId = equipamentoId
        self.equipamentoNome = equipamentoNome; self.urgencia = urgencia; self.situacao = situacao
    }
}

public enum TipoDePendencia: String, Sendable {
    case chamadoUrgente = "CHAMADO_URGENTE", calibracaoReprovada = "CALIBRACAO_REPROVADA"
    case calibracaoVencida = "CALIBRACAO_VENCIDA", preventivaAtrasada = "PREVENTIVA_ATRASADA"
}

/// O que entra no Início e nas pendências do portal: só o que já pede ação.
public struct PendenciaDeManutencao: Hashable, Sendable {
    public let tipo: TipoDePendencia
    public let unidadeId: String
    public let equipamentoId: String
    public let titulo: String
    public let detalhe: String
    public let critica: Bool
}

public enum RegraDeManutencao {

    /// Preventiva avisa uma semana antes; calibração, um mês (é preciso agendar o laboratório).
    public static let avisoPreventivaDias = 7
    public static let avisoCalibracaoDias = 30
    public static let descricaoMinima = 10
    public static let descricaoMaxima = 1000

    /// Soma um período. Mês curto não estoura: 31/01 + 1 mês = 28/02 (ou 29 no bissexto).
    public static func somar(_ data: DataCivil, _ periodicidade: PeriodicidadeDeManutencao) -> DataCivil {
        periodicidade.dias > 0 ? data.somandoDias(periodicidade.dias) : data.somandoMeses(periodicidade.meses)
    }

    /// Sem realização, a primeira é no início do plano; depois, um período após a última.
    public static func proximaPreventiva(inicio: DataCivil, ultimaRealizacao: DataCivil?,
                                         periodicidade: PeriodicidadeDeManutencao) -> DataCivil {
        ultimaRealizacao.map { somar($0, periodicidade) } ?? inicio
    }

    public static func proximaPreventiva(_ plano: PlanoPreventivo) -> DataCivil {
        proximaPreventiva(inicio: plano.inicio, ultimaRealizacao: plano.ultimaRealizacao, periodicidade: plano.periodicidade)
    }

    public static func prazo(vencimento: DataCivil, hoje: DataCivil, avisoDias: Int) -> Prazo {
        let dias = hoje.dias(ate: vencimento)
        if dias < 0 { return Prazo(codigo: .atrasado, texto: "Venceu em \(vencimento.br)", dias: dias) }
        if dias == 0 { return Prazo(codigo: .venceEmBreve, texto: "Vence hoje", dias: 0) }
        let unidade = dias == 1 ? "dia" : "dias"
        if dias <= avisoDias { return Prazo(codigo: .venceEmBreve, texto: "Vence em \(dias) \(unidade)", dias: dias) }
        return Prazo(codigo: .emDia, texto: "Em dia até \(vencimento.br)", dias: dias)
    }

    /// Em centésimos de grau, como o banco guarda (numeric com 2 casas): |desvio| ≤ tolerância.
    public static func dentroDaTolerancia(desvioC: Double, toleranciaC: Double) -> Bool {
        abs(arredondar(desvioC * 100)) <= arredondar(toleranciaC * 100)
    }

    public static func proximaCalibracao(calibradoEm: DataCivil, validadeMeses: Int) -> DataCivil {
        calibradoEm.somandoMeses(validadeMeses)
    }

    /// A calibração que vale para o equipamento: a mais recente; empate, a registrada por último.
    public static func calibracaoVigente(_ calibracoes: [CalibracaoDeInstrumento]) -> CalibracaoDeInstrumento? {
        calibracoes.max { ($0.calibradoEm, $0.registradaEmMillis) < ($1.calibradoEm, $1.registradaEmMillis) }
    }

    /// `1,5 °C`, `-0,25 °C`, `2,0 °C`.
    public static func graus(_ valor: Double) -> String {
        let centesimos = abs(arredondar(valor * 100))
        let sinal = valor < 0 && centesimos > 0 ? "-" : ""
        let resto = centesimos % 100
        let casas = resto % 10 == 0 ? String(resto / 10) : String(format: "%02d", resto)
        return "\(sinal)\(centesimos / 100),\(casas) °C"
    }

    /// `Math.round` do Kotlin: meio sobe para o infinito positivo (−0,5 vira 0).
    static func arredondar(_ x: Double) -> Int64 { Int64((x + 0.5).rounded(.down)) }

    // MARK: - Chamados

    public static func erroNaAbertura(descricao: String, urgencia: String?) -> String? {
        let limpa = descricao.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpa.count < descricaoMinima { return "CHAMADO_DESCRICAO_CURTA" }
        if limpa.count > descricaoMaxima { return "TEXTO_LONGO" }
        if UrgenciaDoChamado.de(urgencia) == nil { return "CHAMADO_URGENCIA_INVALIDA" }
        return nil
    }

    private static let transicoes: [(SituacaoDoChamado, SituacaoDoChamado)] = [
        (.aberto, .emAtendimento), (.aberto, .resolvido), (.emAtendimento, .resolvido)
    ]

    /// Só a gestão move o chamado; resolvido não volta; resolver pede o que foi feito.
    public static func erroNaTransicao(antes: SituacaoDoChamado, depois: SituacaoDoChamado,
                                       gestao: Bool, resolucao: String?) -> String? {
        if antes == depois { return nil }
        if !gestao { return "SEM_PERMISSAO" }
        if antes == .resolvido { return "CHAMADO_RESOLVIDO" }
        if !transicoes.contains(where: { $0 == (antes, depois) }) { return "CHAMADO_TRANSICAO_INVALIDA" }
        if depois == .resolvido,
           (resolucao?.trimmingCharacters(in: .whitespacesAndNewlines).count ?? 0) < descricaoMinima {
            return "CHAMADO_RESOLUCAO_OBRIGATORIA"
        }
        return nil
    }

    public static func proximasSituacoes(_ atual: SituacaoDoChamado, gestao: Bool) -> [SituacaoDoChamado] {
        gestao ? transicoes.filter { $0.0 == atual }.map(\.1) : []
    }

    public static func urgente(_ chamado: ChamadoDeManutencao) -> Bool {
        chamado.urgencia == .alta && chamado.situacao != .resolvido
    }

    // MARK: - Calibração

    /// Mesma validação do servidor, para avisar antes de enviar.
    public static func erroNaCalibracao(padrao: String, desvioC: Double?, toleranciaC: Double?, validadeMeses: Int?,
                                        calibradoEm: DataCivil?, hoje: DataCivil) -> String? {
        guard let calibradoEm, calibradoEm <= hoje, calibradoEm >= hoje.somandoDias(-1830) else { return "CALIBRACAO_DATA_INVALIDA" }
        if padrao.trimmingCharacters(in: .whitespacesAndNewlines).count < 2 { return "CALIBRACAO_PADRAO_OBRIGATORIO" }
        guard let desvioC, desvioC >= -10, desvioC <= 10 else { return "CALIBRACAO_DESVIO_INVALIDO" }
        guard let toleranciaC, toleranciaC >= 0.1, toleranciaC <= 5 else { return "CALIBRACAO_TOLERANCIA_INVALIDA" }
        guard let validadeMeses, (1...36).contains(validadeMeses) else { return "CALIBRACAO_VALIDADE_INVALIDA" }
        return nil
    }

    /// A frase de cada código, igual à que a API devolve em `erro`.
    public static let mensagens: [String: String] = [
        "CHAMADO_DESCRICAO_CURTA": "Descreva o problema com pelo menos 10 caracteres.",
        "CHAMADO_URGENCIA_INVALIDA": "Escolha a urgência: baixa, média ou alta.",
        "CHAMADO_TRANSICAO_INVALIDA": "Esta mudança de situação não é permitida.",
        "CHAMADO_RESOLVIDO": "Este chamado já foi resolvido e não muda mais.",
        "CHAMADO_RESOLUCAO_OBRIGATORIA": "Conte o que foi feito para resolver (pelo menos 10 caracteres).",
        "CHAMADO_LEITURA_INVALIDA": "A leitura escolhida não é deste equipamento ou não está fora da faixa.",
        "CHAMADO_IMUTAVEL": "Equipamento, descrição e leitura não mudam depois que o chamado é aberto.",
        "SEM_PERMISSAO": "Só a responsável técnica ou a nutricionista muda a situação do chamado.",
        "EQUIPAMENTO_INVALIDO": "Escolha um equipamento desta unidade.",
        "PLANO_TITULO_OBRIGATORIO": "Diga o que a preventiva faz (2 a 160 caracteres).",
        "PLANO_PERIODICIDADE_INVALIDA": "Escolha de quanto em quanto tempo a preventiva se repete.",
        "PLANO_INICIO_OBRIGATORIO": "Informe a data da primeira realização.",
        "PLANO_REALIZACAO_INVALIDA": "A data da realização vai até hoje.",
        "PLANO_IMUTAVEL": "O equipamento do plano não muda. Crie outro plano.",
        "CALIBRACAO_DATA_INVALIDA": "Informe a data da calibração: até hoje e nos últimos 5 anos.",
        "CALIBRACAO_PADRAO_OBRIGATORIO": "Informe o padrão de referência usado na calibração.",
        "CALIBRACAO_DESVIO_INVALIDO": "Informe o desvio medido, entre -10 e 10 °C.",
        "CALIBRACAO_TOLERANCIA_INVALIDA": "Informe a tolerância aceita, entre 0,1 e 5 °C.",
        "CALIBRACAO_VALIDADE_INVALIDA": "A validade da calibração vai de 1 a 36 meses.",
        "CALIBRACAO_CERTIFICADO_INVALIDO": "Escolha um documento desta unidade como certificado.",
        "CALIBRACAO_IMUTAVEL": "Os dados medidos não mudam depois de gravados. Registre uma nova calibração.",
        "TEXTO_INVALIDO": "Remova caracteres especiais do texto.",
        "TEXTO_LONGO": "Um dos textos passou do limite.",
        "DATA_INVALIDA": "Informe uma data válida."
    ]

    public static func mensagem(_ codigo: String) -> String {
        mensagens[codigo] ?? "Não foi possível salvar. Revise os dados."
    }

    // MARK: - Pendências

    /// O que já pede ação, do mais grave ao menos grave: chamado urgente aberto,
    /// termômetro reprovado na última calibração, calibração vencida e preventiva
    /// atrasada. "Vence em breve" não entra: aparece na tela do equipamento, mas
    /// não disputa o Início com o que já passou do prazo.
    public static func pendencias(planos: [PlanoPreventivo], calibracoes: [CalibracaoDeInstrumento],
                                  chamados: [ChamadoDeManutencao], hoje: DataCivil) -> [PendenciaDeManutencao] {
        var lista: [PendenciaDeManutencao] = []
        let urgentes = chamados.filter(urgente).enumerated().sorted {
            let na = $0.element.equipamentoNome.lowercased(), nb = $1.element.equipamentoNome.lowercased()
            return na != nb ? na < nb : $0.offset < $1.offset
        }.map(\.element)
        for c in urgentes {
            lista.append(PendenciaDeManutencao(tipo: .chamadoUrgente, unidadeId: c.unidadeId, equipamentoId: c.equipamentoId,
                titulo: "\(c.equipamentoNome): chamado urgente", detalhe: c.situacao.rotulo, critica: true))
        }
        var porEquipamento: [String: [CalibracaoDeInstrumento]] = [:]
        var ordemDosEquipamentos: [String] = []
        for c in calibracoes {
            if porEquipamento[c.equipamentoId] == nil { ordemDosEquipamentos.append(c.equipamentoId) }
            porEquipamento[c.equipamentoId, default: []].append(c)
        }
        let vigentes = ordemDosEquipamentos.compactMap { calibracaoVigente(porEquipamento[$0] ?? []) }
            .enumerated()
            .sorted {
                let a = proximaCalibracao(calibradoEm: $0.element.calibradoEm, validadeMeses: $0.element.validadeMeses)
                let b = proximaCalibracao(calibradoEm: $1.element.calibradoEm, validadeMeses: $1.element.validadeMeses)
                if a != b { return a < b }
                let na = $0.element.equipamentoNome.lowercased(), nb = $1.element.equipamentoNome.lowercased()
                return na != nb ? na < nb : $0.offset < $1.offset
            }
            .map(\.element)
        for c in vigentes where !dentroDaTolerancia(desvioC: c.desvioC, toleranciaC: c.toleranciaC) {
            lista.append(PendenciaDeManutencao(tipo: .calibracaoReprovada, unidadeId: c.unidadeId, equipamentoId: c.equipamentoId,
                titulo: "\(c.equipamentoNome): termômetro fora da tolerância",
                detalhe: "Desvio de \(graus(c.desvioC)) na calibração de \(c.calibradoEm.br)", critica: true))
        }
        for c in vigentes where dentroDaTolerancia(desvioC: c.desvioC, toleranciaC: c.toleranciaC)
            && proximaCalibracao(calibradoEm: c.calibradoEm, validadeMeses: c.validadeMeses) < hoje {
            lista.append(PendenciaDeManutencao(tipo: .calibracaoVencida, unidadeId: c.unidadeId, equipamentoId: c.equipamentoId,
                titulo: "\(c.equipamentoNome): calibração vencida",
                detalhe: "Venceu em \(proximaCalibracao(calibradoEm: c.calibradoEm, validadeMeses: c.validadeMeses).br)", critica: false))
        }
        let atrasados = planos.enumerated()
            .filter { $0.element.ativo && proximaPreventiva($0.element) < hoje }
            .sorted {
                let a = proximaPreventiva($0.element), b = proximaPreventiva($1.element)
                if a != b { return a < b }
                let na = $0.element.equipamentoNome.lowercased(), nb = $1.element.equipamentoNome.lowercased()
                return na != nb ? na < nb : $0.offset < $1.offset
            }
            .map(\.element)
        for p in atrasados {
            lista.append(PendenciaDeManutencao(tipo: .preventivaAtrasada, unidadeId: p.unidadeId, equipamentoId: p.equipamentoId,
                titulo: "\(p.equipamentoNome): \(p.titulo)",
                detalhe: "Preventiva atrasada desde \(proximaPreventiva(p).br)", critica: false))
        }
        return lista
    }
}
