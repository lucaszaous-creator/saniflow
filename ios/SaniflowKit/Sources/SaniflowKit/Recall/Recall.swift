import Foundation

/*
 Recolhimento (recall): do insumo ao que foi produzido com ele
 (docs/plano-ondas-1-4.md, item 15).

 Espelho de `core/recall/Recall.kt`, conferido pelos casos de
 `core/src/test/resources/recall-casos.json` — os mesmos do núcleo Kotlin e do
 portal (site/portal/recall.js).

 O caminho que existe nos registros é lote → produto → ficha técnica →
 insumos. O lote não guarda a versão da ficha usada, então o recolhimento
 considera todas as versões da ficha do produto naquela unidade: na dúvida, o
 lote entra na lista e a responsável técnica decide. Deixar um lote de fora é
 o erro que não se desfaz.

 O insumo é procurado pelo nome, sem acento nem caixa, em todas as unidades:
 cada unidade cadastra o próprio "Leite integral", e um lote do fornecedor
 chega a várias cozinhas da carteira.
 */

public struct LoteNoRecall: Hashable, Sendable, Identifiable {
    public let id: String
    public let unidadeId: String
    public let nomeDaUnidade: String
    public let produtoId: String
    public let nomeDoProduto: String
    public let codigo: String
    /// Dia da manipulação, no fuso da unidade.
    public let manipuladoEm: DataCivil
    public let venceEm: DataCivil
    /// Código da API (`RECOLHIMENTO`, `CONSUMO`…); nulo quando o lote não tem baixa.
    public let baixaMotivo: String?

    public init(id: String, unidadeId: String, nomeDaUnidade: String, produtoId: String, nomeDoProduto: String,
                codigo: String, manipuladoEm: DataCivil, venceEm: DataCivil, baixaMotivo: String? = nil) {
        self.id = id; self.unidadeId = unidadeId; self.nomeDaUnidade = nomeDaUnidade; self.produtoId = produtoId
        self.nomeDoProduto = nomeDoProduto; self.codigo = codigo; self.manipuladoEm = manipuladoEm
        self.venceEm = venceEm; self.baixaMotivo = baixaMotivo
    }
}

public struct FichaNoRecall: Hashable, Sendable {
    public let id: String
    public let unidadeId: String
    /// Produto atendido pela ficha; sem produto, a ficha não liga a lote nenhum.
    public let produtoId: String?
    public let nome: String
    public let versao: Int
    public let insumoIds: [String]

    public init(id: String, unidadeId: String, produtoId: String?, nome: String, versao: Int, insumoIds: [String]) {
        self.id = id; self.unidadeId = unidadeId; self.produtoId = produtoId
        self.nome = nome; self.versao = versao; self.insumoIds = insumoIds
    }
}

public struct InsumoNoRecall: Hashable, Sendable {
    public let id: String
    public let unidadeId: String
    public let nome: String

    public init(id: String, unidadeId: String, nome: String) {
        self.id = id; self.unidadeId = unidadeId; self.nome = nome
    }
}

public enum SituacaoNoRecall: String, Sendable {
    case ativo = "ATIVO", vencido = "VENCIDO", baixado = "BAIXADO", recolhido = "RECOLHIDO"

    public var rotulo: String {
        switch self {
        case .ativo: "Ativo"
        case .vencido: "Vencido, sem baixa"
        case .baixado: "Baixado"
        case .recolhido: "Recolhido"
        }
    }

    public var selecionavel: Bool { self == .ativo || self == .vencido }
}

public struct LoteAtingido: Hashable, Sendable, Identifiable {
    public let lote: LoteNoRecall
    public let situacao: SituacaoNoRecall
    /// `Molho branco · v2`: as fichas que ligam o lote ao insumo.
    public let fichas: [String]
    public var id: String { lote.id }

    public init(lote: LoteNoRecall, situacao: SituacaoNoRecall, fichas: [String]) {
        self.lote = lote; self.situacao = situacao; self.fichas = fichas
    }
}

public struct ComposicaoDoLote: Hashable, Sendable {
    public let fichas: [String]
    public let insumos: [String]
}

public enum Recall {

    public static let motivo = "RECOLHIMENTO"

    /// `Leite  Integral` e `leite integral` são o mesmo insumo; `Açúcar` e `acucar` também.
    public static func chave(_ nome: String) -> String {
        nome.folding(options: [.diacriticInsensitive], locale: Locale(identifier: "pt_BR"))
            .lowercased()
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    /// Nome para mostrar: sem espaço sobrando.
    public static func nomeLimpo(_ nome: String) -> String {
        nome.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    public static func situacao(_ lote: LoteNoRecall, hoje: DataCivil) -> SituacaoNoRecall {
        if lote.baixaMotivo == motivo { return .recolhido }
        if let baixa = lote.baixaMotivo, !baixa.trimmingCharacters(in: .whitespaces).isEmpty { return .baixado }
        if lote.venceEm < hoje { return .vencido }
        return .ativo
    }

    private static func rotuloDaFicha(_ ficha: FichaNoRecall) -> String { "\(ficha.nome) · v\(ficha.versao)" }

    private static func distintos(_ lista: [String]) -> [String] {
        var vistos = Set<String>()
        return lista.filter { vistos.insert($0).inserted }
    }

    private struct Par: Hashable { let unidade: String; let id: String }

    /// Lotes manipulados entre `de` e `ate` (inclusive; nulo é sem limite) cujo
    /// produto tem, na mesma unidade, alguma ficha que usa o insumo.
    /// Do mais recente para o mais antigo; no mesmo dia, por unidade e código.
    public static func porInsumo(_ nomeDoInsumo: String, de: DataCivil?, ate: DataCivil?, lotes: [LoteNoRecall],
                                 fichas: [FichaNoRecall], insumos: [InsumoNoRecall], hoje: DataCivil) -> [LoteAtingido] {
        let alvo = chave(nomeDoInsumo)
        guard !alvo.isEmpty else { return [] }
        let ids = Set(insumos.filter { chave($0.nome) == alvo }.map { Par(unidade: $0.unidadeId, id: $0.id) })
        let fichasQueUsam = fichas.filter { f in
            f.produtoId != nil && f.insumoIds.contains { ids.contains(Par(unidade: f.unidadeId, id: $0)) }
        }
        return lotes
            .filter { (de == nil || $0.manipuladoEm >= de!) && (ate == nil || $0.manipuladoEm <= ate!) }
            .compactMap { lote -> LoteAtingido? in
                let ligadas = fichasQueUsam.filter { $0.unidadeId == lote.unidadeId && $0.produtoId == lote.produtoId }
                guard !ligadas.isEmpty else { return nil }
                let rotulos = distintos(ordenarPorVersao(ligadas).map(rotuloDaFicha))
                return LoteAtingido(lote: lote, situacao: situacao(lote, hoje: hoje), fichas: rotulos)
            }
            .enumerated()
            .sorted { a, b in
                let x = a.element.lote, y = b.element.lote
                if x.manipuladoEm != y.manipuladoEm { return x.manipuladoEm > y.manipuladoEm }
                if x.nomeDaUnidade != y.nomeDaUnidade { return x.nomeDaUnidade < y.nomeDaUnidade }
                if x.codigo != y.codigo { return x.codigo < y.codigo }
                return a.offset < b.offset
            }
            .map(\.element)
    }

    /// O que entrou no lote, pelas fichas do produto na unidade. Nomes sem repetir, em ordem alfabética.
    public static func composicao(_ lote: LoteNoRecall, fichas: [FichaNoRecall], insumos: [InsumoNoRecall]) -> ComposicaoDoLote {
        let ligadas = ordenarPorVersao(fichas.filter { $0.unidadeId == lote.unidadeId && $0.produtoId == lote.produtoId })
        var porId: [String: InsumoNoRecall] = [:]
        for i in insumos where i.unidadeId == lote.unidadeId { porId[i.id] = i }
        let nomes = ligadas.flatMap(\.insumoIds).compactMap { porId[$0].map { nomeLimpo($0.nome) } }
        return ComposicaoDoLote(fichas: distintos(ligadas.map(rotuloDaFicha)), insumos: distintosPorChave(nomes))
    }

    /// Insumos que levam a algum lote: usados em ficha ligada a produto. Um nome por insumo.
    public static func insumosRastreaveis(fichas: [FichaNoRecall], insumos: [InsumoNoRecall]) -> [String] {
        let usados = Set(fichas.filter { $0.produtoId != nil }.flatMap { f in f.insumoIds.map { Par(unidade: f.unidadeId, id: $0) } })
        let nomes = insumos.filter { usados.contains(Par(unidade: $0.unidadeId, id: $0.id)) }.map { nomeLimpo($0.nome) }
        return distintosPorChave(nomes)
    }

    /// A observação gravada na baixa de cada lote recolhido. Fica no histórico
    /// do lote e diz, sem o relatório na mão, por que e por decisão de quem ele
    /// saiu.
    public static func observacaoDaBaixa(referencia: String, insumo: String, fornecedor: String?, motivo: String) -> String {
        let limpo: (String) -> String = { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        let partes = [
            "Recolhimento \(referencia)",
            "Insumo: \(limpo(insumo))",
            fornecedor.map(limpo).flatMap { $0.isEmpty ? nil : "Fornecedor: \($0)" },
            Optional(limpo(motivo)).flatMap { $0.isEmpty ? nil : $0 }
        ].compactMap { $0 }
        return String(partes.joined(separator: " · ").prefix(2000))
    }

    /// `R-20261028-1430`: data e hora da decisão, para citar no relatório e na baixa.
    public static func referencia(dia: DataCivil, hora: Int, minuto: Int) -> String {
        String(format: "R-%04d%02d%02d-%02d%02d", dia.ano, dia.mes, dia.dia, hora, minuto)
    }

    /// Ordenação estável por versão (o `sortedBy` do Kotlin).
    private static func ordenarPorVersao(_ fichas: [FichaNoRecall]) -> [FichaNoRecall] {
        fichas.enumerated().sorted { $0.element.versao != $1.element.versao ? $0.element.versao < $1.element.versao : $0.offset < $1.offset }
            .map(\.element)
    }

    /// `distinctBy(chave).sortedBy(chave)` do Kotlin: o primeiro nome de cada chave, em ordem da chave.
    private static func distintosPorChave(_ nomes: [String]) -> [String] {
        var vistos = Set<String>()
        return nomes.filter { vistos.insert(chave($0)).inserted }.sorted { chave($0) < chave($1) }
    }
}
