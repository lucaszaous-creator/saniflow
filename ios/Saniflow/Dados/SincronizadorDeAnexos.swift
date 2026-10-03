import Foundation
import SwiftData
import SaniflowKit

@MainActor
struct SincronizadorDeAnexos {
    let repositorio: Repositorio
    let sessao: Sessao
    let api: ApiSaniflow

    func enviar(profissionalId: String) async -> Bool {
        let legadosRecuperados = recuperarLegados(profissionalId: profissionalId)
        let pendentes = repositorio.buscarModelos(AnexoLocal.self, onde: #Predicate { !$0.enviado }, ordenadoPor: [SortDescriptor(\.capturadoEm)])
        var sucesso = legadosRecuperados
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

    /// Recupera somente fotos referenciadas pela fila desta conta, em pasta privada conhecida.
    /// Um arquivo solto ou na pasta de outra conta nunca é adotado.
    func recuperarLegados(profissionalId: String) -> Bool {
        guard sessao.profissionalId?.valor == profissionalId, !sessao.emDemonstracao else { return false }
        let raiz = URL.documentsDirectory.appending(path: "evidencias").standardizedFileURL.resolvingSymlinksInPath()
        let pasta = raiz.appending(path: BancoLocal.escopo(daConta: profissionalId))
        var sucesso = true
        for linha in repositorio.buscarModelos(AlteracaoPendenteLocal.self) where linha.autorId == profissionalId &&
            [Entidade.respostaDeVisita.rawValue, Entidade.naoConformidade.rawValue].contains(linha.entidade) {
            guard let corpo = (try? JSONSerialization.jsonObject(with: Data(linha.corpo.utf8))) as? [String: Any],
                  let visitaId = ImportadorDeSnapshot.texto(corpo, "visitaId"),
                  let visita = repositorio.visita(Id(visitaId)), repositorio.unidade(Id(visita.unidadeId)) != nil,
                  let fotos = corpo["anexos"] as? [[String: Any]] else { continue }
            for objeto in fotos {
                guard let anexo = Serializacao.valor(Anexo.self, de: ImportadorDeSnapshot.json(objeto)) else { sucesso = false; continue }
                let id = anexo.id.valor
                if repositorio.primeiroModelo(AnexoLocal.self, onde: #Predicate { $0.identificador == id }) != nil { continue }
                do {
                    guard UUID(uuidString: id) != nil else { throw ApiSaniflow.FalhaDeArquivo.identificador }
                    let origem = URL(fileURLWithPath: anexo.caminhoLocal).standardizedFileURL.resolvingSymlinksInPath()
                    let pai = (origem.deletingLastPathComponent().path as NSString).standardizingPath
                    let raizPrivada = (raiz.path as NSString).standardizingPath
                    let pastaDaConta = (pasta.path as NSString).standardizingPath
                    guard pai == raizPrivada || pai == pastaDaConta,
                          let tamanho = try origem.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                          tamanho > 0, tamanho <= 5 * 1024 * 1024 else { throw ApiSaniflow.FalhaDeArquivo.limite }
                    let dados = try Data(contentsOf: origem)
                    guard dados.starts(with: Data([0xff, 0xd8, 0xff])) else { throw ApiSaniflow.FalhaDeArquivo.conteudo }
                    try FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
                    let destino = pasta.appending(path: "\(id).jpg")
                    if destino != origem { try dados.write(to: destino, options: [.atomic, .completeFileProtection]) }
                    repositorio.contexto.insert(AnexoLocal(identificador: id, unidadeId: visita.unidadeId, visitaId: visitaId,
                        capturadoEm: anexo.capturadoEm, caminhoLocal: destino.path))
                } catch {
                    linha.ultimoErro = "Uma foto anterior ainda não pôde ser recuperada neste aparelho. O registro permanece na fila."
                    sucesso = false
                }
            }
        }
        do { try repositorio.contexto.save() } catch { repositorio.contexto.rollback(); return false }
        return sucesso
    }

    func baixar(profissionalId: String) async -> Bool {
        var sucesso = true
        var baixados = 0
        for anexo in repositorio.buscarModelos(AnexoLocal.self) where anexo.enviado {
            guard let hash = anexo.sha256, repositorio.unidade(Id(anexo.unidadeId)) != nil else { continue }
            let arquivo = URL(fileURLWithPath: anexo.caminhoLocal).standardizedFileURL.resolvingSymlinksInPath()
            let pasta = URL.documentsDirectory.appending(path: "evidencias/\(BancoLocal.escopo(daConta: profissionalId))").path + "/"
            guard arquivo.path.hasPrefix(pasta) else { sucesso = false; continue }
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
