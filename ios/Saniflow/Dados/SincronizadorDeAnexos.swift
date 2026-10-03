import Foundation
import SwiftData
import SaniflowKit

@MainActor
struct SincronizadorDeAnexos {
    let repositorio: Repositorio
    let sessao: Sessao
    let api: ApiSaniflow

    func enviar(profissionalId: String) async -> Bool {
        let pendentes = repositorio.buscarModelos(AnexoLocal.self, onde: #Predicate { !$0.enviado }, ordenadoPor: [SortDescriptor(\.capturadoEm)])
        var sucesso = true
        for anexo in pendentes.prefix(20) {
            do {
                guard sessao.profissionalId?.valor == profissionalId, !sessao.emDemonstracao,
                      repositorio.unidade(Id(anexo.unidadeId)) != nil, repositorio.visita(Id(anexo.visitaId))?.unidadeId == anexo.unidadeId else { throw ApiSaniflow.FalhaDeArquivo.resposta }
                let arquivo = URL(fileURLWithPath: anexo.caminhoLocal).standardizedFileURL.resolvingSymlinksInPath()
                let pasta = URL.documentsDirectory.appending(path: "evidencias/\(BancoLocal.escopo(daConta: profissionalId))").path + "/"
                guard arquivo.path.hasPrefix(pasta), let tamanho = try arquivo.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                      tamanho > 0, tamanho <= 5 * 1024 * 1024 else { throw ApiSaniflow.FalhaDeArquivo.limite }
                let dados = try Data(contentsOf: arquivo)
                let confirmacao = try await api.enviarFoto(Id(anexo.identificador), unidade: Id(anexo.unidadeId), visita: Id(anexo.visitaId), capturadaEm: anexo.capturadoEm, dados: dados)
                guard sessao.profissionalId?.valor == profissionalId, !sessao.emDemonstracao else { return false }
                anexo.sha256 = confirmacao.sha256; anexo.caminhoRemoto = confirmacao.caminho; anexo.enviado = true; anexo.ultimoErro = nil
                try repositorio.contexto.save()
            } catch {
                anexo.tentativas += 1; anexo.ultimoErro = error.localizedDescription
                try? repositorio.contexto.save()
                sucesso = false
            }
        }
        return sucesso && pendentes.count <= 20
    }

    func baixar(profissionalId: String) async -> Bool {
        var sucesso = true
        var baixados = 0
        for anexo in repositorio.buscarModelos(AnexoLocal.self) where anexo.enviado {
            guard let hash = anexo.sha256, repositorio.unidade(Id(anexo.unidadeId)) != nil else { continue }
            let arquivo = URL(fileURLWithPath: anexo.caminhoLocal)
            if let bytes = try? Data(contentsOf: arquivo), ApiSaniflow.sha256(bytes) == hash { continue }
            guard baixados < 20 else { return false }
            do {
                let bytes = try await api.baixarFoto(Id(anexo.identificador), sha256: hash)
                guard sessao.profissionalId?.valor == profissionalId, !sessao.emDemonstracao else { return false }
                try FileManager.default.createDirectory(at: arquivo.deletingLastPathComponent(), withIntermediateDirectories: true)
                try bytes.write(to: arquivo, options: [.atomic, .completeFileProtection])
                baixados += 1
            } catch { anexo.ultimoErro = error.localizedDescription; sucesso = false }
        }
        try? repositorio.contexto.save()
        return sucesso
    }

    func dependenciasEnviadas(_ alteracao: AlteracaoPendente) -> Bool {
        guard [.respostaDeVisita, .naoConformidade].contains(alteracao.entidade) else { return true }
        guard let preparado = try? CorpoDeSincronizacao.preparar(alteracao.corpo, entidade: alteracao.entidade),
              let b = (try? JSONSerialization.jsonObject(with: Data(preparado.utf8))) as? [String: Any],
              let ids = b["anexos"] as? [String] else { return false }
        return ids.allSatisfy { id in
            repositorio.primeiroModelo(AnexoLocal.self, onde: #Predicate { $0.identificador == id })?.enviado == true
        }
    }
}
