import Foundation
import SwiftData
import SaniflowKit

/// Executada somente nos arquivos já separados por conta, antes das consultas.
/// Preserva corpos da fila e versões; colisões desfazem a transação inteira.
@MainActor
enum NormalizacaoDeIdsLegados {
    enum Falha: Error { case identificadorDuplicado }
    static func aplicar(_ c: ModelContext) throws {
        let autoSave = c.autosaveEnabled
        c.autosaveEnabled = false
        defer { c.autosaveEnabled = autoSave }
        func simples<T: PersistentModel>(_ tipo: T.Type, _ id: ReferenceWritableKeyPath<T, String>,
            _ campos: [ReferenceWritableKeyPath<T, String>] = [], _ opcionais: [ReferenceWritableKeyPath<T, String?>] = []) throws -> [T] {
            let linhas = try c.fetch(FetchDescriptor<T>())
            let chaves = linhas.map { Id($0[keyPath: id]).valor }
            guard Set(chaves).count == chaves.count else { throw Falha.identificadorDuplicado }
            for linha in linhas {
                let chave = Id(linha[keyPath: id]).valor
                if linha[keyPath: id] != chave { linha[keyPath: id] = chave }
                for campo in campos {
                    let nova = Id(linha[keyPath: campo]).valor
                    if linha[keyPath: campo] != nova { linha[keyPath: campo] = nova }
                }
                for campo in opcionais {
                    let nova = linha[keyPath: campo].map { Id($0).valor }
                    if linha[keyPath: campo] != nova { linha[keyPath: campo] = nova }
                }
            }
            return linhas
        }
        func composta(_ valor: String) -> String { valor.split(separator: ":", omittingEmptySubsequences: false).map { Id(String($0)).valor }.joined(separator: ":") }
        do {
            _ = try simples(UnidadeLocal.self, \.identificador)
            let pessoas = try simples(ProfissionalLocal.self, \.identificador)
            for pessoa in pessoas {
                let unidades = pessoa.unidades.map { Id($0).valor }
                if pessoa.unidades != unidades { pessoa.unidades = unidades }
                if let dados = pessoa.modulosPorUnidadeJson.data(using: .utf8), let vinculos = try JSONSerialization.jsonObject(with: dados) as? [String: Any] {
                    let pares = vinculos.map { (Id($0.key).valor, $0.value) }
                    guard Set(pares.map(\.0)).count == pares.count else { throw Falha.identificadorDuplicado }
                    let vinculosJson = ImportadorDeSnapshot.json(Dictionary(uniqueKeysWithValues: pares))
                    if pessoa.modulosPorUnidadeJson != vinculosJson { pessoa.modulosPorUnidadeJson = vinculosJson }
                }
            }
            _ = try simples(ProdutoLocal.self, \.identificador, [\.unidadeId], [\.fichaTecnicaId])
            _ = try simples(EquipamentoLocal.self, \.identificador, [\.unidadeId])
            _ = try simples(LoteLocal.self, \.identificador, [\.unidadeId, \.produtoId, \.autorId])
            _ = try simples(MovimentoLocal.self, \.identificador, [\.loteId, \.autorId])
            _ = try simples(MedicaoLocal.self, \.identificador, [\.unidadeId, \.equipamentoId, \.autorId])
            _ = try simples(ResfriamentoLocal.self, \.identificador, [\.unidadeId, \.autorId], [\.loteId])
            _ = try simples(RoteiroLocal.self, \.identificador)
            _ = try simples(VisitaLocal.self, \.identificador, [\.unidadeId, \.roteiroId, \.donoId])
            for resposta in try c.fetch(FetchDescriptor<RespostaLocal>()) {
                let item = Id(resposta.itemId).valor, anexos = resposta.anexos.map { Id($0).valor }
                if resposta.itemId != item { resposta.itemId = item }
                if resposta.anexos != anexos { resposta.anexos = anexos }
            }
            let ncs = try simples(NaoConformidadeLocal.self, \.identificador, [\.unidadeId], [\.itemId])
            for nc in ncs { let anexos = nc.anexos.map { Id($0).valor }; if nc.anexos != anexos { nc.anexos = anexos } }
            _ = try simples(DocumentoLocal.self, \.identificador, [\.unidadeId])
            _ = try simples(CompromissoLocal.self, \.identificador, [\.unidadeId, \.profissionalId])
            _ = try simples(InsumoLocal.self, \.identificador, [\.unidadeId])
            _ = try simples(FichaLocal.self, \.identificador, [\.unidadeId])
            _ = try simples(TrabalhoDeImpressaoLocal.self, \.identificador, [\.unidadeId])
            _ = try simples(AlteracaoPendenteLocal.self, \.identificador, [\.registroId, \.autorId])
            _ = try simples(EventoDeTrilhaLocal.self, \.identificador, [\.registroId, \.autorId], [\.unidadeId, \.corrigeEvento])
            _ = try simples(AnexoLocal.self, \.identificador, [\.unidadeId, \.visitaId])
            let versoes = try c.fetch(FetchDescriptor<VersaoDeRegistroLocal>())
            guard Set(versoes.map { composta($0.chave) }).count == versoes.count else { throw Falha.identificadorDuplicado }
            for versao in versoes { let chave = composta(versao.chave); if versao.chave != chave { versao.chave = chave } }
            let faixas = try c.fetch(FetchDescriptor<FaixaDeSequencialLocal>())
            guard Set(faixas.map { composta($0.chave) }).count == faixas.count else { throw Falha.identificadorDuplicado }
            for faixa in faixas {
                let chave = composta(faixa.chave), unidade = Id(faixa.unidadeId).valor
                if faixa.chave != chave { faixa.chave = chave }
                if faixa.unidadeId != unidade { faixa.unidadeId = unidade }
            }
            if c.hasChanges { try c.save() }
        } catch { c.rollback(); throw error }
    }
}
