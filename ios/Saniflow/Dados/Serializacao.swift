import Foundation
import SaniflowKit

/// O que não cabe em coluna vai para JSON.
///
/// Só entra aqui o que nunca é consultado: regra de validade, leituras de curva,
/// itens de roteiro, ingredientes. Nada disso aparece em `#Predicate`, então
/// guardar como texto não custa desempenho — e evita uma tabela relacional para
/// dado que sempre é lido inteiro junto com o pai.
enum Serializacao {

    static let codificador: JSONEncoder = {
        let codificador = JSONEncoder()
        codificador.dateEncodingStrategy = .millisecondsSince1970
        return codificador
    }()

    static let decodificador: JSONDecoder = {
        let decodificador = JSONDecoder()
        decodificador.dateDecodingStrategy = .millisecondsSince1970
        return decodificador
    }()

    static func texto<T: Encodable>(_ valor: T) -> String {
        guard let dados = try? codificador.encode(valor) else { return "null" }
        return String(decoding: dados, as: UTF8.self)
    }

    static func valor<T: Decodable>(_ tipo: T.Type, de texto: String) -> T? {
        try? decodificador.decode(tipo, from: Data(texto.utf8))
    }

    // MARK: Regras de validade

    static func regra(de texto: String) -> RegraDeValidade? {
        valor(RegraDeValidade.self, de: texto)
    }

    static func regras(de texto: String) -> [Conservacao: RegraDeValidade] {
        guard let bruto = valor([String: RegraDeValidade].self, de: texto) else { return [:] }
        var resultado: [Conservacao: RegraDeValidade] = [:]
        for (chave, regra) in bruto {
            if let conservacao = Conservacao(rawValue: chave) { resultado[conservacao] = regra }
        }
        return resultado
    }

    static func texto(regras: [Conservacao: RegraDeValidade]) -> String {
        var bruto: [String: RegraDeValidade] = [:]
        for (conservacao, regra) in regras { bruto[conservacao.rawValue] = regra }
        return texto(bruto)
    }

    // MARK: Resfriamento

    static func leituras(de texto: String) -> [LeituraDeResfriamento] {
        valor([LeituraDeResfriamento].self, de: texto) ?? []
    }

    static func texto(leituras: [LeituraDeResfriamento]) -> String { texto(leituras) }

    // MARK: Roteiro

    static func itensDeRoteiro(de texto: String) -> [ItemDeRoteiro]? {
        valor([ItemDeRoteiro].self, de: texto)
    }

    static func texto(itens: [ItemDeRoteiro]) -> String { texto(itens) }

    // MARK: Ficha técnica

    static func composicao(de texto: String) -> ComposicaoNutricional {
        valor(ComposicaoNutricional.self, de: texto) ?? .zero
    }

    static func ingredientes(de texto: String) -> [IngredienteDaFicha] {
        valor([IngredienteDaFicha].self, de: texto) ?? []
    }

    static func passos(de texto: String) -> [PassoDePreparo] {
        valor([PassoDePreparo].self, de: texto) ?? []
    }

    // MARK: Impressão

    static func itensDeImpressao(de texto: String) -> [ItemDeImpressao] {
        valor([ItemDeImpressao].self, de: texto) ?? []
    }
}

/// Onde ficam as fotos de evidência e os relatórios.
///
/// Tudo no contêiner privado do aplicativo, fora da biblioteca de fotos: a foto
/// de uma não conformidade é registro do cliente e não deve aparecer no rolo da
/// câmera de quem fez a vistoria.
enum Anexos {

    private static var escopo: String {
        let preferencias = UserDefaults(suiteName: "group.br.com.saniflow") ?? .standard
        if preferencias.bool(forKey: "sessao_de_demonstracao") { return "demonstracao" }
        guard let id = preferencias.string(forKey: "profissional_id") else { return "sem-sessao" }
        return "conta-" + ApiSaniflow.sha256(Data(id.utf8))
    }

    static var pastaDeEvidencias: URL {
        let pasta = URL.documentsDirectory.appending(path: "evidencias/\(escopo)")
        try? FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
        return pasta
    }

    static var pastaDeRelatorios: URL {
        let pasta = URL.documentsDirectory.appending(path: "relatorios/\(escopo)")
        try? FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
        return pasta
    }

    static func url(de identificador: Id) -> URL {
        let nome = UUID(uuidString: identificador.valor)?.uuidString.lowercased() ?? ApiSaniflow.sha256(Data(identificador.valor.utf8))
        return pastaDeEvidencias.appending(path: "\(nome).jpg")
    }

    static func caminho(de identificador: Id) -> String {
        url(de: identificador).path(percentEncoded: false)
    }

    /// Espaço ocupado pelas evidências ainda não enviadas.
    ///
    /// A tela de sincronização mostra este número: uma visita com quarenta fotos
    /// ocupa espaço real, e a pessoa precisa saber disso antes de o iPhone avisar
    /// que está sem armazenamento no meio de outra vistoria.
    static func espacoOcupadoEmBytes() -> Int64 {
        let arquivos = (try? FileManager.default.contentsOfDirectory(
            at: pastaDeEvidencias, includingPropertiesForKeys: [.fileSizeKey]
        )) ?? []

        return arquivos.reduce(Int64(0)) { total, arquivo in
            let tamanho = (try? arquivo.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            return total + Int64(tamanho)
        }
    }
}
