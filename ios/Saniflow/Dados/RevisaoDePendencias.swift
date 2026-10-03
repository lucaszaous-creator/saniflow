import Foundation
import SwiftData
import SaniflowKit

@MainActor
struct RevisaoDePendencias {
    let repositorio: Repositorio
    let sessao: Sessao
    let api: ApiSaniflow
    init(repositorio: Repositorio, sessao: Sessao, api: ApiSaniflow = ApiSaniflow()) {
        self.repositorio = repositorio; self.sessao = sessao; self.api = api
    }

    /// Chamado após a pessoa confirmar arquivamento; nenhuma versão é adotada para reenviar.
    func arquivarERecarregar(_ id: String) async throws {
        guard let pessoa = sessao.profissionalId, !sessao.emDemonstracao, let credencial = Cofre().ler(),
              credencial.profissionalId == pessoa.valor, credencial.valida(em: .now),
              let escolhida = repositorio.alteracoesPendentes().first(where: { $0.id.valor == id && $0.autoria.profissionalId == pessoa }) else { throw ApiSaniflow.ErroDaApi.sessaoExpirada }
        let token = credencial.token
        let cliente = ApiSaniflow(base: api.base, token: { token }, sessaoDeRede: api.sessaoDeRede)
        let snapshot = try await cliente.baixarSnapshot()
        guard sessao.profissionalId == pessoa, !sessao.emDemonstracao,
              let raiz = try JSONSerialization.jsonObject(with: snapshot) as? [String: Any],
              let tipos = raiz["registros"] as? [String: [[String: Any]]] else { throw ApiSaniflow.FalhaDeArquivo.resposta }
        let chave = ImportadorDeSnapshot.chave(entidade: escolhida.entidade.rawValue, id: escolhida.registroId.valor, corpo: escolhida.corpo)
        let remotas = tipos.flatMap { tipo, linhas in linhas.map { (ImportadorDeSnapshot.enumSwift(tipo), $0) } }
        guard let remoto = remotas.first(where: { tipo, linha in
            tipo == escolhida.entidade.rawValue && ImportadorDeSnapshot.chave(entidade: tipo, id: ImportadorDeSnapshot.texto(linha, "id") ?? "",
                corpo: ImportadorDeSnapshot.json(linha["corpo"] ?? [:])) == chave
        })?.1, let unidade = ImportadorDeSnapshot.texto(remoto, "unidadeId") else { throw ApiSaniflow.FalhaDeArquivo.resposta }
        let grupo = repositorio.buscarModelos(AlteracaoPendenteLocal.self).filter {
            $0.autorId == pessoa.valor && $0.entidade == escolhida.entidade.rawValue && ImportadorDeSnapshot.chave(entidade: $0.entidade, id: $0.registroId, corpo: $0.corpo) == chave
        }
        guard grupo.contains(where: { $0.identificador == id }) else { throw ApiSaniflow.FalhaDeArquivo.revisao }
        let arquivo = URL.applicationSupportDirectory.appending(path: "pendencias-arquivadas/\(BancoLocal.escopo(daConta: pessoa.valor))/\(Id.novo().valor).json")
        try FileManager.default.createDirectory(at: arquivo.deletingLastPathComponent(), withIntermediateDirectories: true)
        let copia: [[String: Any]] = grupo.map { linha in
            ["id": linha.identificador, "entidade": linha.entidade, "registroId": linha.registroId,
             "tipo": linha.tipo, "corpo": linha.corpo, "criadaEmMillis": linha.criadaEm.timeIntervalSince1970 * 1000,
             "autorId": linha.autorId, "autorNome": linha.autorNome, "tentativas": linha.tentativas,
             "versaoBase": linha.versaoBase.map { $0 as Any } ?? NSNull(),
             "ultimaTentativaEmMillis": linha.ultimaTentativaEm.map { $0.timeIntervalSince1970 * 1000 as Any } ?? NSNull(),
             "ultimoErro": linha.ultimoErro.map { $0 as Any } ?? NSNull()]
        }
        try JSONSerialization.data(withJSONObject: copia, options: [.sortedKeys]).write(to: arquivo, options: [.atomic, .completeFileProtection])
        do {
            for linha in grupo { repositorio.contexto.delete(linha) }
            try ImportadorDeSnapshot.aplicar(snapshot, em: repositorio.contexto, profissionalId: pessoa.valor)
            repositorio.apenasTrilha(entidade: escolhida.entidade, registroId: escolhida.registroId, acao: .alteracao,
                descricao: "Pendência local arquivada após revisão; versão atual do servidor restaurada.", autoria: sessao.autoria(), unidadeId: Id(unidade))
        } catch { repositorio.contexto.rollback(); throw error }
    }

    func tentarNovamente(_ id: String) {
        guard let autor = sessao.profissionalId?.valor else { return }
        let linhas = repositorio.buscarModelos(AlteracaoPendenteLocal.self)
        guard let linha = linhas.first(where: { $0.identificador == id && $0.autorId == autor }) else { return }
        // O corpo, o id e a base continuam iguais: reenvio pode ser idempotente.
        linha.tentativas = 0; linha.ultimaTentativaEm = nil; linha.ultimoErro = nil
        repositorio.salvar()
    }
}
