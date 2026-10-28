import Foundation

/// Regras do ciclo de vida dos modelos de visita. Espelho de `ModelosDeVisita.kt`.
public enum ModelosDeVisita {

    /// Modelos que podem abrir uma visita: publicados e não substituídos por
    /// outra versão publicada. A RDC 216 vem primeiro.
    public static func vigentes(_ todos: [Roteiro]) -> [Roteiro] {
        let substituidos = Set(todos.filter { $0.situacao == .publicado }.compactMap(\.substituiVersao))
        return todos
            .filter { $0.situacao == .publicado && !substituidos.contains($0.id) }
            .sorted { a, b in
                if a.doSistema != b.doSistema { return a.doSistema }
                return a.nome.lowercased() < b.nome.lowercased()
            }
    }

    /// A versão mais recente de cada linhagem, de qualquer situação.
    public static func atuais(_ todos: [Roteiro]) -> [Roteiro] {
        let ordem: [SituacaoDoRoteiro: Int] = [.rascunho: 0, .publicado: 1, .arquivado: 2]
        let substituidos = Set(todos.compactMap(\.substituiVersao))
        return todos
            .filter { !substituidos.contains($0.id) }
            .sorted { a, b in
                let oa = ordem[a.situacao] ?? 0, ob = ordem[b.situacao] ?? 0
                if oa != ob { return oa < ob }
                return a.nome.lowercased() < b.nome.lowercased()
            }
    }

    /// Ids de todas as versões da linhagem do modelo, inclusive ele.
    public static func linhagem(_ roteiro: Roteiro, _ todos: [Roteiro]) -> Set<Id> {
        let porId = Dictionary(todos.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var substitutoDe: [Id: Roteiro] = [:]
        for r in todos { if let anterior = r.substituiVersao { substitutoDe[anterior] = r } }
        var ids: Set<Id> = [roteiro.id]
        var anterior = roteiro.substituiVersao
        while let id = anterior, ids.insert(id).inserted { anterior = porId[id]?.substituiVersao }
        var seguinte = substitutoDe[roteiro.id]
        while let r = seguinte, ids.insert(r.id).inserted { seguinte = substitutoDe[r.id] }
        return ids
    }

    /// Raiz da linhagem: a versão 1. Visitas com a mesma raiz são comparáveis.
    public static func raiz(_ roteiroId: Id, _ todos: [Roteiro]) -> Id {
        let porId = Dictionary(todos.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var atual = roteiroId
        var vistos: Set<Id> = [atual]
        while let anterior = porId[atual]?.substituiVersao, vistos.insert(anterior).inserted {
            atual = anterior
        }
        return atual
    }

    public static func podeEditarItens(_ roteiro: Roteiro) -> Bool {
        !roteiro.doSistema && roteiro.situacao == .rascunho
    }

    /// Publicado só vai para arquivado; arquivado volta para publicado; rascunho publica.
    public static func podeMudar(_ roteiro: Roteiro, para: SituacaoDoRoteiro) -> Bool {
        if roteiro.doSistema { return false }
        switch roteiro.situacao {
        case .rascunho: return para == .publicado
        case .publicado: return para == .arquivado
        case .arquivado: return para == .publicado
        }
    }

    public static func podeCriarNovaVersao(_ roteiro: Roteiro, _ todos: [Roteiro]) -> Bool {
        !roteiro.doSistema && roteiro.situacao == .publicado
            && !todos.contains { $0.substituiVersao == roteiro.id }
    }
}
