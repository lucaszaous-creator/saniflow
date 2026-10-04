import SaniflowKit

enum PlanejamentoDeVersao {
    static func proxima(tipo: TipoDeAlteracao, cadastro: Bool, versaoLida: Int?, anteriores: [AlteracaoPendenteLocal]) -> Int? {
        if tipo == .criacao { return 0 }
        guard !anteriores.isEmpty else { return versaoLida }
        if cadastro && tipo == .atualizacao {
            return anteriores.contains { $0.tipo == "criacao" } ? 1 : anteriores.first?.versaoBase
        }
        guard let anterior = anteriores.last else { return versaoLida }
        if anterior.tipo == "criacao" { return 1 }
        return anterior.versaoBase.map { $0 + 1 }
    }
}
