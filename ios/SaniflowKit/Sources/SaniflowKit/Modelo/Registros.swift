import Foundation

// MARK: - Cadastro

public struct Unidade: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let nome: String
    public let segmento: Segmento
    public let cnpj: String?
    public let municipio: String?
    public let uf: String?
    public let responsavelLocal: String?
    public let ativa: Bool

    public init(
        id: Id = .novo(), nome: String, segmento: Segmento, cnpj: String? = nil,
        municipio: String? = nil, uf: String? = nil, responsavelLocal: String? = nil, ativa: Bool = true
    ) {
        self.id = id; self.nome = nome; self.segmento = segmento; self.cnpj = cnpj
        self.municipio = municipio; self.uf = uf
        self.responsavelLocal = responsavelLocal; self.ativa = ativa
    }
}

public struct Profissional: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let nome: String
    public let email: String
    public let perfil: Perfil
    public let registroProfissional: String?
    public let unidades: Set<Id>
    public let modulos: Set<Modulo>
    public let ativo: Bool

    public init(
        id: Id = .novo(), nome: String, email: String, perfil: Perfil,
        registroProfissional: String? = nil, unidades: Set<Id> = [],
        modulos: Set<Modulo> = Set(Modulo.allCases), ativo: Bool = true
    ) {
        self.id = id; self.nome = nome; self.email = email; self.perfil = perfil
        self.registroProfissional = registroProfissional
        self.unidades = unidades; self.modulos = modulos; self.ativo = ativo
    }

    /// Responsável técnica enxerga a carteira inteira; as demais, só o que foi atribuído.
    public func podeVer(_ unidade: Id) -> Bool {
        perfil == .responsavelTecnica || unidades.contains(unidade)
    }

    public func podeUsar(_ modulo: Modulo) -> Bool { modulos.contains(modulo) }

    public func podeEscrever(em unidade: Id, modulo: Modulo) -> Bool {
        !perfil.somenteLeitura && podeVer(unidade) && podeUsar(modulo)
    }
}

public struct Equipamento: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id
    public let nome: String
    public let faixa: FaixaTemperatura
    public let turnosObrigatorios: Set<Turno>
    public let ativo: Bool

    public init(
        id: Id = .novo(), unidadeId: Id, nome: String, faixa: FaixaTemperatura,
        turnosObrigatorios: Set<Turno> = [.manha, .tarde], ativo: Bool = true
    ) {
        self.id = id; self.unidadeId = unidadeId; self.nome = nome; self.faixa = faixa
        self.turnosObrigatorios = turnosObrigatorios; self.ativo = ativo
    }
}

/// Produto do catálogo da unidade.
///
/// As regras de validade ficam no produto, não na etiqueta: a etiqueta apenas
/// aplica a regra vigente no momento da manipulação e guarda o resultado.
public struct Produto: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id
    public let nome: String
    public let categoria: String?
    public let regras: [Conservacao: RegraDeValidade]
    public let fichaTecnicaId: Id?
    public let ativo: Bool

    public init(
        id: Id = .novo(), unidadeId: Id, nome: String, categoria: String? = nil,
        regras: [Conservacao: RegraDeValidade] = [:], fichaTecnicaId: Id? = nil, ativo: Bool = true
    ) {
        self.id = id; self.unidadeId = unidadeId; self.nome = nome; self.categoria = categoria
        self.regras = regras; self.fichaTecnicaId = fichaTecnicaId; self.ativo = ativo
    }

    public func regra(para conservacao: Conservacao) -> RegraDeValidade? { regras[conservacao] }

    public var conservacoesDisponiveis: [Conservacao] {
        Conservacao.allCases.filter { regras[$0] != nil }
    }
}

public enum TipoDocumento: String, Codable, CaseIterable, Sendable {
    case pop, manualBoasPraticas, laudoAgua, laudoPragas, laudoLimpezaCaixa
    case alvara, treinamento, outro

    public var rotulo: String {
        switch self {
        case .pop: "Procedimento operacional padronizado"
        case .manualBoasPraticas: "Manual de boas práticas"
        case .laudoAgua: "Laudo de potabilidade da água"
        case .laudoPragas: "Controle de pragas"
        case .laudoLimpezaCaixa: "Limpeza de caixa d'água e de gordura"
        case .alvara: "Alvará sanitário"
        case .treinamento: "Registro de treinamento"
        case .outro: "Outro"
        }
    }
}

public struct Documento: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id
    public let titulo: String
    public let tipo: TipoDocumento
    public let versao: Int
    public let emitidoEm: Date
    public let venceEm: Date?
    public let arquivo: Anexo?
    /// A versão que esta substitui. É o que permite a lista mostrar só a
    /// vigente de cada linhagem, com o histórico atrás dela.
    public let substituiVersao: Id?

    public init(
        id: Id = .novo(), unidadeId: Id, titulo: String, tipo: TipoDocumento,
        versao: Int = 1, emitidoEm: Date, venceEm: Date? = nil,
        arquivo: Anexo? = nil, substituiVersao: Id? = nil
    ) {
        self.id = id; self.unidadeId = unidadeId; self.titulo = titulo; self.tipo = tipo
        self.versao = versao; self.emitidoEm = emitidoEm; self.venceEm = venceEm
        self.arquivo = arquivo; self.substituiVersao = substituiVersao
    }

    public func diasParaVencer(hoje: Date, calendario: Calendar = .brasileiro) -> Int? {
        guard let venceEm else { return nil }
        return calendario.dateComponents(
            [.day],
            from: calendario.startOfDay(for: hoje),
            to: calendario.startOfDay(for: venceEm)
        ).day
    }

    public func vencido(hoje: Date, calendario: Calendar = .brasileiro) -> Bool {
        guard let dias = diasParaVencer(hoje: hoje, calendario: calendario) else { return false }
        return dias < 0
    }
}

public enum TipoCompromisso: String, Codable, CaseIterable, Sendable {
    case visitaTecnica, reinspecao, treinamento, implantacao

    public var rotulo: String {
        switch self {
        case .visitaTecnica: "Visita técnica"
        case .reinspecao: "Reinspeção"
        case .treinamento: "Treinamento"
        case .implantacao: "Implantação"
        }
    }
}

public enum SituacaoCompromisso: String, Codable, CaseIterable, Sendable {
    case agendada, confirmada, concluida, cancelada

    public var rotulo: String {
        switch self {
        case .agendada: "Agendada"
        case .confirmada: "Confirmada"
        case .concluida: "Concluída"
        case .cancelada: "Cancelada"
        }
    }
}

public struct Compromisso: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id
    public let nomeDaUnidade: String
    public let profissionalId: Id
    public let quando: Date
    public let duracaoEmMinutos: Int
    public let tipo: TipoCompromisso
    public let situacao: SituacaoCompromisso
    public let observacao: String?

    public init(
        id: Id = .novo(), unidadeId: Id, nomeDaUnidade: String, profissionalId: Id,
        quando: Date, duracaoEmMinutos: Int = 90, tipo: TipoCompromisso = .visitaTecnica,
        situacao: SituacaoCompromisso = .agendada, observacao: String? = nil
    ) {
        self.id = id; self.unidadeId = unidadeId; self.nomeDaUnidade = nomeDaUnidade
        self.profissionalId = profissionalId; self.quando = quando
        self.duracaoEmMinutos = duracaoEmMinutos; self.tipo = tipo
        self.situacao = situacao; self.observacao = observacao
    }
}

// MARK: - Lote

/// Baixa do lote. Sempre com motivo — é isso que alimenta o relatório de perdas.
public struct BaixaDeLote: Hashable, Codable, Sendable {
    public let motivo: MotivoDeBaixa
    public let quantidade: Double
    public let observacao: String?
    public let autoria: Autoria
    public let custoEstimado: Int?

    public init(
        motivo: MotivoDeBaixa, quantidade: Double, observacao: String? = nil,
        autoria: Autoria, custoEstimado: Int? = nil
    ) {
        self.motivo = motivo; self.quantidade = quantidade; self.observacao = observacao
        self.autoria = autoria; self.custoEstimado = custoEstimado
    }
}

/// Lote etiquetado — o registro central do produto.
///
/// Nasce na impressão da etiqueta, entra sozinho no controle de validade e
/// acumula movimentações até a baixa. O QR impresso aponta para o id deste
/// registro.
public struct Lote: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id
    public let produtoId: Id
    public let nomeDoProduto: String
    public let codigo: String
    public let validade: ValidadeCalculada
    public let quantidade: Double
    public let unidadeDeMedida: String
    public let localId: Id?
    public let nomeDoLocal: String?
    public let autoria: Autoria
    public var baixa: BaixaDeLote?
    public var etiquetasImpressas: Int

    public init(
        id: Id = .novo(), unidadeId: Id, produtoId: Id, nomeDoProduto: String, codigo: String,
        validade: ValidadeCalculada, quantidade: Double, unidadeDeMedida: String = "un.",
        localId: Id? = nil, nomeDoLocal: String? = nil, autoria: Autoria,
        baixa: BaixaDeLote? = nil, etiquetasImpressas: Int = 0
    ) {
        self.id = id; self.unidadeId = unidadeId; self.produtoId = produtoId
        self.nomeDoProduto = nomeDoProduto; self.codigo = codigo; self.validade = validade
        self.quantidade = quantidade; self.unidadeDeMedida = unidadeDeMedida
        self.localId = localId; self.nomeDoLocal = nomeDoLocal; self.autoria = autoria
        self.baixa = baixa; self.etiquetasImpressas = etiquetasImpressas
    }

    public var ativo: Bool { baixa == nil }

    public func situacao(agora: Date) -> SituacaoDeValidade {
        SituacaoDeValidade.de(venceEm: validade.venceEm, agora: agora)
    }

    /// `−1d`, `hoje`, `26d` — o texto do canto direito na lista de validades.
    public func rotuloDePrazo(agora: Date, calendario: Calendar = .brasileiro) -> String {
        let dias = calendario.dateComponents(
            [.day],
            from: calendario.startOfDay(for: agora),
            to: calendario.startOfDay(for: validade.venceEm)
        ).day ?? 0

        switch dias {
        case ..<0: return "−\(-dias)d"
        case 0: return "hoje"
        default: return "\(dias)d"
        }
    }
}

public enum TipoDeMovimento: String, Codable, CaseIterable, Sendable {
    case etiquetaEmitida, armazenado, temperaturaConferida, transferido
    case descongelamentoIniciado, descongelamentoConcluido
    case resfriamentoIniciado, resfriamentoConcluido, reimpressao, baixa

    public var rotulo: String {
        switch self {
        case .etiquetaEmitida: "Etiqueta emitida"
        case .armazenado: "Armazenado"
        case .temperaturaConferida: "Temperatura conferida"
        case .transferido: "Transferido"
        case .descongelamentoIniciado: "Descongelamento iniciado"
        case .descongelamentoConcluido: "Descongelamento concluído"
        case .resfriamentoIniciado: "Resfriamento iniciado"
        case .resfriamentoConcluido: "Resfriamento concluído"
        case .reimpressao: "Etiqueta reimpressa"
        case .baixa: "Baixa"
        }
    }
}

public struct MovimentoDeLote: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let loteId: Id
    public let tipo: TipoDeMovimento
    public let detalhe: String?
    public let temperatura: Double?
    public let autoria: Autoria

    public init(
        id: Id = .novo(), loteId: Id, tipo: TipoDeMovimento,
        detalhe: String? = nil, temperatura: Double? = nil, autoria: Autoria
    ) {
        self.id = id; self.loteId = loteId; self.tipo = tipo
        self.detalhe = detalhe; self.temperatura = temperatura; self.autoria = autoria
    }
}

// MARK: - Temperatura

public struct AcaoCorretiva: Hashable, Codable, Sendable {
    public let descricao: String
    public let autoria: Autoria
    public let anexos: [Anexo]

    public init(descricao: String, autoria: Autoria, anexos: [Anexo] = []) {
        self.descricao = descricao; self.autoria = autoria; self.anexos = anexos
    }
}

public struct MedicaoDeTemperatura: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id
    public let equipamentoId: Id
    public let nomeDoEquipamento: String
    public let faixa: FaixaTemperatura
    public let leitura: Double
    public let turno: Turno
    public let autoria: Autoria
    public var acaoCorretiva: AcaoCorretiva?

    public init(
        id: Id = .novo(), unidadeId: Id, equipamentoId: Id, nomeDoEquipamento: String,
        faixa: FaixaTemperatura, leitura: Double, turno: Turno, autoria: Autoria,
        acaoCorretiva: AcaoCorretiva? = nil
    ) {
        self.id = id; self.unidadeId = unidadeId; self.equipamentoId = equipamentoId
        self.nomeDoEquipamento = nomeDoEquipamento; self.faixa = faixa; self.leitura = leitura
        self.turno = turno; self.autoria = autoria; self.acaoCorretiva = acaoCorretiva
    }

    public var dentroDaFaixa: Bool { faixa.contem(leitura) }
    public var desvio: Bool { !dentroDaFaixa }

    /// Um desvio sem ação corretiva registrada é uma pendência aberta da unidade.
    public var pendente: Bool { desvio && acaoCorretiva == nil }
}

public struct LeituraDeResfriamento: Hashable, Codable, Sendable {
    public let em: Date
    public let temperatura: Double

    public init(em: Date, temperatura: Double) {
        self.em = em; self.temperatura = temperatura
    }
}

public struct Resfriamento: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id
    public let loteId: Id?
    public let nomeDoProduto: String
    public let codigoDoLote: String?
    public let iniciadoEm: Date
    public let temperaturaInicial: Double
    public let temperaturaAlvo: Double
    public let limiteEmHoras: Int
    public var leituras: [LeituraDeResfriamento]
    public var concluidoEm: Date?
    public let autoria: Autoria

    public init(
        id: Id = .novo(), unidadeId: Id, loteId: Id? = nil, nomeDoProduto: String,
        codigoDoLote: String? = nil, iniciadoEm: Date, temperaturaInicial: Double,
        temperaturaAlvo: Double = 4, limiteEmHoras: Int = 6,
        leituras: [LeituraDeResfriamento] = [], concluidoEm: Date? = nil, autoria: Autoria
    ) {
        self.id = id; self.unidadeId = unidadeId; self.loteId = loteId
        self.nomeDoProduto = nomeDoProduto; self.codigoDoLote = codigoDoLote
        self.iniciadoEm = iniciadoEm; self.temperaturaInicial = temperaturaInicial
        self.temperaturaAlvo = temperaturaAlvo; self.limiteEmHoras = limiteEmHoras
        self.leituras = leituras; self.concluidoEm = concluidoEm; self.autoria = autoria
    }
}

// MARK: - Visita

/// Limites de um item numérico. Os dois limites entram na faixa.
public struct FaixaNumerica: Hashable, Codable, Sendable {
    public let minimo: Double?
    public let maximo: Double?
    public let unidade: String?

    public init(minimo: Double? = nil, maximo: Double? = nil, unidade: String? = nil) {
        self.minimo = minimo; self.maximo = maximo; self.unidade = unidade
    }

    public func contem(_ valor: Double) -> Bool {
        (minimo.map { valor >= $0 } ?? true) && (maximo.map { valor <= $0 } ?? true)
    }

    /// `0 a 5 °C`, `até 5 °C`, `a partir de 74 °C`.
    public func rotulo() -> String {
        func n(_ v: Double) -> String {
            v.truncatingRemainder(dividingBy: 1) == 0
                ? String(Int64(v)) : String(v).replacingOccurrences(of: ".", with: ",")
        }
        let limpa = unidade?.trimmingCharacters(in: .whitespaces) ?? ""
        let sufixo = limpa.isEmpty ? "" : " \(limpa)"
        switch (minimo, maximo) {
        case let (min?, max?): return "\(n(min)) a \(n(max))\(sufixo)"
        case let (nil, max?): return "até \(n(max))\(sufixo)"
        case let (min?, nil): return "a partir de \(n(min))\(sufixo)"
        default: return ""
        }
    }
}

public struct OpcaoDeEscolha: Hashable, Codable, Sendable {
    public let rotulo: String
    public let conforme: Bool

    public init(rotulo: String, conforme: Bool) {
        self.rotulo = rotulo; self.conforme = conforme
    }
}

public struct ItemDeRoteiro: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let ordem: Int
    public let bloco: String
    /// Rótulo curto, o que aparece na lista de itens do checklist.
    public let titulo: String
    /// Texto normativo completo, lido na tela de item do roteiro.
    public let texto: String
    public let exigeFotoQuandoNaoConforme: Bool
    public let gravidadePadrao: Gravidade
    public let normaReferencia: String?
    public let permiteNaoSeAplica: Bool
    public let tipo: TipoDeItem
    /// Só em `.simNao`: `true` quando "sim" é a resposta não conforme.
    public let naoConformeQuandoSim: Bool
    /// Só em `.numero`.
    public let faixa: FaixaNumerica?
    /// Só em `.multiplaEscolha`.
    public let opcoes: [OpcaoDeEscolha]

    public init(
        id: Id = .novo(), ordem: Int, bloco: String, titulo: String, texto: String,
        exigeFotoQuandoNaoConforme: Bool = true, gravidadePadrao: Gravidade = .media,
        normaReferencia: String? = nil, permiteNaoSeAplica: Bool = true,
        tipo: TipoDeItem = .conformidade, naoConformeQuandoSim: Bool = false,
        faixa: FaixaNumerica? = nil, opcoes: [OpcaoDeEscolha] = []
    ) {
        self.id = id; self.ordem = ordem; self.bloco = bloco; self.titulo = titulo
        self.texto = texto; self.exigeFotoQuandoNaoConforme = exigeFotoQuandoNaoConforme
        self.gravidadePadrao = gravidadePadrao; self.normaReferencia = normaReferencia
        self.permiteNaoSeAplica = permiteNaoSeAplica; self.tipo = tipo
        self.naoConformeQuandoSim = naoConformeQuandoSim; self.faixa = faixa; self.opcoes = opcoes
    }

    private enum CodingKeys: String, CodingKey {
        case id, ordem, bloco, titulo, texto, exigeFotoQuandoNaoConforme, gravidadePadrao
        case normaReferencia, permiteNaoSeAplica, tipo, naoConformeQuandoSim, faixa, opcoes
    }

    /// Itens gravados antes dos tipos não têm os campos novos: entram como conformidade.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: try c.decode(Id.self, forKey: .id),
            ordem: try c.decode(Int.self, forKey: .ordem),
            bloco: try c.decode(String.self, forKey: .bloco),
            titulo: try c.decode(String.self, forKey: .titulo),
            texto: try c.decode(String.self, forKey: .texto),
            exigeFotoQuandoNaoConforme: try c.decodeIfPresent(Bool.self, forKey: .exigeFotoQuandoNaoConforme) ?? true,
            gravidadePadrao: try c.decodeIfPresent(Gravidade.self, forKey: .gravidadePadrao) ?? .media,
            normaReferencia: try c.decodeIfPresent(String.self, forKey: .normaReferencia),
            permiteNaoSeAplica: try c.decodeIfPresent(Bool.self, forKey: .permiteNaoSeAplica) ?? true,
            tipo: TipoDeItem.de(codigo: try c.decodeIfPresent(String.self, forKey: .tipo)),
            naoConformeQuandoSim: try c.decodeIfPresent(Bool.self, forKey: .naoConformeQuandoSim) ?? false,
            faixa: try c.decodeIfPresent(FaixaNumerica.self, forKey: .faixa),
            opcoes: try c.decodeIfPresent([OpcaoDeEscolha].self, forKey: .opcoes) ?? []
        )
    }
}

/// Modelo de visita técnica.
///
/// Publicado, o modelo não muda: editar cria outra versão, com outro id, que
/// aponta para a anterior em `substituiVersao`. A visita guarda o id da versão
/// que usou, então a nota e o relatório de uma visita antiga não mudam.
public struct Roteiro: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let nome: String
    public let segmento: Segmento?
    public let versao: Int
    public let itens: [ItemDeRoteiro]
    public let substituiVersao: Id?
    /// Modelo de onde este foi duplicado. Não é versão: a cópia começa nova linhagem.
    public let origemId: Id?
    public let situacao: SituacaoDoRoteiro
    /// Modelo que vem com o produto, como a RDC 216. Ninguém edita.
    public let doSistema: Bool

    public init(
        id: Id = .novo(), nome: String, segmento: Segmento? = nil, versao: Int = 1, itens: [ItemDeRoteiro],
        substituiVersao: Id? = nil, origemId: Id? = nil, situacao: SituacaoDoRoteiro = .publicado,
        doSistema: Bool = false
    ) {
        self.id = id; self.nome = nome; self.segmento = segmento; self.versao = versao; self.itens = itens
        self.substituiVersao = substituiVersao; self.origemId = origemId; self.situacao = situacao
        self.doSistema = doSistema
    }

    private enum CodingKeys: String, CodingKey {
        case id, nome, segmento, versao, itens, substituiVersao, origemId, situacao, doSistema
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: try c.decode(Id.self, forKey: .id),
            nome: try c.decode(String.self, forKey: .nome),
            segmento: try c.decodeIfPresent(Segmento.self, forKey: .segmento),
            versao: try c.decodeIfPresent(Int.self, forKey: .versao) ?? 1,
            itens: try c.decode([ItemDeRoteiro].self, forKey: .itens),
            substituiVersao: try c.decodeIfPresent(Id.self, forKey: .substituiVersao),
            origemId: try c.decodeIfPresent(Id.self, forKey: .origemId),
            situacao: SituacaoDoRoteiro.de(codigo: try c.decodeIfPresent(String.self, forKey: .situacao)),
            doSistema: try c.decodeIfPresent(Bool.self, forKey: .doSistema) ?? false
        )
    }

    public var blocos: [String] {
        var vistos = Set<String>()
        return itens.sorted { $0.ordem < $1.ordem }
            .compactMap { vistos.insert($0.bloco).inserted ? $0.bloco : nil }
    }

    public func itens(doBloco bloco: String) -> [ItemDeRoteiro] {
        itens.filter { $0.bloco == bloco }.sorted { $0.ordem < $1.ordem }
    }

    /// Itens que entram na nota: os informativos ficam de fora.
    public var itensAvaliaveis: [ItemDeRoteiro] { itens.filter { !$0.tipo.informativo } }
}

public struct RespostaDeVisita: Hashable, Codable, Sendable {
    public let itemId: Id
    public let resposta: RespostaDeItem
    /// Valor bruto dos itens tipados: `sim`, `4.5`, a opção marcada, o texto.
    public let valor: String?
    public let comentario: String?
    public let anexos: [Anexo]
    public let respondidoEm: Date

    public init(
        itemId: Id, resposta: RespostaDeItem, valor: String? = nil, comentario: String? = nil,
        anexos: [Anexo] = [], respondidoEm: Date
    ) {
        self.itemId = itemId; self.resposta = resposta; self.valor = valor; self.comentario = comentario
        self.anexos = anexos; self.respondidoEm = respondidoEm
    }
}

/// Etapa da ação corretiva de um apontamento. O valor bruto é o código da API.
public enum SituacaoDaAcaoCorretiva: String, Codable, CaseIterable, Sendable {
    case pendente = "PENDENTE"
    case emAndamento = "EM_ANDAMENTO"
    case emVerificacao = "EM_VERIFICACAO"
    case concluida = "CONCLUIDA"

    public var rotulo: String {
        switch self {
        case .pendente: "Pendente"
        case .emAndamento: "Em andamento"
        case .emVerificacao: "Aguardando verificação"
        case .concluida: "Concluída"
        }
    }
}

public enum ResultadoDaEficacia: String, Codable, CaseIterable, Sendable {
    case eficaz = "EFICAZ"
    case naoEficaz = "NAO_EFICAZ"

    public var rotulo: String {
        switch self {
        case .eficaz: "Eficaz"
        case .naoEficaz: "Não eficaz"
        }
    }
}

public struct NaoConformidade: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let visitaId: Id
    public let itemId: Id?
    public let descricao: String
    public let gravidade: Gravidade
    public let prazo: Date
    public let responsavel: String
    public let anexos: [Anexo]
    public let abertaEm: Date
    public var fechadaEm: Date?

    // Ciclo da ação corretiva (plano de ação). Opcionais no Codable: o corpo de
    // criação continua o mesmo, e um registro antigo, sem estes campos, é lido
    // como ação pendente.
    public var acaoCorretiva: String?
    /// Gravada como veio; `situacaoAcao` dá o padrão `pendente`.
    public var situacaoDaAcao: SituacaoDaAcaoCorretiva?
    public var execucaoDescricao: String?
    public var execucaoEm: Date?
    public var resultadoEficacia: ResultadoDaEficacia?
    public var verificacaoDescricao: String?
    public var verificacaoEm: Date?
    /// 5W2H do plano de ação (G17), todos opcionais. O quê, quem e quando já
    /// são `acaoCorretiva`, `responsavel` e `prazo`. Limites em `Acao5W2H`.
    public var porQue: String?
    public var onde: String?
    public var como: String?
    public var custoEstimadoCentavos: Int64?

    public init(
        id: Id = .novo(), visitaId: Id, itemId: Id? = nil, descricao: String,
        gravidade: Gravidade, prazo: Date, responsavel: String, anexos: [Anexo] = [],
        abertaEm: Date, fechadaEm: Date? = nil
    ) {
        self.id = id; self.visitaId = visitaId; self.itemId = itemId; self.descricao = descricao
        self.gravidade = gravidade; self.prazo = prazo; self.responsavel = responsavel
        self.anexos = anexos; self.abertaEm = abertaEm; self.fechadaEm = fechadaEm
    }

    public var aberta: Bool { fechadaEm == nil }

    /// Etapa da ação: sem registro gravado, pendente; encerrada, concluída.
    public var situacaoAcao: SituacaoDaAcaoCorretiva {
        aberta ? (situacaoDaAcao ?? .pendente) : .concluida
    }

    public func atrasada(hoje: Date, calendario: Calendar = .brasileiro) -> Bool {
        aberta && calendario.startOfDay(for: prazo) < calendario.startOfDay(for: hoje)
    }

    /// Dias até o prazo; negativo quando já passou.
    public func diasParaOPrazo(hoje: Date, calendario: Calendar = .brasileiro) -> Int {
        calendario.dateComponents(
            [.day],
            from: calendario.startOfDay(for: hoje),
            to: calendario.startOfDay(for: prazo)
        ).day ?? 0
    }

    public func idadeEmDias(hoje: Date, calendario: Calendar = .brasileiro) -> Int {
        calendario.dateComponents(
            [.day],
            from: calendario.startOfDay(for: abertaEm),
            to: calendario.startOfDay(for: hoje)
        ).day ?? 0
    }
}

public enum SituacaoDaVisita: String, Codable, CaseIterable, Sendable {
    case rascunho, emAndamento, encerrada, sincronizada

    public var rotulo: String {
        switch self {
        case .rascunho: "Rascunho"
        case .emAndamento: "Em andamento"
        case .encerrada: "Encerrada"
        case .sincronizada: "Sincronizada"
        }
    }
}

/// Visita técnica.
///
/// A visita é travada por profissional: quem abre é dono até encerrar. Isso evita
/// que duas pessoas sem sinal cheguem com versões diferentes da mesma vistoria —
/// o modelo offline-first torna esse conflito possível, e a regra o elimina em
/// vez de tentar mesclar depois.
public struct Visita: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id
    public let nomeDaUnidade: String
    public let roteiroId: Id
    public let nomeDoRoteiro: String
    public let donoId: Id
    public let iniciadaEm: Date
    public var encerradaEm: Date?
    public var respostas: [Id: RespostaDeVisita]
    public var naoConformidades: [NaoConformidade]
    public var assinatura: Assinatura?
    public var situacao: SituacaoDaVisita
    public let scoreAnterior: Int?
    public let roteiroVersao: Int
    /// Problemas achados fora do roteiro: aparecem no relatório, não entram na nota.
    public var itensExtras: [ItemDeRoteiro]

    public init(
        id: Id = .novo(), unidadeId: Id, nomeDaUnidade: String, roteiroId: Id,
        nomeDoRoteiro: String, donoId: Id, iniciadaEm: Date, encerradaEm: Date? = nil,
        respostas: [Id: RespostaDeVisita] = [:], naoConformidades: [NaoConformidade] = [],
        assinatura: Assinatura? = nil, situacao: SituacaoDaVisita = .emAndamento,
        scoreAnterior: Int? = nil, roteiroVersao: Int = 1, itensExtras: [ItemDeRoteiro] = []
    ) {
        self.roteiroVersao = roteiroVersao; self.itensExtras = itensExtras
        self.id = id; self.unidadeId = unidadeId; self.nomeDaUnidade = nomeDaUnidade
        self.roteiroId = roteiroId; self.nomeDoRoteiro = nomeDoRoteiro; self.donoId = donoId
        self.iniciadaEm = iniciadaEm; self.encerradaEm = encerradaEm; self.respostas = respostas
        self.naoConformidades = naoConformidades; self.assinatura = assinatura
        self.situacao = situacao; self.scoreAnterior = scoreAnterior
    }

    /// Só o dono escreve. As demais profissionais veem, mas não alteram.
    public func podeEditar(_ profissionalId: Id) -> Bool {
        situacao != .encerrada && situacao != .sincronizada && donoId == profissionalId
    }
}

// MARK: - Impressão

public enum SituacaoDeItemDeImpressao: String, Sendable {
    case naFila, imprimindo, concluido, erro

    public var rotulo: String {
        switch self {
        case .naFila: "na fila"
        case .imprimindo: "imprimindo"
        case .concluido: "concluído"
        case .erro: "erro"
        }
    }
}

public struct ItemDeImpressao: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let loteId: Id
    public let descricao: String
    public let quantidade: Int
    public var emitidas: Int
    public var erro: String?
    /// Motivo da reimpressão (`MotivoDeReimpressao.rawValue`); nulo na primeira
    /// emissão. Fila gravada antes do campo existir decodifica com nulo.
    public let motivo: String?

    public init(
        id: Id = .novo(), loteId: Id, descricao: String,
        quantidade: Int, emitidas: Int = 0, erro: String? = nil, motivo: String? = nil
    ) {
        self.id = id; self.loteId = loteId; self.descricao = descricao
        self.quantidade = quantidade; self.emitidas = emitidas; self.erro = erro
        self.motivo = motivo
    }

    public var situacao: SituacaoDeItemDeImpressao {
        if erro != nil { return .erro }
        if emitidas >= quantidade { return .concluido }
        if emitidas > 0 { return .imprimindo }
        return .naFila
    }
}

public struct TrabalhoDeImpressao: Hashable, Codable, Sendable, Identifiable {
    public let id: Id
    public let unidadeId: Id
    public let nome: String
    public let impressora: String
    public var itens: [ItemDeImpressao]
    public let criadoEm: Date
    public var pausado: Bool
    public var concluidoEm: Date?

    public init(
        id: Id = .novo(), unidadeId: Id, nome: String, impressora: String,
        itens: [ItemDeImpressao], criadoEm: Date, pausado: Bool = false, concluidoEm: Date? = nil
    ) {
        self.id = id; self.unidadeId = unidadeId; self.nome = nome; self.impressora = impressora
        self.itens = itens; self.criadoEm = criadoEm; self.pausado = pausado
        self.concluidoEm = concluidoEm
    }

    public var totalDeEtiquetas: Int { itens.reduce(0) { $0 + $1.quantidade } }
    public var emitidas: Int { itens.reduce(0) { $0 + $1.emitidas } }
    public var progresso: Double {
        totalDeEtiquetas == 0 ? 0 : Double(emitidas) / Double(totalDeEtiquetas)
    }
    public var percentual: Int { Int((progresso * 100).rounded()) }
    public var concluido: Bool { emitidas >= totalDeEtiquetas }
    public var emImpressao: ItemDeImpressao? {
        itens.first { $0.emitidas > 0 && $0.emitidas < $0.quantidade }
    }
}
