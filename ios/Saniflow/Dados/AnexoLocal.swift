import Foundation
import SwiftData

@Model
final class AnexoLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var visitaId: String
    var capturadoEm: Date
    var caminhoLocal: String
    var enviado: Bool
    var sha256: String?
    var caminhoRemoto: String?
    var tentativas: Int = 0
    var ultimoErro: String?
    init(identificador: String, unidadeId: String, visitaId: String, capturadoEm: Date, caminhoLocal: String, enviado: Bool = false) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.visitaId = visitaId
        self.capturadoEm = capturadoEm; self.caminhoLocal = caminhoLocal; self.enviado = enviado
    }
}
