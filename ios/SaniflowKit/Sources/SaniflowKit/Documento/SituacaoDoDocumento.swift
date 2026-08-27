import Foundation

/*
 Situação de um documento da unidade.

 Espelho de `core/documento/SituacaoDoDocumento.kt`.

 O site promete "controle de vencimento" e "alerta de renovação". Documento
 vencido é o achado mais barato que um fiscal encontra: não exige medir nada,
 não exige testemunha, e derruba a unidade sozinho. O laudo de potabilidade da
 água é o caso clássico — semestral, e ninguém lembra.

 As faixas não são as mesmas das validades de alimento, e é de propósito.
 Renovar um laudo laboratorial leva semanas: avisar com sete dias, como se faz
 com um purê, seria avisar tarde demais para adiantar alguma coisa.
 */
public enum SituacaoDoDocumento: String, CaseIterable, Sendable {
    case vencido, venceEm30Dias, venceEm90Dias, vigente, semValidade

    public var rotulo: String {
        switch self {
        case .vencido: "Vencido"
        case .venceEm30Dias: "Renovar agora"
        case .venceEm90Dias: "Renovação próxima"
        case .vigente: "Vigente"
        case .semValidade: "Sem prazo"
        }
    }

    public var ordemDeUrgencia: Int {
        switch self {
        case .vencido: 0
        case .venceEm30Dias: 1
        case .venceEm90Dias: 2
        case .vigente: 3
        case .semValidade: 4
        }
    }

    public var exigeAcao: Bool { self == .vencido || self == .venceEm30Dias }

    public static let diasParaRenovar = 30
    public static let diasDeAviso = 90

    public static func de(
        _ documento: Documento,
        hoje: Date,
        calendario: Calendar = .brasileiro
    ) -> SituacaoDoDocumento {
        guard let dias = documento.diasParaVencer(hoje: hoje, calendario: calendario) else {
            return .semValidade
        }
        return switch dias {
        case ..<0: .vencido
        case 0...diasParaRenovar: .venceEm30Dias
        case (diasParaRenovar + 1)...diasDeAviso: .venceEm90Dias
        default: .vigente
        }
    }
}

/// Um documento com a situação já calculada, pronto para a lista.
///
/// `versoesAnteriores` é contagem e não lista: a tela mostra "3ª versão" e abre
/// o histórico sob demanda. Carregar todas as versões de todos os documentos
/// para desenhar uma lista é como uma tela de unidade com quarenta POPs fica
/// lenta.
public struct DocumentoNaLista: Identifiable, Sendable {
    public let documento: Documento
    public let situacao: SituacaoDoDocumento
    public let diasParaVencer: Int?
    public let versoesAnteriores: Int

    public var id: Id { documento.id }

    public init(
        documento: Documento,
        situacao: SituacaoDoDocumento,
        diasParaVencer: Int?,
        versoesAnteriores: Int
    ) {
        self.documento = documento
        self.situacao = situacao
        self.diasParaVencer = diasParaVencer
        self.versoesAnteriores = versoesAnteriores
    }

    /// `vencido há 12 dias`, `renovar em 8 dias`, `vigente`.
    public func rotuloDePrazo() -> String {
        guard let dias = diasParaVencer else { return "sem prazo" }
        if dias < 0 {
            let n = -dias
            return "vencido há \(n) \(n == 1 ? "dia" : "dias")"
        }
        if dias == 0 { return "vence hoje" }
        return "renovar em \(dias) \(dias == 1 ? "dia" : "dias")"
    }
}

/// Documentos da unidade, ordenados por urgência.
///
/// A ordem é a da enumeração, e não a alfabética nem a de emissão: quem abre
/// esta tela quer saber o que está para vencer, não encontrar um documento
/// específico. Para encontrar existe a busca.
public enum PastaDaUnidade {

    public static func montar(
        _ documentos: [Documento],
        hoje: Date,
        calendario: Calendar = .brasileiro
    ) -> [DocumentoNaLista] {
        // Uma versão substitui a anterior: a lista mostra a vigente de cada
        // linhagem, com a contagem do que veio antes.
        let substituidos = Set(documentos.compactMap(\.substituiVersao))
        let vigentes = documentos.filter { !substituidos.contains($0.id) }

        return vigentes
            .map { documento in
                DocumentoNaLista(
                    documento: documento,
                    situacao: .de(documento, hoje: hoje, calendario: calendario),
                    diasParaVencer: documento.diasParaVencer(hoje: hoje, calendario: calendario),
                    versoesAnteriores: documento.versao - 1
                )
            }
            .sorted { a, b in
                if a.situacao.ordemDeUrgencia != b.situacao.ordemDeUrgencia {
                    return a.situacao.ordemDeUrgencia < b.situacao.ordemDeUrgencia
                }
                let da = a.diasParaVencer ?? Int.max
                let db = b.diasParaVencer ?? Int.max
                if da != db { return da < db }
                return a.documento.titulo < b.documento.titulo
            }
    }

    /// Quantos exigem ação agora — o número que aparece no resumo da unidade.
    public static func pendencias(
        _ documentos: [Documento],
        hoje: Date,
        calendario: Calendar = .brasileiro
    ) -> Int {
        montar(documentos, hoje: hoje, calendario: calendario).count { $0.situacao.exigeAcao }
    }
}
