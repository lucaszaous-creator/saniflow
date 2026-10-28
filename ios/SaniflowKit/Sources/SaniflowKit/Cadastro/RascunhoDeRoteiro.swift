import Foundation

/// Modelo de visita em edição. Espelho de `RascunhoDeRoteiro.kt`: os campos
/// numéricos ficam como texto até a validação.
public struct RascunhoDeRoteiro: Hashable, Sendable {
    public var id: Id
    public var nome: String
    public var segmento: Segmento?
    public var versao: Int
    public var substituiVersao: Id?
    public var origemId: Id?
    public var itens: [RascunhoDeItem]

    public init(
        id: Id = .novo(), nome: String = "", segmento: Segmento? = nil, versao: Int = 1,
        substituiVersao: Id? = nil, origemId: Id? = nil, itens: [RascunhoDeItem] = [RascunhoDeItem()]
    ) {
        self.id = id; self.nome = nome; self.segmento = segmento; self.versao = versao
        self.substituiVersao = substituiVersao; self.origemId = origemId; self.itens = itens
    }

    public static func novo() -> RascunhoDeRoteiro { RascunhoDeRoteiro() }

    /// Continua editando um rascunho já salvo: mesmo id, mesma versão.
    public static func editar(_ r: Roteiro) -> RascunhoDeRoteiro {
        de(r, id: r.id, versao: r.versao, substitui: r.substituiVersao, origem: r.origemId, manterIds: true)
    }

    /// Próxima versão de um modelo publicado. Itens mantêm o id para o comparativo.
    public static func novaVersao(_ r: Roteiro) -> RascunhoDeRoteiro {
        de(r, id: .novo(), versao: r.versao + 1, substitui: r.id, origem: r.origemId, manterIds: true)
    }

    /// Cópia que começa linhagem nova, com ids novos. Serve para partir da RDC 216.
    public static func duplicar(_ r: Roteiro) -> RascunhoDeRoteiro {
        var copia = de(r, id: .novo(), versao: 1, substitui: nil, origem: r.id, manterIds: false)
        copia.nome = String("Cópia de \(r.nome)".prefix(ValidacaoDeRoteiro.nomeMaximo))
        return copia
    }

    private static func de(
        _ r: Roteiro, id: Id, versao: Int, substitui: Id?, origem: Id?, manterIds: Bool
    ) -> RascunhoDeRoteiro {
        RascunhoDeRoteiro(
            id: id, nome: r.nome, segmento: r.segmento, versao: versao,
            substituiVersao: substitui, origemId: origem,
            itens: r.itens.sorted { $0.ordem < $1.ordem }.map { RascunhoDeItem.de($0, manterId: manterIds) }
        )
    }
}

public struct RascunhoDeItem: Hashable, Sendable, Identifiable {
    public var id: Id
    public var bloco: String
    public var titulo: String
    public var texto: String
    public var tipo: TipoDeItem
    public var exigeFotoQuandoNaoConforme: Bool
    public var gravidadePadrao: Gravidade
    public var normaReferencia: String
    public var permiteNaoSeAplica: Bool
    public var naoConformeQuandoSim: Bool
    public var minimo: String
    public var maximo: String
    public var unidade: String
    /// Uma opção por linha; `*` no fim marca a opção não conforme: `Desligado *`.
    public var opcoes: String

    public init(
        id: Id = .novo(), bloco: String = "", titulo: String = "", texto: String = "",
        tipo: TipoDeItem = .conformidade, exigeFotoQuandoNaoConforme: Bool = true,
        gravidadePadrao: Gravidade = .media, normaReferencia: String = "",
        permiteNaoSeAplica: Bool = true, naoConformeQuandoSim: Bool = false,
        minimo: String = "", maximo: String = "", unidade: String = "", opcoes: String = ""
    ) {
        self.id = id; self.bloco = bloco; self.titulo = titulo; self.texto = texto; self.tipo = tipo
        self.exigeFotoQuandoNaoConforme = exigeFotoQuandoNaoConforme; self.gravidadePadrao = gravidadePadrao
        self.normaReferencia = normaReferencia; self.permiteNaoSeAplica = permiteNaoSeAplica
        self.naoConformeQuandoSim = naoConformeQuandoSim; self.minimo = minimo; self.maximo = maximo
        self.unidade = unidade; self.opcoes = opcoes
    }

    public static func de(_ item: ItemDeRoteiro, manterId: Bool) -> RascunhoDeItem {
        func decimal(_ v: Double) -> String {
            v.truncatingRemainder(dividingBy: 1) == 0
                ? String(Int64(v)) : String(v).replacingOccurrences(of: ".", with: ",")
        }
        return RascunhoDeItem(
            id: manterId ? item.id : .novo(),
            bloco: item.bloco, titulo: item.titulo, texto: item.texto, tipo: item.tipo,
            exigeFotoQuandoNaoConforme: item.exigeFotoQuandoNaoConforme,
            gravidadePadrao: item.gravidadePadrao, normaReferencia: item.normaReferencia ?? "",
            permiteNaoSeAplica: item.permiteNaoSeAplica, naoConformeQuandoSim: item.naoConformeQuandoSim,
            minimo: item.faixa?.minimo.map(decimal) ?? "",
            maximo: item.faixa?.maximo.map(decimal) ?? "",
            unidade: item.faixa?.unidade ?? "",
            opcoes: item.opcoes.map { $0.conforme ? $0.rotulo : "\($0.rotulo) *" }.joined(separator: "\n")
        )
    }
}

public struct ErroDeRoteiro: Hashable, Sendable {
    public let campo: String
    public let mensagem: String
}

public enum ValidacaoDeRoteiro {
    public static let nomeMaximo = 160
    public static let itensMaximo = 300
    public static let opcoesMaximo = 20

    public static func validar(_ r: RascunhoDeRoteiro) -> [ErroDeRoteiro] {
        var erros: [ErroDeRoteiro] = []
        func erro(_ campo: String, _ mensagem: String) { erros.append(ErroDeRoteiro(campo: campo, mensagem: mensagem)) }

        if !(3...nomeMaximo).contains(aparado(r.nome).count) {
            erro("nome", "O nome do modelo precisa ter de 3 a \(nomeMaximo) caracteres.")
        }
        if r.versao < 1 || (r.versao > 1) != (r.substituiVersao != nil) {
            erro("versao", "Uma nova versão precisa apontar para o modelo que está substituindo.")
        }
        if !(1...itensMaximo).contains(r.itens.count) {
            erro("itens", "Adicione de 1 a \(itensMaximo) itens ao modelo.")
        }
        if Set(r.itens.map(\.id)).count != r.itens.count {
            erro("itens", "Há itens repetidos no modelo.")
        }
        var titulosPorBloco = Set<String>()
        for (indice, item) in r.itens.enumerated() {
            let n = indice + 1
            let campo = "item:\(indice)"
            if !(1...120).contains(aparado(item.bloco).count) {
                erro("\(campo):bloco", "Informe o bloco do item \(n) (até 120 caracteres).")
            }
            if !(1...160).contains(aparado(item.titulo).count) {
                erro("\(campo):titulo", "Informe o título do item \(n) (até 160 caracteres).")
            } else if !titulosPorBloco.insert(aparado(item.bloco).lowercased() + "\u{1F}" + aparado(item.titulo).lowercased()).inserted {
                erro("\(campo):titulo", "O item \(n) repete um título do mesmo bloco.")
            }
            if aparado(item.texto).count > 2_000 {
                erro("\(campo):texto", "O texto do item \(n) pode ter até 2.000 caracteres.")
            }
            if aparado(item.normaReferencia).count > 200 {
                erro("\(campo):norma", "A norma do item \(n) pode ter até 200 caracteres.")
            }
            switch item.tipo {
            case .numero:
                let min = numero(item.minimo), max = numero(item.maximo)
                let minInvalido = !aparado(item.minimo).isEmpty && min == nil
                let maxInvalido = !aparado(item.maximo).isEmpty && max == nil
                if minInvalido || maxInvalido {
                    erro("\(campo):faixa", "Os limites do item \(n) precisam ser números.")
                } else if min == nil && max == nil {
                    erro("\(campo):faixa", "No item \(n), informe o mínimo, o máximo ou os dois.")
                } else if let min, let max, min > max {
                    erro("\(campo):faixa", "No item \(n), o mínimo não pode passar do máximo.")
                }
                if aparado(item.unidade).count > 20 {
                    erro("\(campo):unidade", "A unidade do item \(n) pode ter até 20 caracteres.")
                }
            case .multiplaEscolha:
                let lista = opcoes(item.opcoes)
                if !(2...opcoesMaximo).contains(lista.count) {
                    erro("\(campo):opcoes", "O item \(n) precisa de 2 a \(opcoesMaximo) opções.")
                } else if Set(lista.map { $0.rotulo.lowercased() }).count != lista.count {
                    erro("\(campo):opcoes", "As opções do item \(n) precisam ser diferentes entre si.")
                } else if lista.contains(where: { $0.rotulo.count > 80 }) {
                    erro("\(campo):opcoes", "Cada opção do item \(n) pode ter até 80 caracteres.")
                }
            default:
                break
            }
        }
        return erros
    }

    /// Converte um rascunho válido. Itens ganham `ordem` contínua na ordem da lista.
    public static func converter(_ r: RascunhoDeRoteiro, situacao: SituacaoDoRoteiro = .rascunho) -> Roteiro? {
        guard validar(r).isEmpty else { return nil }
        func vazioNil(_ s: String) -> String? { aparado(s).isEmpty ? nil : aparado(s) }
        return Roteiro(
            id: r.id, nome: aparado(r.nome), segmento: r.segmento, versao: r.versao,
            itens: r.itens.enumerated().map { indice, item in
                ItemDeRoteiro(
                    id: item.id, ordem: indice + 1, bloco: aparado(item.bloco), titulo: aparado(item.titulo),
                    texto: vazioNil(item.texto) ?? aparado(item.titulo),
                    exigeFotoQuandoNaoConforme: item.exigeFotoQuandoNaoConforme,
                    gravidadePadrao: item.gravidadePadrao, normaReferencia: vazioNil(item.normaReferencia),
                    permiteNaoSeAplica: item.permiteNaoSeAplica, tipo: item.tipo,
                    naoConformeQuandoSim: item.tipo == .simNao && item.naoConformeQuandoSim,
                    faixa: item.tipo == .numero
                        ? FaixaNumerica(minimo: numero(item.minimo), maximo: numero(item.maximo), unidade: vazioNil(item.unidade))
                        : nil,
                    opcoes: item.tipo == .multiplaEscolha ? opcoes(item.opcoes) : []
                )
            },
            substituiVersao: r.substituiVersao, origemId: r.origemId, situacao: situacao
        )
    }

    public static func opcoes(_ texto: String) -> [OpcaoDeEscolha] {
        texto.split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
            .map { linha in
                linha.hasSuffix("*")
                    ? OpcaoDeEscolha(rotulo: String(linha.dropLast()).trimmingCharacters(in: .whitespaces), conforme: false)
                    : OpcaoDeEscolha(rotulo: linha, conforme: true)
            }
    }

    private static func aparado(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

    private static func numero(_ texto: String) -> Double? {
        let limpo = texto.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")
        guard !limpo.isEmpty, let v = Double(limpo), v.isFinite else { return nil }
        return v
    }
}
