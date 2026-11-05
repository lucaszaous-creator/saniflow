import Foundation

/*
 Biblioteca de legislação (docs/plano-ondas-1-4.md, item 8).

 Espelho de `Legislacao.kt` do Android. O catálogo é o mesmo arquivo do portal,
 `site/portal/dados/legislacao.json`, empacotado no aplicativo (project.yml):
 funciona sem rede e não há segunda cópia para sair de sincronia. A regra da
 situação no dia é a de `site/portal/legislacao.js`.
 */

public struct CatalogoDeLegislacao: Codable, Hashable, Sendable {
    public let versao: Int
    public let conferidaEm: String
    public let aviso: String
    public let temas: [TemaDeLegislacao]
    public let normas: [Norma]

    public func nomeDoTema(_ id: String) -> String { temas.first { $0.id == id }?.nome ?? id }
}

public struct TemaDeLegislacao: Codable, Hashable, Sendable {
    public let id: String
    public let nome: String
}

public struct Norma: Codable, Hashable, Sendable, Identifiable {
    public let id: String
    public let sigla: String
    public let titulo: String
    public let orgao: String
    public let esfera: String
    public let uf: String?
    public let municipio: String?
    public let situacao: String
    public let vigenciaDesde: String?
    public let alteradaPor: [String]
    public let substituidaPor: String?
    public let revogadaPor: String?
    public let mudanca: MudancaProgramada?
    public let temas: [String]
    public let paraQuem: String
    public let resumo: String
    public let pontosChave: [PontoChave]
    public let modulos: [String]
    public let fontes: [FonteOficial]
    public let conferidaEm: String
    public let conferir: String?
    public let observacao: String?

    public init(id: String, sigla: String, titulo: String, orgao: String, esfera: String, uf: String? = nil,
                municipio: String? = nil, situacao: String = "vigente", vigenciaDesde: String? = nil,
                alteradaPor: [String] = [], substituidaPor: String? = nil, revogadaPor: String? = nil,
                mudanca: MudancaProgramada? = nil, temas: [String] = [], paraQuem: String = "", resumo: String = "",
                pontosChave: [PontoChave] = [], modulos: [String] = [], fontes: [FonteOficial] = [],
                conferidaEm: String = "", conferir: String? = nil, observacao: String? = nil) {
        self.id = id; self.sigla = sigla; self.titulo = titulo; self.orgao = orgao; self.esfera = esfera; self.uf = uf
        self.municipio = municipio; self.situacao = situacao; self.vigenciaDesde = vigenciaDesde; self.alteradaPor = alteradaPor
        self.substituidaPor = substituidaPor; self.revogadaPor = revogadaPor; self.mudanca = mudanca; self.temas = temas
        self.paraQuem = paraQuem; self.resumo = resumo; self.pontosChave = pontosChave; self.modulos = modulos
        self.fontes = fontes; self.conferidaEm = conferidaEm; self.conferir = conferir; self.observacao = observacao
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id); sigla = try c.decode(String.self, forKey: .sigla)
        titulo = try c.decode(String.self, forKey: .titulo); orgao = try c.decode(String.self, forKey: .orgao)
        esfera = try c.decode(String.self, forKey: .esfera)
        uf = try c.decodeIfPresent(String.self, forKey: .uf); municipio = try c.decodeIfPresent(String.self, forKey: .municipio)
        situacao = try c.decode(String.self, forKey: .situacao)
        vigenciaDesde = try c.decodeIfPresent(String.self, forKey: .vigenciaDesde)
        alteradaPor = try c.valor(.alteradaPor, [])
        substituidaPor = try c.decodeIfPresent(String.self, forKey: .substituidaPor)
        revogadaPor = try c.decodeIfPresent(String.self, forKey: .revogadaPor)
        mudanca = try c.decodeIfPresent(MudancaProgramada.self, forKey: .mudanca)
        temas = try c.decode([String].self, forKey: .temas)
        paraQuem = try c.decode(String.self, forKey: .paraQuem); resumo = try c.decode(String.self, forKey: .resumo)
        pontosChave = try c.decode([PontoChave].self, forKey: .pontosChave)
        modulos = try c.valor(.modulos, [])
        fontes = try c.decode([FonteOficial].self, forKey: .fontes)
        conferidaEm = try c.decode(String.self, forKey: .conferidaEm)
        conferir = try c.decodeIfPresent(String.self, forKey: .conferir)
        observacao = try c.decodeIfPresent(String.self, forKey: .observacao)
    }

    /// `Federal · ANVISA`, `Municipal · São Paulo (SP) · Secretaria…`.
    public var lugar: String {
        [Legislacao.esferas[esfera], municipio.map { "\($0) (\(uf ?? ""))" } ?? uf, orgao]
            .compactMap { $0 }.joined(separator: " · ")
    }
}

public struct MudancaProgramada: Codable, Hashable, Sendable {
    public let data: String
    /// `entra-em-vigor` ou `deixa-de-valer`.
    public let tipo: String
    public let texto: String
    public init(data: String, tipo: String, texto: String) { self.data = data; self.tipo = tipo; self.texto = texto }
}

public struct PontoChave: Codable, Hashable, Sendable {
    public let texto: String
    public let referencia: String?
    public init(texto: String, referencia: String? = nil) { self.texto = texto; self.referencia = referencia }
}

public struct FonteOficial: Codable, Hashable, Sendable {
    public let rotulo: String
    public let url: String
    public init(rotulo: String, url: String) { self.rotulo = rotulo; self.url = url }
}

/// Uma linha da lista: a norma e a situação dela no dia.
public struct NormaFiltrada: Hashable, Sendable, Identifiable {
    public let norma: Norma
    public let situacao: SituacaoDaNorma
    public var id: String { norma.id }
}

/// Situação no dia: a chave filtra, o rótulo aparece na tela.
public struct SituacaoDaNorma: Hashable, Sendable {
    public enum Chave: Sendable { case vigente, mudanca, revogada }
    public let chave: Chave
    public let vigente: Bool
    public let rotulo: String
}

public enum FiltroDeEsfera: String, CaseIterable, Sendable {
    case todas, federal, estadual, municipal

    public var id: String? { self == .todas ? nil : rawValue }

    public var rotulo: String {
        switch self {
        case .todas: "Todas as esferas"
        case .federal: "Federal"
        case .estadual: "Estadual"
        case .municipal: "Municipal"
        }
    }
}

public enum FiltroDeSituacao: String, CaseIterable, Sendable {
    case todas, vigentes, mudanca, revogadas

    public var rotulo: String {
        switch self {
        case .todas: "Todas as situações"
        case .vigentes: "Vigentes"
        case .mudanca: "Com mudança programada"
        case .revogadas: "Revogadas"
        }
    }
}

public enum Legislacao {
    public static let arquivo = "legislacao.json"
    public static let esferas = ["federal": "Federal", "estadual": "Estadual", "municipal": "Municipal"]

    /// Só módulos que existem no app; o nome é o mesmo da tela Mais.
    public static let modulos = [
        "temperaturas": "Temperaturas",
        "validades": "Validades",
        "documentos": "Documentos",
        "visitas": "Visitas",
        "fichas": "Fichas técnicas"
    ]

    public static func decodificar(_ dados: Data) throws -> CatalogoDeLegislacao {
        try JSONDecoder().decode(CatalogoDeLegislacao.self, from: dados)
    }

    /// `2026-11-05` vira `05/11/2026`; texto que não é data volta como veio.
    public static func dataBr(_ iso: String) -> String { DataCivil(iso: iso)?.br ?? iso }

    /// A mesma regra de `site/portal/legislacao.js`: depois da data da mudança o
    /// rótulo acompanha ("Vigente desde 01/02/2027") em vez de seguir anunciando.
    public static func situacaoEm(_ norma: Norma, hoje: DataCivil) -> SituacaoDaNorma {
        let data = norma.mudanca.flatMap { DataCivil(iso: $0.data) }
        let passou = data.map { $0 <= hoje } ?? false
        if norma.situacao == "revogada" { return SituacaoDaNorma(chave: .revogada, vigente: false, rotulo: "Revogada") }
        if norma.mudanca?.tipo == "deixa-de-valer", let data {
            return passou
                ? SituacaoDaNorma(chave: .revogada, vigente: false, rotulo: "Revogada desde \(data.br)")
                : SituacaoDaNorma(chave: .mudanca, vigente: true, rotulo: "Vigente até \(data.somandoDias(-1).br)")
        }
        if norma.mudanca?.tipo == "entra-em-vigor", let data {
            return passou
                ? SituacaoDaNorma(chave: .vigente, vigente: true, rotulo: "Vigente desde \(data.br)")
                : SituacaoDaNorma(chave: .mudanca, vigente: false, rotulo: "Passa a valer em \(data.br)")
        }
        if !norma.alteradaPor.isEmpty { return SituacaoDaNorma(chave: .vigente, vigente: true, rotulo: "Vigente, com alterações") }
        return SituacaoDaNorma(chave: .vigente, vigente: true, rotulo: "Vigente")
    }

    /// Sem acento e em minúsculas, como o `normalizar` do Android.
    public static func normalizar(_ texto: String) -> String {
        texto.folding(options: [.diacriticInsensitive], locale: Locale(identifier: "pt_BR")).lowercased()
    }

    private static func compacto(_ texto: String) -> String {
        String(normalizar(texto).unicodeScalars.filter { ("a"..."z").contains($0) || ("0"..."9").contains($0) }.map(Character.init))
    }

    public static func filtrar(_ catalogo: CatalogoDeLegislacao, busca: String, esfera: FiltroDeEsfera, tema: String?,
                               situacao: FiltroDeSituacao, hoje: DataCivil) -> [NormaFiltrada] {
        let termo = normalizar(busca).trimmingCharacters(in: .whitespacesAndNewlines)
        let termoCompacto = compacto(busca)
        return catalogo.normas.map { NormaFiltrada(norma: $0, situacao: situacaoEm($0, hoje: hoje)) }
            .filter { item in
                let n = item.norma, s = item.situacao
                let passaSituacao: Bool
                switch situacao {
                case .todas: passaSituacao = true
                case .vigentes: passaSituacao = s.vigente
                case .mudanca: passaSituacao = s.chave == .mudanca
                case .revogadas: passaSituacao = s.chave == .revogada
                }
                return (esfera.id == nil || n.esfera == esfera.id)
                    && (tema == nil || n.temas.contains(tema!))
                    && passaSituacao
                    && (termo.isEmpty || normalizar(textoDeBusca(catalogo, n)).contains(termo)
                        || (termoCompacto.count >= 3 && compacto("\(n.sigla) \(n.titulo)").contains(termoCompacto)))
            }
            // Revogadas por último: ficam para quem procura, sem ocupar o topo (ordem estável).
            .enumerated()
            .sorted { a, b in
                let ra = a.element.situacao.chave == .revogada, rb = b.element.situacao.chave == .revogada
                return ra != rb ? !ra : a.offset < b.offset
            }
            .map(\.element)
    }

    /// Mudanças ainda por vir, da mais próxima para a mais distante.
    public static func proximasMudancas(_ catalogo: CatalogoDeLegislacao, hoje: DataCivil) -> [Norma] {
        catalogo.normas.filter { n in
            guard n.situacao != "revogada", let data = n.mudanca.flatMap({ DataCivil(iso: $0.data) }) else { return false }
            return data > hoje
        }
        .enumerated()
        .sorted { a, b in
            let da = a.element.mudanca?.data ?? "", db = b.element.mudanca?.data ?? ""
            if da != db { return da < db }
            let ta = a.element.mudanca?.tipo == "entra-em-vigor" ? 0 : 1, tb = b.element.mudanca?.tipo == "entra-em-vigor" ? 0 : 1
            return ta != tb ? ta < tb : a.offset < b.offset
        }
        .map(\.element)
    }

    private static func textoDeBusca(_ catalogo: CatalogoDeLegislacao, _ n: Norma) -> String {
        ([n.sigla, n.titulo, n.orgao, n.uf ?? "", n.municipio ?? "", n.resumo, n.paraQuem]
            + n.temas.map(catalogo.nomeDoTema) + n.pontosChave.map(\.texto)).joined(separator: " ")
    }
}
