import Foundation
import SwiftData
import SaniflowKit

@MainActor
final class ArquivosDeDocumentos {
    let repositorio: Repositorio
    let sessao: Sessao
    let api: ApiSaniflow
    init(repositorio: Repositorio, sessao: Sessao, api: ApiSaniflow = ApiSaniflow()) {
        self.repositorio = repositorio; self.sessao = sessao; self.api = api
    }

    func obter(_ id: Id) async throws -> URL {
        guard sessao.autenticado, !sessao.emDemonstracao, let pessoa = sessao.profissionalId,
              let credencial = Cofre().ler(), credencial.profissionalId == pessoa.valor, credencial.valida(em: .now) else { throw ApiSaniflow.ErroDaApi.sessaoExpirada }
        let identificador = id.valor
        guard UUID(uuidString: identificador) != nil,
              let documento = repositorio.primeiroModelo(DocumentoLocal.self, onde: #Predicate { $0.identificador == identificador }),
              documento.unidadeId == sessao.unidadeAtual?.valor, let caminho = documento.arquivoCaminho else { throw ApiSaniflow.FalhaDeArquivo.resposta }
        let unidade = documento.unidadeId
        let revisao = ApiSaniflow.sha256(Data(caminho.utf8))
        let pasta = URL.applicationSupportDirectory.appending(path: "documentos/\(BancoLocal.escopo(daConta: pessoa.valor))/\(identificador)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
        let arquivo = pasta.appending(path: "\(revisao).pdf")
        if let dados = try? Data(contentsOf: arquivo), dados.count <= 10 * 1024 * 1024, dados.starts(with: Data("%PDF-".utf8)) {
            return arquivo
        }
        let token = credencial.token
        let cliente = ApiSaniflow(base: api.base, token: { token }, sessaoDeRede: api.sessaoDeRede)
        let dados = try await cliente.baixarPdfDocumento(id, revisao: revisao)
        guard sessao.autenticado, sessao.profissionalId == pessoa, sessao.unidadeAtual?.valor == unidade,
              repositorio.primeiroModelo(DocumentoLocal.self, onde: #Predicate { $0.identificador == identificador })?.arquivoCaminho == caminho else { throw ApiSaniflow.FalhaDeArquivo.revisao }
        try dados.write(to: arquivo, options: [.atomic, .completeFileProtection])
        return arquivo
    }
}
