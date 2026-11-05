import Foundation

/// Ocorrências e reclamações (G8). Espelho de `Ocorrencia.kt`.
///
/// Reclamação de cliente, suspeita de DTA, corpo estranho, falta de energia ou
/// de água: o que acontece na cozinha fora de uma visita. A equipe registra no
/// app, inclusive sem sinal; a responsável técnica ou a nutricionista investiga
/// e encerra com a conclusão.
///
/// O servidor é a autoridade (infra/supabase/migrations/20261030120000_ocorrencias.sql):
/// esta regra avisa antes de enviar e dá a mesma frase do Android e do portal,
/// conferida pelos casos de core/src/test/resources/ocorrencias-casos.json.
public enum CategoriaDeOcorrencia: String, Codable, CaseIterable, Sendable {
    case reclamacaoCliente = "RECLAMACAO_CLIENTE"
    case suspeitaDta = "SUSPEITA_DTA"
    case corpoEstranho = "CORPO_ESTRANHO"
    case faltaEnergiaAgua = "FALTA_ENERGIA_AGUA"
    case outro = "OUTRO"

    public var rotulo: String {
        switch self {
        case .reclamacaoCliente: "Reclamação de cliente"
        case .suspeitaDta: "Suspeita de DTA"
        case .corpoEstranho: "Corpo estranho"
        case .faltaEnergiaAgua: "Falta de energia ou água"
        case .outro: "Outro"
        }
    }

    public var ajuda: String {
        switch self {
        case .reclamacaoCliente: "Sabor, temperatura, atendimento ou produto servido"
        case .suspeitaDta: "Mal-estar depois de comer: doença transmitida por alimento"
        case .corpoEstranho: "Cabelo, plástico, metal ou outro objeto no alimento"
        case .faltaEnergiaAgua: "Queda de energia, água cortada ou sem pressão"
        case .outro: "O que não se encaixa nas anteriores"
        }
    }

    /// Suspeita de DTA e corpo estranho pedem resposta no mesmo dia.
    public var grave: Bool { self == .suspeitaDta || self == .corpoEstranho }
}

/// Situação da ocorrência. O valor bruto é o código da API (`EM_INVESTIGACAO`).
public enum SituacaoDaOcorrencia: String, Codable, CaseIterable, Sendable {
    case aberta = "ABERTA"
    case emInvestigacao = "EM_INVESTIGACAO"
    case encerrada = "ENCERRADA"

    public var rotulo: String {
        switch self {
        case .aberta: "Aberta"
        case .emInvestigacao: "Em investigação"
        case .encerrada: "Encerrada"
        }
    }
}

public enum RegraDaOcorrencia {
    public static let minimoDaDescricao = 10
    public static let minimoDaConclusao = 10
    public static let maximoDeTexto = 2000
    public static let maximoDeLotes = 20

    /// Relógio do aparelho pode estar alguns minutos à frente do da cozinha.
    public static let toleranciaDoFuturoMs: Int64 = 5 * 60 * 1000

    private static let transicoes: Set<String> = [
        chave(.aberta, .emInvestigacao),
        chave(.emInvestigacao, .aberta),
        chave(.emInvestigacao, .encerrada)
    ]

    private static func chave(_ antes: SituacaoDaOcorrencia, _ depois: SituacaoDaOcorrencia) -> String {
        antes.rawValue + ">" + depois.rawValue
    }

    /// Para onde a ocorrência pode ir. Só a gestão muda a situação.
    public static func proximas(_ atual: SituacaoDaOcorrencia, gestao: Bool) -> [SituacaoDaOcorrencia] {
        guard gestao else { return [] }
        return SituacaoDaOcorrencia.allCases.filter { transicoes.contains(chave(atual, $0)) }
    }

    /// Motivo da recusa de um registro novo, com os mesmos códigos do servidor,
    /// ou `nil` quando pode enviar.
    public static func erroNoRegistro(
        categoria: String?,
        descricao: String,
        ocorridoEmMillis: Int64,
        agoraMillis: Int64,
        lotes: [String] = []
    ) -> String? {
        let tamanho = descricao.trimmingCharacters(in: .whitespacesAndNewlines).count
        if !CategoriaDeOcorrencia.allCases.contains(where: { $0.rawValue == categoria }) {
            return "OCORRENCIA_CATEGORIA_OBRIGATORIA"
        }
        if tamanho < minimoDaDescricao || tamanho > maximoDeTexto { return "OCORRENCIA_DESCRICAO_CURTA" }
        if ocorridoEmMillis < 0 || ocorridoEmMillis > agoraMillis + toleranciaDoFuturoMs { return "OCORRENCIA_DATA_NO_FUTURO" }
        if lotes.count > maximoDeLotes || Set(lotes).count != lotes.count { return "OCORRENCIA_LOTE_INVALIDO" }
        return nil
    }

    /// Motivo da recusa de uma mudança de situação, ou `nil` quando pode.
    public static func erroNaMudanca(
        antes: SituacaoDaOcorrencia,
        depois: SituacaoDaOcorrencia,
        gestao: Bool,
        conclusao: String?
    ) -> String? {
        if antes == .encerrada { return "OCORRENCIA_ENCERRADA" }
        if antes == depois { return nil }
        if !gestao { return "SEM_PERMISSAO" }
        if !transicoes.contains(chave(antes, depois)) { return "OCORRENCIA_TRANSICAO_INVALIDA" }
        let tamanho = conclusao?.trimmingCharacters(in: .whitespacesAndNewlines).count ?? 0
        if depois == .encerrada && tamanho < minimoDaConclusao { return "OCORRENCIA_CONCLUSAO_OBRIGATORIA" }
        return nil
    }

    /// Nota da equipe ou da gestão: texto de 1 a 2000 caracteres.
    public static func notaValida(_ texto: String) -> Bool {
        (1...maximoDeTexto).contains(texto.trimmingCharacters(in: .whitespacesAndNewlines).count)
    }

    /// A frase que a pessoa lê, para o motivo do aparelho ou do servidor.
    public static func mensagem(_ motivo: String?) -> String {
        switch motivo {
        case "OCORRENCIA_CATEGORIA_OBRIGATORIA": "Escolha a categoria da ocorrência."
        case "OCORRENCIA_DESCRICAO_CURTA": "Descreva o que aconteceu com pelo menos \(minimoDaDescricao) caracteres."
        case "OCORRENCIA_DATA_NO_FUTURO": "A data e a hora não podem estar no futuro."
        case "OCORRENCIA_INVALIDA": "Confira a categoria, a descrição e a data da ocorrência."
        case "OCORRENCIA_LOTE_INVALIDO": "Um dos lotes não é desta unidade ou foi excluído. Escolha de novo."
        case "OCORRENCIA_TRANSICAO_INVALIDA": "Essa mudança de situação não é permitida. A ocorrência só encerra depois da investigação."
        case "OCORRENCIA_CONCLUSAO_OBRIGATORIA": "Escreva a conclusão da investigação, com pelo menos \(minimoDaConclusao) caracteres, para encerrar."
        case "OCORRENCIA_ENCERRADA": "Esta ocorrência está encerrada e não muda mais."
        case "OCORRENCIA_IMUTAVEL": "O que foi registrado não muda. Acrescente uma nota com a correção."
        case "SEM_PERMISSAO": "Só a responsável técnica ou a nutricionista muda a situação, os lotes e a ação corretiva."
        case "VERSAO_CONFLITANTE": "A ocorrência mudou enquanto você editava. Atualize e tente de novo."
        case "REGISTRO_JA_EXISTE": "Já existe uma ocorrência com este registro e outro conteúdo. Abra o formulário de novo."
        case "ASSINATURA_NECESSARIA": "A assinatura da consultoria precisa estar em dia para registrar."
        default: "O servidor recusou a alteração. Atualize e tente de novo."
        }
    }
}

/// Uma linha da linha do tempo da ocorrência: nota, mudança de situação ou
/// alteração feita pela gestão no portal.
public struct NotaDeOcorrencia: Hashable, Sendable {
    public let texto: String?
    public let situacao: SituacaoDaOcorrencia?
    public let autorNome: String
    public let em: Date?
    /// Gravada no aparelho e ainda não confirmada pelo servidor.
    public let pendente: Bool

    public init(texto: String?, situacao: SituacaoDaOcorrencia?, autorNome: String, em: Date?, pendente: Bool) {
        self.texto = texto; self.situacao = situacao; self.autorNome = autorNome; self.em = em; self.pendente = pendente
    }

    /// Lê a lista `notas` do registro, como o servidor a monta. Linha que não é
    /// nota nem mudança de situação vira o resumo de lotes ou de ação corretiva,
    /// como no Android.
    public static func lista(de notas: [[String: Any]]) -> [NotaDeOcorrencia] {
        notas.map { o in
            func t(_ chave: String) -> String? { o[chave] as? String }
            let em = (o["emMillis"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) }
            let autor = t("autorNome") ?? "Equipe"
            let texto = t("texto")
            let situacao = t("situacao").flatMap(SituacaoDaOcorrencia.init(rawValue:))
            if texto != nil || situacao != nil {
                return NotaDeOcorrencia(texto: texto, situacao: situacao, autorNome: autor, em: em,
                                        pendente: (o["pendente"] as? Bool) == true)
            }
            let resumo = o["lotesIds"] != nil
                ? "Lotes envolvidos atualizados"
                : "Ação corretiva definida: \(t("acaoCorretiva") ?? "")"
            return NotaDeOcorrencia(texto: resumo, situacao: nil, autorNome: autor, em: em, pendente: false)
        }
    }
}
