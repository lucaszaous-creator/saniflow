import Foundation

/*
 Comparativo entre visitas.

 Espelho de `core/checklist/Comparativo.kt`.

 O site promete "comparativo entre visitas", e o que a consultoria precisa
 mostrar ao cliente não é o score de hoje: é que o score subiu. Um número
 isolado não prova trabalho feito — a série prova.

 O achado que esta comparação existe para produzir é a **reincidência**: item
 não conforme em duas visitas seguidas. É a pior linha de um relatório de
 inspeção, porque significa que houve apontamento, houve prazo, e nada mudou.
 Encontrar isso à mão, folheando dois PDFs de quarenta e oito itens, é o tipo de
 coisa que ninguém faz — e por isso a reincidência sobrevive.
 */
public struct PontoDeConformidade: Hashable, Sendable, Identifiable {
    public let visitaId: Id
    public let data: Date
    public let percentual: Int
    public let naoConformidades: Int

    public var id: Id { visitaId }

    public init(visitaId: Id, data: Date, percentual: Int, naoConformidades: Int) {
        self.visitaId = visitaId
        self.data = data
        self.percentual = percentual
        self.naoConformidades = naoConformidades
    }

    public var faixa: FaixaDeConformidade { .de(percentual: percentual) }
}

/// Para onde o número foi. `estavel` é variação nula, não "quase igual".
public enum Tendencia: String, CaseIterable, Sendable {
    case melhorou, piorou, estavel, semBase

    public var rotulo: String {
        switch self {
        case .melhorou: "Melhorou"
        case .piorou: "Piorou"
        case .estavel: "Estável"
        case .semBase: "Primeira visita"
        }
    }

    public var simbolo: String {
        switch self {
        case .melhorou: "▲"
        case .piorou: "▼"
        case .estavel: "="
        case .semBase: "—"
        }
    }

    public static func de(_ variacao: Int?) -> Tendencia {
        guard let variacao else { return .semBase }
        if variacao > 0 { return .melhorou }
        if variacao < 0 { return .piorou }
        return .estavel
    }
}

/// Um bloco do roteiro nas duas visitas.
///
/// A comparação por bloco é o que transforma "caiu 6 pontos" em "caiu 6 pontos
/// em higienização". O primeiro dado gera preocupação; o segundo gera ação.
public struct BlocoComparado: Hashable, Sendable, Identifiable {
    public let bloco: String
    public let antes: Int?
    public let agora: Int

    public var id: String { bloco }

    public init(bloco: String, antes: Int?, agora: Int) {
        self.bloco = bloco
        self.antes = antes
        self.agora = agora
    }

    public var variacao: Int? { antes.map { agora - $0 } }
    public var tendencia: Tendencia { .de(variacao) }

    /// `Higienização · 78% → 92% (▲ 14)`.
    public func rotulo() -> String {
        var texto = "\(bloco) · "
        if let antes { texto += "\(antes)% → " }
        texto += "\(agora)%"
        if let variacao, variacao != 0 {
            texto += " (\(tendencia.simbolo) \(abs(variacao)))"
        }
        return texto
    }
}

/// Item que continua não conforme.
///
/// Guarda o título e não só o identificador: o comparativo é lido em tela e
/// impresso no relatório, e nos dois lugares o que importa é a frase.
public struct Reincidencia: Hashable, Sendable, Identifiable {
    public let itemId: Id
    public let bloco: String
    public let titulo: String

    public var id: Id { itemId }

    public init(itemId: Id, bloco: String, titulo: String) {
        self.itemId = itemId
        self.bloco = bloco
        self.titulo = titulo
    }
}

/// O comparativo pronto para a tela e para o relatório.
///
/// `anterior` é nulo na primeira visita da unidade, e isso não é caso de erro: é
/// a linha de base. Toda a leitura abaixo trata esse caso explicitamente em vez
/// de fingir que o score anterior era zero, que faria a primeira visita de
/// qualquer unidade parecer uma melhora de 90 pontos.
public struct ComparativoDeVisitas: Sendable {
    public let anterior: PontoDeConformidade?
    public let atual: PontoDeConformidade
    public let blocos: [BlocoComparado]
    public let reincidentes: [Reincidencia]
    public let resolvidos: [Reincidencia]
    public let novos: [Reincidencia]

    public init(
        anterior: PontoDeConformidade?,
        atual: PontoDeConformidade,
        blocos: [BlocoComparado],
        reincidentes: [Reincidencia],
        resolvidos: [Reincidencia],
        novos: [Reincidencia]
    ) {
        self.anterior = anterior
        self.atual = atual
        self.blocos = blocos
        self.reincidentes = reincidentes
        self.resolvidos = resolvidos
        self.novos = novos
    }

    public var variacao: Int? { anterior.map { atual.percentual - $0.percentual } }
    public var tendencia: Tendencia { .de(variacao) }

    /// Blocos que pioraram, do que mais caiu para o que menos caiu.
    public var blocosQuePioraram: [BlocoComparado] {
        blocos
            .filter { $0.tendencia == .piorou }
            .sorted { ($0.variacao ?? 0) < ($1.variacao ?? 0) }
    }

    /// `92% · ▲ 14 pontos desde 12/03` — a linha do topo da tela.
    public func resumo(calendario: Calendar = .brasileiro) -> String {
        let base = "\(atual.percentual)%"
        guard let referencia = anterior else { return "\(base) · primeira visita" }
        let delta = atual.percentual - referencia.percentual
        let partes = calendario.dateComponents([.day, .month], from: referencia.data)
        let quando = String(format: "%02d/%02d", partes.day ?? 0, partes.month ?? 0)
        if delta > 0 { return "\(base) · ▲ \(delta) pontos desde \(quando)" }
        if delta < 0 { return "\(base) · ▼ \(-delta) pontos desde \(quando)" }
        return "\(base) · estável desde \(quando)"
    }
}

public enum Comparativo {

    /// Quantas visitas o gráfico do painel mostra.
    public static let pontosNoGrafico = 6

    /// Série histórica, da mais antiga para a mais recente.
    ///
    /// Só visitas encerradas entram. Uma visita em andamento tem itens sem
    /// resposta, e o score parcial dela desenharia uma queda no gráfico que
    /// desaparece assim que a profissional termina de responder.
    public static func serie(
        _ visitas: [Visita],
        roteiro: Roteiro,
        limite: Int = pontosNoGrafico
    ) -> [PontoDeConformidade] {
        let encerradas = visitas
            .filter { $0.encerradaEm != nil }
            .sorted { ($0.encerradaEm ?? Date.distantPast) < ($1.encerradaEm ?? Date.distantPast) }
        return encerradas.suffix(limite).map { ponto($0, roteiro: roteiro) }
    }

    public static func ponto(_ visita: Visita, roteiro: Roteiro) -> PontoDeConformidade {
        PontoDeConformidade(
            visitaId: visita.id,
            data: visita.encerradaEm ?? visita.iniciadaEm,
            percentual: ScoreDeConformidade.de(visita: visita, roteiro: roteiro).percentual,
            naoConformidades: visita.naoConformidades.count
        )
    }

    /// Compara duas visitas do mesmo roteiro.
    ///
    /// Comparar visitas de roteiros diferentes daria um número que não significa
    /// nada — bloco que não existe nos dois lados vira variação inventada. Quem
    /// chama garante o roteiro; a função compara item a item pelo identificador,
    /// que é o que sobrevive a uma reordenação do roteiro.
    public static func entre(
        anterior: Visita?,
        atual: Visita,
        roteiro: Roteiro
    ) -> ComparativoDeVisitas {
        let antes = anterior.map { naoConformes($0, roteiro) } ?? []
        let agora = naoConformes(atual, roteiro)
        let porId = Dictionary(uniqueKeysWithValues: roteiro.itens.map { ($0.id, $0) })

        func descrever(_ ids: Set<Id>) -> [Reincidencia] {
            ids
                .compactMap { porId[$0] }
                .sorted { $0.ordem < $1.ordem }
                .map { Reincidencia(itemId: $0.id, bloco: $0.bloco, titulo: $0.titulo) }
        }

        return ComparativoDeVisitas(
            anterior: anterior.map { ponto($0, roteiro: roteiro) },
            atual: ponto(atual, roteiro: roteiro),
            blocos: roteiro.blocos.map { bloco in
                BlocoComparado(
                    bloco: bloco,
                    antes: anterior.map { percentualDoBloco($0, roteiro, bloco) },
                    agora: percentualDoBloco(atual, roteiro, bloco)
                )
            },
            reincidentes: descrever(antes.intersection(agora)),
            resolvidos: descrever(antes.subtracting(agora)),
            novos: descrever(agora.subtracting(antes))
        )
    }

    private static func naoConformes(_ visita: Visita, _ roteiro: Roteiro) -> Set<Id> {
        Set(
            roteiro.itens
                .filter { visita.respostas[$0.id]?.resposta == .naoConforme }
                .map(\.id)
        )
    }

    private static func percentualDoBloco(_ visita: Visita, _ roteiro: Roteiro, _ bloco: String) -> Int {
        ScoreDeConformidade
            .de(respostas: roteiro.itens(doBloco: bloco).map { visita.respostas[$0.id]?.resposta })
            .percentual
    }
}
