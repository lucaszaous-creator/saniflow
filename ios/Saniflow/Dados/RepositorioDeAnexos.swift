import Foundation
import SwiftData
import SaniflowKit

@MainActor
extension Repositorio {
    func registrarAnexos(_ anexos: [Anexo], unidade: Id, visita: Id) -> Bool {
        for anexo in anexos {
            let id = anexo.id.valor
            if let antigo = primeiroModelo(AnexoLocal.self, onde: #Predicate { $0.identificador == id }) {
                guard antigo.unidadeId == unidade.valor, antigo.visitaId == visita.valor else { return false }
                continue
            }
            guard UUID(uuidString: id) != nil else { return false }
            let origem = URL(fileURLWithPath: anexo.caminhoLocal).standardizedFileURL.resolvingSymlinksInPath()
            let privada = Anexos.pastaDeEvidencias.standardizedFileURL.resolvingSymlinksInPath().path + "/"
            guard origem.path.hasPrefix(privada), let atributos = try? origem.resourceValues(forKeys: [.fileSizeKey]),
                  let tamanho = atributos.fileSize, tamanho > 0, tamanho <= 5 * 1024 * 1024,
                  let bytes = try? Data(contentsOf: origem), bytes.starts(with: Data([0xff, 0xd8, 0xff])) else { return false }
            let destino = Anexos.url(de: anexo.id)
            do { if origem != destino { try bytes.write(to: destino, options: [.atomic, .completeFileProtection]) } }
            catch { return false }
            contexto.insert(AnexoLocal(identificador: id, unidadeId: unidade.valor, visitaId: visita.valor,
                capturadoEm: anexo.capturadoEm, caminhoLocal: destino.path))
        }
        return true
    }
}
