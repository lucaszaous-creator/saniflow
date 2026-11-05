import Foundation

/// O corpo de `GET /v1/mural` (item 11), como o Android o guarda (`MuralLocal.kt`).
///
/// A equipe lê os avisos sem sinal, pela cópia guardada no aparelho; confirmar
/// a leitura ("Li e entendi") precisa de rede, porque o servidor grava a hora e
/// confere a versão do aviso. A gestão não confirma: vê quem já leu.
public struct MuralRemoto: Codable, Hashable, Sendable {
    public var gestao: Bool
    public var avisos: [AvisoDoMural]

    public init(gestao: Bool = false, avisos: [AvisoDoMural] = []) {
        self.gestao = gestao; self.avisos = avisos
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        gestao = try c.valor(.gestao, false)
        avisos = try c.valor(.avisos, [])
    }

    /// Avisos em vigor, na ordem da tela: a ler primeiro, importantes antes, mais novos antes.
    public var ordenados: [AvisoDoMural] {
        avisos.filter(\.emVigor).enumerated().sorted { a, b in
            let lidoA = a.element.lidoEm != nil && !gestao, lidoB = b.element.lidoEm != nil && !gestao
            if lidoA != lidoB { return !lidoA }
            if a.element.importante != b.element.importante { return a.element.importante }
            if a.element.publicadoEm != b.element.publicadoEm { return a.element.publicadoEm > b.element.publicadoEm }
            return a.offset < b.offset
        }.map(\.element)
    }

    /// Quantos avisos em vigor a pessoa ainda não confirmou (a gestão não confirma).
    public var naoLidos: Int { gestao ? 0 : avisos.filter { $0.emVigor && $0.lidoEm == nil }.count }

    /// Depois do "Li e entendi" aceito: a cópia guardada já mostra a confirmação.
    public func marcandoLido(_ leitura: LeituraDoMural) -> MuralRemoto {
        var copia = self
        copia.avisos = avisos.map { aviso in
            guard aviso.id == leitura.id else { return aviso }
            var lido = aviso
            lido.lidoEm = leitura.lidoEm
            return lido
        }
        return copia
    }
}

public struct AvisoDoMural: Codable, Hashable, Sendable, Identifiable {
    public struct PessoaDaLeitura: Codable, Hashable, Sendable {
        public var pessoaId: String
        public var nome: String
        public var perfil: String
        public var lidoEm: String?

        public init(pessoaId: String, nome: String, perfil: String = "", lidoEm: String? = nil) {
            self.pessoaId = pessoaId; self.nome = nome; self.perfil = perfil; self.lidoEm = lidoEm
        }

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            pessoaId = try c.valor(.pessoaId, ""); nome = try c.valor(.nome, ""); perfil = try c.valor(.perfil, "")
            lidoEm = try c.decodeIfPresent(String.self, forKey: .lidoEm)
        }
    }

    public var id: String
    public var unidadeId: String?
    public var unidadeNome: String?
    public var titulo: String
    public var texto: String
    public var importante: Bool
    public var validoAte: String?
    public var autorNome: String
    public var publicadoEm: String
    public var alteradoEm: String
    public var encerradoEm: String?
    public var expirado: Bool
    public var versao: Int64
    public var lidoEm: String?
    /// Só para a gestão: quem recebe e quem já confirmou.
    public var leitura: [PessoaDaLeitura]?

    public init(id: String, titulo: String, texto: String, importante: Bool = false, unidadeId: String? = nil,
                unidadeNome: String? = nil, validoAte: String? = nil, autorNome: String = "", publicadoEm: String = "",
                alteradoEm: String = "", encerradoEm: String? = nil, expirado: Bool = false, versao: Int64 = 1,
                lidoEm: String? = nil, leitura: [PessoaDaLeitura]? = nil) {
        self.id = id; self.unidadeId = unidadeId; self.unidadeNome = unidadeNome; self.titulo = titulo; self.texto = texto
        self.importante = importante; self.validoAte = validoAte; self.autorNome = autorNome; self.publicadoEm = publicadoEm
        self.alteradoEm = alteradoEm; self.encerradoEm = encerradoEm; self.expirado = expirado; self.versao = versao
        self.lidoEm = lidoEm; self.leitura = leitura
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        unidadeId = try c.decodeIfPresent(String.self, forKey: .unidadeId)
        unidadeNome = try c.decodeIfPresent(String.self, forKey: .unidadeNome)
        titulo = try c.valor(.titulo, ""); texto = try c.valor(.texto, ""); importante = try c.valor(.importante, false)
        validoAte = try c.decodeIfPresent(String.self, forKey: .validoAte)
        autorNome = try c.valor(.autorNome, ""); publicadoEm = try c.valor(.publicadoEm, ""); alteradoEm = try c.valor(.alteradoEm, "")
        encerradoEm = try c.decodeIfPresent(String.self, forKey: .encerradoEm)
        expirado = try c.valor(.expirado, false); versao = try c.valor(.versao, 1)
        lidoEm = try c.decodeIfPresent(String.self, forKey: .lidoEm)
        leitura = try c.decodeIfPresent([PessoaDaLeitura].self, forKey: .leitura)
    }

    public var emVigor: Bool { encerradoEm == nil && !expirado }
}

/// A resposta de `POST /v1/mural/lido`.
public struct LeituraDoMural: Codable, Hashable, Sendable {
    public var id: String
    public var lidoEm: String
    public init(id: String, lidoEm: String) { self.id = id; self.lidoEm = lidoEm }
}
