import Foundation
import SaniflowKit

/// O registro de um recolhimento, para compartilhar.
///
/// O Android gera um PDF com a faixa da consultoria (`RelatorioDeRecolhimento`
/// em `RelatorioEmPdf.kt`); no iOS o mesmo conteúdo sai em texto pela folha de
/// compartilhamento, que chega a e-mail e WhatsApp sem depender de leitor de
/// PDF. Os campos e a ordem são os do relatório do Android: referência, insumo,
/// fornecedor, período, quem decidiu, os lotes recolhidos, os que falharam, os
/// que ficaram de fora por escolha e os que já estavam fora de uso.
struct RelatorioDeRecolhimento: Equatable {
    var referencia: String
    var insumo: String
    var fornecedor: String?
    var loteDoFornecedor: String?
    var periodo: String
    var decididoPor: String
    var registroProfissional: String?
    var decididoEm: String
    var motivo: String
    var recolhidos: [LoteAtingido]
    var falhas: [LoteAtingido]
    var naoMarcados: [LoteAtingido]
    var foraDeUso: [LoteAtingido]

    var texto: String {
        func linha(_ a: LoteAtingido) -> String {
            "• \(a.lote.codigo) · \(a.lote.nomeDoProduto) · \(a.lote.nomeDaUnidade) · produzido \(a.lote.manipuladoEm.br) · validade \(a.lote.venceEm.br)"
        }
        var partes: [String] = [
            "Recolhimento \(referencia)",
            "Insumo: \(insumo.trimmingCharacters(in: .whitespacesAndNewlines))"
        ]
        let limpo: (String?) -> String? = { valor in
            let texto = valor?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return texto.isEmpty ? nil : texto
        }
        let origem = [limpo(fornecedor), limpo(loteDoFornecedor).map { "lote \($0)" }].compactMap { $0 }
        if !origem.isEmpty { partes.append("Fornecedor: \(origem.joined(separator: ", "))") }
        partes.append("Produção considerada: \(periodo)")
        partes.append("Decidido por \(decididoPor)" + (registroProfissional.map { " (\($0))" } ?? "") + " em \(decididoEm)")
        partes.append("Motivo: \(motivo.trimmingCharacters(in: .whitespacesAndNewlines))")
        partes.append("")
        partes.append(recolhidos.count == 1 ? "1 lote recolhido:" : "\(recolhidos.count) lotes recolhidos:")
        partes.append(contentsOf: recolhidos.map(linha))
        if !falhas.isEmpty {
            partes.append("")
            partes.append("Não gravados neste aparelho (refaça a baixa):")
            partes.append(contentsOf: falhas.map(linha))
        }
        if !naoMarcados.isEmpty {
            partes.append("")
            partes.append("Produzidos com o insumo e deixados de fora por decisão de quem recolheu:")
            partes.append(contentsOf: naoMarcados.map(linha))
        }
        if !foraDeUso.isEmpty {
            partes.append("")
            partes.append("Já fora de uso antes do recolhimento:")
            partes.append(contentsOf: foraDeUso.map { "\(linha($0)) · \($0.situacao.rotulo.lowercased())" })
        }
        partes.append("")
        partes.append("Cada lote recolhido recebeu baixa com motivo Recolhimento e segue para o servidor na próxima sincronização.")
        return partes.joined(separator: "\n")
    }
}

/// Janela de produção considerada no recolhimento.
enum JanelaDoRecolhimento: CaseIterable, Hashable {
    case sete, trinta, noventa, tudo

    var rotulo: String {
        switch self {
        case .sete: "7 dias"
        case .trinta: "30 dias"
        case .noventa: "90 dias"
        case .tudo: "Todo o histórico"
        }
    }

    var dias: Int? {
        switch self {
        case .sete: 7
        case .trinta: 30
        case .noventa: 90
        case .tudo: nil
        }
    }

    /// Desde quando: a semana antes do lote de origem vence a janela escolhida.
    static func inicio(janela: JanelaDoRecolhimento, desdeOLote: DataCivil?, hoje: DataCivil) -> DataCivil? {
        desdeOLote ?? janela.dias.map { hoje.somandoDias(-$0) }
    }
}
