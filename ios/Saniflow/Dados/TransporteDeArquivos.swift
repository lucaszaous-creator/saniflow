import CryptoKit
import Foundation
import SaniflowKit

extension ApiSaniflow {
    enum FalhaDeArquivo: LocalizedError {
        case identificador, resposta, limite, conteudo, revisao
        var errorDescription: String? {
            switch self {
            case .identificador: "Identificação do arquivo inválida."
            case .resposta: "Arquivo indisponível para esta conta. Sincronize e tente novamente."
            case .limite: "O arquivo excede o tamanho permitido."
            case .conteudo: "O servidor devolveu um arquivo inválido."
            case .revisao: "O arquivo mudou. Sincronize os dados antes de abrir novamente."
            }
        }
    }

    static func sha256(_ dados: Data) -> String {
        SHA256.hash(data: dados).map { String(format: "%02x", $0) }.joined()
    }

    func baixarPdfDocumento(_ id: Id, revisao: String) async throws -> Data {
        try await baixarArquivo(id: id, caminho: "v1/documentos", revisao: revisao,
            tipo: "application/pdf", limite: 10 * 1024 * 1024, assinatura: Data("%PDF-".utf8))
    }

    func baixarFoto(_ id: Id, sha256: String) async throws -> Data {
        let dados = try await baixarArquivo(id: id, caminho: "v1/anexos", revisao: sha256,
            tipo: "image/jpeg", limite: 5 * 1024 * 1024, assinatura: Data([0xff, 0xd8, 0xff]))
        guard Self.sha256(dados) == sha256 else { throw FalhaDeArquivo.revisao }
        return dados
    }

    private func baixarArquivo(id: Id, caminho: String, revisao: String, tipo: String, limite: Int, assinatura: Data) async throws -> Data {
        guard UUID(uuidString: id.valor) != nil, revisao.count == 64, revisao.allSatisfy({ $0.isHexDigit }) else { throw FalhaDeArquivo.identificador }
        guard let token = await token(), !token.isEmpty else { throw ErroDaApi.sessaoExpirada }
        var pedido = URLRequest(url: base.appending(path: "\(caminho)/\(id.valor)/arquivo"))
        pedido.timeoutInterval = 30
        pedido.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        let (bytes, resposta) = try await sessaoDeRede.bytes(for: pedido)
        guard let http = resposta as? HTTPURLResponse, http.statusCode == 200 else { throw FalhaDeArquivo.resposta }
        guard http.mimeType == tipo else { throw FalhaDeArquivo.conteudo }
        guard http.value(forHTTPHeaderField: "X-Saniflow-File-Revision") == revisao else { throw FalhaDeArquivo.revisao }
        guard http.expectedContentLength <= Int64(limite) else { throw FalhaDeArquivo.limite }
        var dados = Data()
        for try await byte in bytes {
            guard dados.count < limite else { throw FalhaDeArquivo.limite }
            dados.append(byte)
        }
        guard dados.starts(with: assinatura) else { throw FalhaDeArquivo.conteudo }
        return dados
    }

    struct ConfirmacaoDeAnexo: Decodable {
        let id: String
        let sha256: String
        let caminho: String
    }

    func enviarFoto(_ id: Id, unidade: Id, visita: Id, capturadaEm: Date, dados: Data) async throws -> ConfirmacaoDeAnexo {
        guard [id, unidade, visita].allSatisfy({ UUID(uuidString: $0.valor) != nil }) else { throw FalhaDeArquivo.identificador }
        guard dados.count >= 4, dados.count <= 5 * 1024 * 1024 else { throw FalhaDeArquivo.limite }
        guard dados.starts(with: Data([0xff, 0xd8, 0xff])) else { throw FalhaDeArquivo.conteudo }
        guard let token = await token(), !token.isEmpty else { throw ErroDaApi.sessaoExpirada }
        let hash = Self.sha256(dados)
        var pedido = URLRequest(url: base.appending(path: "v1/anexos/\(id.valor)/arquivo"))
        pedido.httpMethod = "POST"; pedido.timeoutInterval = 30
        pedido.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        pedido.setValue("application/json", forHTTPHeaderField: "Content-Type")
        pedido.setValue("ios", forHTTPHeaderField: "X-Saniflow-Cliente")
        pedido.httpBody = try JSONSerialization.data(withJSONObject: ["unidadeId": unidade.valor, "visitaId": visita.valor,
            "tipo": "image/jpeg", "capturadoEmMillis": Int64(capturadaEm.timeIntervalSince1970 * 1000), "sha256": hash, "conteudo": dados.base64EncodedString()])
        let (corpo, resposta) = try await sessaoDeRede.data(for: pedido)
        guard let http = resposta as? HTTPURLResponse, [200, 201].contains(http.statusCode) else { throw FalhaDeArquivo.resposta }
        let confirmacao = try JSONDecoder().decode(ConfirmacaoDeAnexo.self, from: corpo)
        guard Id(confirmacao.id) == id, confirmacao.sha256 == hash, !confirmacao.caminho.isEmpty else { throw FalhaDeArquivo.revisao }
        return confirmacao
    }
}
