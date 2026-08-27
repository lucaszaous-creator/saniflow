import Foundation

/*
 O que um lote vencido ainda pode fazer.

 Espelho de `core/validade/BloqueioDeLote.kt`.

 O site promete "bloqueio de lote vencido", e a promessa precisa de limite
 escrito: bloquear tudo transformaria um alimento vencido em um registro
 invisível, e o que a fiscalização cobra é justamente o registro da baixa.

 A regra é: **vencido não circula, mas vencido se resolve.** Reimprimir a
 etiqueta de um lote vencido colocaria no pote um papel dizendo que ele está
 bom; registrar a baixa dele é a única coisa que a cozinha deveria estar fazendo
 com ele.
 */
public enum AcaoSobreLote: String, CaseIterable, Sendable {
    case imprimirEtiqueta, reimprimirEtiqueta, movimentar, consumir
    case registrarTemperatura, darBaixa, consultar

    public var rotulo: String {
        switch self {
        case .imprimirEtiqueta: "Imprimir etiqueta"
        case .reimprimirEtiqueta: "Reimprimir etiqueta"
        case .movimentar: "Registrar movimentação"
        case .consumir: "Registrar consumo"
        case .registrarTemperatura: "Registrar temperatura"
        case .darBaixa: "Dar baixa"
        case .consultar: "Consultar"
        }
    }
}

/// Resultado da verificação. `motivo` é o que a tela mostra quando recusa.
public enum Permissao: Equatable, Sendable {
    case liberada
    case recusada(motivo: String)

    public var estaLiberada: Bool { self == .liberada }
}

public enum BloqueioDeLote {

    /// Ações que continuam valendo depois do vencimento.
    ///
    /// Consultar e registrar temperatura ficam liberados porque são leitura e
    /// evidência: saber a que temperatura o lote vencido estava é exatamente o
    /// que uma investigação de surto pergunta.
    private static let permitidasAposVencer: Set<AcaoSobreLote> = [
        .darBaixa, .consultar, .registrarTemperatura
    ]

    public static func verificar(
        lote: Lote,
        acao: AcaoSobreLote,
        agora: Date,
        calendario: Calendar = .brasileiro
    ) -> Permissao {
        if let baixa = lote.baixa {
            return acao == .consultar
                ? .liberada
                : .recusada(
                    motivo: "Este lote já recebeu baixa por \(baixa.motivo.rotulo.lowercased()). "
                        + "Só a consulta continua disponível."
                )
        }

        guard lote.situacao(agora: agora) == .vencido else { return .liberada }

        if permitidasAposVencer.contains(acao) { return .liberada }

        return .recusada(
            motivo: "Lote vencido em \(Self.formatar(lote.validade.venceEm, calendario)). "
                + "Registre a baixa: \(acao.rotulo.lowercased()) colocaria de volta em uso "
                + "um alimento fora do prazo."
        )
    }

    /// Atalho para a tela: pode ou não pode.
    public static func pode(lote: Lote, acao: AcaoSobreLote, agora: Date) -> Bool {
        verificar(lote: lote, acao: acao, agora: agora) == .liberada
    }

    private static func formatar(_ data: Date, _ calendario: Calendar) -> String {
        let c = calendario.dateComponents([.day, .month, .year], from: data)
        return String(format: "%02d/%02d/%04d", c.day ?? 0, c.month ?? 0, c.year ?? 0)
    }
}
