import Foundation

/*
 Treinamentos (docs/plano-ondas-1-4.md, item 12).

 Espelho de `Treinamentos.kt` do Android. O conteúdo dos cursos é o mesmo
 arquivo do portal, `site/portal/dados/treinamentos.json`, empacotado no
 aplicativo (project.yml): as lições e o questionário abrem sem rede. A nota que
 vale é a do servidor, que tem o gabarito e grava a conclusão para quem está na
 sessão. Atribuir curso e prazo é da gestão, no portal.
 */

public struct CatalogoDeTreinamentos: Codable, Hashable, Sendable {
    public let versao: Int
    public let conferidaEm: String
    public let aviso: String
    public let requisitoLegal: RequisitoLegal
    public let cursos: [CursoDeTreinamento]

    public func curso(_ id: String) -> CursoDeTreinamento? { cursos.first { $0.id == id } }

    public static func decodificar(_ dados: Data) throws -> CatalogoDeTreinamentos {
        try JSONDecoder().decode(CatalogoDeTreinamentos.self, from: dados)
    }
}

public struct NormaCitada: Codable, Hashable, Sendable {
    public let id: String
    public let referencia: String
}

public struct RequisitoLegal: Codable, Hashable, Sendable {
    public let texto: String
    public let normas: [NormaCitada]

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        texto = try c.decode(String.self, forKey: .texto)
        normas = try c.valor(.normas, [])
    }
}

public struct LicaoDeTreinamento: Codable, Hashable, Sendable, Identifiable {
    public let id: String
    public let titulo: String
    public let conteudo: [String]
}

public struct PerguntaDeTreinamento: Codable, Hashable, Sendable, Identifiable {
    public let id: String
    public let enunciado: String
    public let alternativas: [String]
    public let correta: Int
    public let explicacao: String
}

public struct Questionario: Codable, Hashable, Sendable {
    public let perguntas: [PerguntaDeTreinamento]
}

public struct CursoDeTreinamento: Codable, Hashable, Sendable, Identifiable {
    public let id: String
    public let versao: Int
    public let titulo: String
    public let resumo: String
    public let duracaoMinutos: Int
    public let notaMinima: Int
    public let validadeMeses: Int
    public let normas: [NormaCitada]
    public let licoes: [LicaoDeTreinamento]
    public let questionario: Questionario

    private enum CodingKeys: String, CodingKey {
        case id, versao, titulo, resumo, duracaoMinutos, notaMinima, validadeMeses, normas, licoes, questionario
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        versao = try c.decode(Int.self, forKey: .versao)
        titulo = try c.decode(String.self, forKey: .titulo)
        resumo = try c.decode(String.self, forKey: .resumo)
        duracaoMinutos = try c.decode(Int.self, forKey: .duracaoMinutos)
        notaMinima = try c.decode(Int.self, forKey: .notaMinima)
        validadeMeses = try c.decode(Int.self, forKey: .validadeMeses)
        normas = try c.valor(.normas, [])
        licoes = try c.decode([LicaoDeTreinamento].self, forKey: .licoes)
        questionario = try c.decode(Questionario.self, forKey: .questionario)
    }
}

/// O que `GET /v1/treinamentos` devolve para a própria pessoa.
public struct MeusTreinamentos: Codable, Hashable, Sendable {
    public let hoje: String
    public let situacoes: [SituacaoDoTreinamento]
    public let conclusoes: [ConclusaoDeTreinamento]

    public init(hoje: String, situacoes: [SituacaoDoTreinamento] = [], conclusoes: [ConclusaoDeTreinamento] = []) {
        self.hoje = hoje; self.situacoes = situacoes; self.conclusoes = conclusoes
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        hoje = try c.valor(.hoje, "")
        situacoes = try c.valor(.situacoes, [])
        conclusoes = try c.valor(.conclusoes, [])
    }

    public func situacao(_ cursoId: String) -> SituacaoDoTreinamento? { situacoes.first { $0.cursoId == cursoId } }
}

public struct SituacaoDoTreinamento: Codable, Hashable, Sendable {
    public let cursoId: String
    /// `disponivel`, `pendente`, `em-dia` ou `vencido`.
    public let situacao: String
    public let atribuido: Bool
    public let prazo: String?
    public let nota: Int?
    public let validoAte: String?

    public init(cursoId: String, situacao: String, atribuido: Bool = false, prazo: String? = nil, nota: Int? = nil, validoAte: String? = nil) {
        self.cursoId = cursoId; self.situacao = situacao; self.atribuido = atribuido
        self.prazo = prazo; self.nota = nota; self.validoAte = validoAte
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        cursoId = try c.decode(String.self, forKey: .cursoId)
        situacao = try c.valor(.situacao, "disponivel")
        atribuido = try c.valor(.atribuido, false)
        prazo = try c.decodeIfPresent(String.self, forKey: .prazo)
        nota = try c.decodeIfPresent(Int.self, forKey: .nota)
        validoAte = try c.decodeIfPresent(String.self, forKey: .validoAte)
    }
}

public struct ConclusaoDeTreinamento: Codable, Hashable, Sendable {
    public let id: String
    public let cursoId: String
    public let nota: Int
    public let aprovado: Bool
    public let concluidoEm: String
    public let validoAte: String?
}

public struct ResultadoDaTentativa: Codable, Hashable, Sendable {
    public let id: String
    public let cursoId: String
    public let acertos: Int
    public let total: Int
    public let nota: Int
    public let notaMinima: Int
    public let aprovado: Bool
    public let validoAte: String?
    public let erradas: [String]
    public let jaRegistrada: Bool

    public init(id: String, cursoId: String, acertos: Int, total: Int, nota: Int, notaMinima: Int, aprovado: Bool,
                validoAte: String? = nil, erradas: [String] = [], jaRegistrada: Bool = false) {
        self.id = id; self.cursoId = cursoId; self.acertos = acertos; self.total = total; self.nota = nota
        self.notaMinima = notaMinima; self.aprovado = aprovado; self.validoAte = validoAte
        self.erradas = erradas; self.jaRegistrada = jaRegistrada
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        cursoId = try c.decode(String.self, forKey: .cursoId)
        acertos = try c.decode(Int.self, forKey: .acertos)
        total = try c.decode(Int.self, forKey: .total)
        nota = try c.decode(Int.self, forKey: .nota)
        notaMinima = try c.decode(Int.self, forKey: .notaMinima)
        aprovado = try c.decode(Bool.self, forKey: .aprovado)
        validoAte = try c.decodeIfPresent(String.self, forKey: .validoAte)
        erradas = try c.valor(.erradas, [])
        jaRegistrada = try c.valor(.jaRegistrada, false)
    }
}

/// Respostas guardadas no aparelho até haver rede. O id nasceu quando o questionário abriu.
public struct TentativaPendente: Codable, Hashable, Sendable, Identifiable {
    public let id: String
    public let cursoId: String
    public let cursoVersao: Int
    public let respostas: [String: Int]
    public let respondidaEm: String

    public init(id: String, cursoId: String, cursoVersao: Int, respostas: [String: Int], respondidaEm: String) {
        self.id = id; self.cursoId = cursoId; self.cursoVersao = cursoVersao
        self.respostas = respostas; self.respondidaEm = respondidaEm
    }
}

/// Frase e tom de cada situação; a mesma régua de `site/portal/treinamentos.js`.
public struct RotuloDoTreinamento: Hashable, Sendable {
    public enum Tom: Sendable { case ok, atencao, critico, neutro }

    public let texto: String
    public let apoio: String?
    public let tom: Tom
    /// Menor primeiro: vencido (0), pendente (1), vence logo (2), opcional (3), em dia (4).
    public let ordem: Int
}

public enum Treinamentos {
    public static let avisoEmDias = 30

    /// `2026-11-05` → `05/11/2026`; `—` quando não se lê.
    public static func dataBr(_ iso: String?) -> String { DataCivil(iso: iso)?.br ?? "—" }

    /// Situação vinda do servidor, no dia de hoje. Pendente com prazo passado vira "Prazo vencido".
    public static func rotulo(_ s: SituacaoDoTreinamento?, hoje: DataCivil) -> RotuloDoTreinamento {
        guard let s, s.situacao != "disponivel" else { return RotuloDoTreinamento(texto: "Opcional", apoio: nil, tom: .neutro, ordem: 3) }
        switch s.situacao {
        case "em-dia":
            guard let validade = DataCivil(iso: s.validoAte) else {
                return RotuloDoTreinamento(texto: "Em dia", apoio: "até \(dataBr(s.validoAte))", tom: .ok, ordem: 4)
            }
            let dias = hoje.dias(ate: validade)
            if dias < 0 { return RotuloDoTreinamento(texto: "Vencido", apoio: "desde \(dataBr(s.validoAte))", tom: .critico, ordem: 0) }
            if dias == 0 { return RotuloDoTreinamento(texto: "Vence hoje", apoio: nil, tom: .atencao, ordem: 2) }
            if dias <= avisoEmDias {
                return RotuloDoTreinamento(texto: "Vence em \(dias) \(dias == 1 ? "dia" : "dias")", apoio: "até \(dataBr(s.validoAte))",
                                           tom: .atencao, ordem: 2)
            }
            return RotuloDoTreinamento(texto: "Em dia", apoio: "até \(dataBr(s.validoAte))", tom: .ok, ordem: 4)
        case "vencido":
            return RotuloDoTreinamento(texto: "Vencido", apoio: "desde \(dataBr(s.validoAte))", tom: .critico, ordem: 0)
        default:
            let prazo = DataCivil(iso: s.prazo)
            if let prazo, prazo < hoje {
                return RotuloDoTreinamento(texto: "Prazo vencido", apoio: "prazo \(dataBr(s.prazo))", tom: .critico, ordem: 0)
            }
            return RotuloDoTreinamento(texto: "Pendente", apoio: prazo == nil ? "sem prazo" : "prazo \(dataBr(s.prazo))", tom: .atencao, ordem: 1)
        }
    }

    /// Quantos cursos pedem ação (pendente, vencido ou com prazo passado).
    public static func pedemAcao(_ meus: MeusTreinamentos?, hoje: DataCivil) -> Int {
        (meus?.situacoes ?? []).filter { rotulo($0, hoje: hoje).ordem <= 1 }.count
    }

    /// Conta provisória, só para mostrar sem rede. A que vale é a do servidor.
    public static func acertosLocais(_ curso: CursoDeTreinamento, respostas: [String: Int]) -> Int {
        curso.questionario.perguntas.filter { respostas[$0.id] == $0.correta }.count
    }

    /// Os cursos na ordem da lista: o que pede ação primeiro, depois por título.
    public static func ordenados(_ catalogo: CatalogoDeTreinamentos, meus: MeusTreinamentos?, hoje: DataCivil) -> [CursoDeTreinamento] {
        catalogo.cursos.sorted { a, b in
            let oa = rotulo(meus?.situacao(a.id), hoje: hoje).ordem
            let ob = rotulo(meus?.situacao(b.id), hoje: hoje).ordem
            return oa != ob ? oa < ob : a.titulo < b.titulo
        }
    }

    /// O dia que vale para a régua: o do servidor, se for depois do aparelho.
    public static func hoje(_ meus: MeusTreinamentos?, aparelho: DataCivil) -> DataCivil {
        guard let servidor = DataCivil(iso: meus?.hoje) else { return aparelho }
        return max(servidor, aparelho)
    }
}
