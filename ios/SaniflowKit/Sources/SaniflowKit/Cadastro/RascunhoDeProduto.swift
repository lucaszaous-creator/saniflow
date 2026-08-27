import Foundation

/*
 Produto sendo criado ou editado na tela de cadastro.

 Espelho de `core/cadastro/RascunhoDeProduto.kt`.

 Rascunho e produto são tipos diferentes de propósito. `Produto` é o que já está
 no banco e tem regra válida; o rascunho é o que está na tela, meio preenchido,
 com campo em branco e prazo digitado errado. Misturar os dois obrigaria
 `Produto` a aceitar estado impossível — um produto sem nenhuma conservação, por
 exemplo — e esse estado acabaria vazando para a etiqueta.
 */

/// Prazo digitado, ainda como texto.
///
/// A quantidade fica `String` porque é isso que o campo devolve, e porque
/// "quantos dias" vazio precisa ser distinguível de zero dias. Converter cedo
/// demais transformaria campo em branco em `0`, e `0` em uma validade que vence
/// no instante da impressão.
public struct RascunhoDeRegra: Hashable, Sendable {
    public var quantidade: String
    public var unidade: UnidadeDePrazo
    public var observacao: String

    public init(quantidade: String = "", unidade: UnidadeDePrazo = .dias, observacao: String = "") {
        self.quantidade = quantidade
        self.unidade = unidade
        self.observacao = observacao
    }

    public var quantidadeNumerica: Int? {
        Int(quantidade.trimmingCharacters(in: .whitespaces))
    }

    /// Sugestão de prazo por conservação.
    ///
    /// **Não é opinião técnica.** São os valores de partida do documento de
    /// regras, para a tela não abrir vazia. Quem responde tecnicamente pela
    /// unidade altera antes de salvar, e a alteração é o que vale. A lista de
    /// pontos que dependem de validação profissional está em
    /// `docs/regras-de-dominio.md`.
    public static func sugerida(para conservacao: Conservacao) -> RascunhoDeRegra {
        switch conservacao {
        case .congelado: RascunhoDeRegra(quantidade: "90", unidade: .dias)
        case .resfriado: RascunhoDeRegra(quantidade: "5", unidade: .dias)
        case .ambiente: RascunhoDeRegra(quantidade: "24", unidade: .horas)
        case .descongelamento: RascunhoDeRegra(quantidade: "72", unidade: .horas)
        }
    }
}

public struct RascunhoDeProduto: Hashable, Sendable {
    public var id: Id?
    public var unidadeId: Id
    public var nome: String
    public var categoria: String
    public var regras: [Conservacao: RascunhoDeRegra]
    public var ativo: Bool

    public init(
        id: Id? = nil,
        unidadeId: Id,
        nome: String = "",
        categoria: String = "",
        regras: [Conservacao: RascunhoDeRegra] = [:],
        ativo: Bool = true
    ) {
        self.id = id
        self.unidadeId = unidadeId
        self.nome = nome
        self.categoria = categoria
        self.regras = regras
        self.ativo = ativo
    }

    public var edicao: Bool { id != nil }

    public func com(_ conservacao: Conservacao, ligada: Bool) -> RascunhoDeProduto {
        var copia = self
        if ligada {
            copia.regras[conservacao] = regras[conservacao] ?? .sugerida(para: conservacao)
        } else {
            copia.regras[conservacao] = nil
        }
        return copia
    }

    public func com(_ conservacao: Conservacao, regra: RascunhoDeRegra) -> RascunhoDeProduto {
        var copia = self
        copia.regras[conservacao] = regra
        return copia
    }

    /// Abre a tela já com a conservação mais comum ligada, para o caso de uso
    /// frequente custar menos toque.
    public static func novo(unidadeId: Id) -> RascunhoDeProduto {
        RascunhoDeProduto(
            unidadeId: unidadeId,
            regras: [.resfriado: .sugerida(para: .resfriado)]
        )
    }

    public static func de(_ produto: Produto) -> RascunhoDeProduto {
        RascunhoDeProduto(
            id: produto.id,
            unidadeId: produto.unidadeId,
            nome: produto.nome,
            categoria: produto.categoria ?? "",
            regras: produto.regras.mapValues { regra in
                RascunhoDeRegra(
                    quantidade: String(regra.quantidade),
                    unidade: regra.unidade,
                    observacao: regra.observacao ?? ""
                )
            },
            ativo: produto.ativo
        )
    }
}

/// O que impede o produto de ser salvo. `conservacao` é nula quando o erro é do
/// produto inteiro.
public struct ErroDeProduto: Hashable, Sendable {
    public let mensagem: String
    public let conservacao: Conservacao?

    public init(mensagem: String, conservacao: Conservacao? = nil) {
        self.mensagem = mensagem
        self.conservacao = conservacao
    }
}

/// Validação do rascunho.
///
/// Os limites máximos não são burocracia: um prazo de 400 dias para um
/// resfriado é erro de digitação em toda cozinha que existe, e uma etiqueta
/// impressa com ele é uma etiqueta que a fiscalização lê.
public enum ValidacaoDeProduto {

    public static let tamanhoMinimoDoNome = 3
    public static let tamanhoMaximoDoNome = 80

    /// Teto por unidade de prazo. Acima disso é digitação, não decisão.
    public static let tetoEmDias = 365
    public static let tetoEmHoras = 720

    public static func validar(_ rascunho: RascunhoDeProduto) -> [ErroDeProduto] {
        var erros: [ErroDeProduto] = []
        let nome = rascunho.nome.trimmingCharacters(in: .whitespacesAndNewlines)

        if nome.isEmpty {
            erros.append(ErroDeProduto(mensagem: "Informe o nome do produto como ele aparece na etiqueta."))
        } else if nome.count < tamanhoMinimoDoNome {
            erros.append(ErroDeProduto(mensagem: "O nome precisa de pelo menos \(tamanhoMinimoDoNome) caracteres."))
        } else if nome.count > tamanhoMaximoDoNome {
            erros.append(ErroDeProduto(mensagem: "O nome passa de \(tamanhoMaximoDoNome) caracteres e não cabe na etiqueta."))
        }

        if rascunho.regras.isEmpty {
            erros.append(ErroDeProduto(mensagem: "Escolha pelo menos uma forma de conservação. É ela que define o prazo da etiqueta."))
        }

        // A ordem de `Conservacao.allCases` mantém a lista de erros estável: um
        // dicionário não tem ordem, e erro que troca de lugar a cada validação
        // faz a tela piscar.
        for conservacao in Conservacao.allCases {
            guard let regra = rascunho.regras[conservacao] else { continue }
            let rotulo = conservacao.rotulo.lowercased()
            let teto = regra.unidade == .dias ? tetoEmDias : tetoEmHoras

            if regra.quantidade.trimmingCharacters(in: .whitespaces).isEmpty {
                erros.append(ErroDeProduto(mensagem: "Informe o prazo para \(rotulo).", conservacao: conservacao))
            } else if let quantidade = regra.quantidadeNumerica {
                if quantidade <= 0 {
                    erros.append(ErroDeProduto(mensagem: "O prazo de \(rotulo) precisa ser maior que zero.", conservacao: conservacao))
                } else if quantidade > teto {
                    erros.append(ErroDeProduto(
                        mensagem: "Prazo de \(rotulo) acima de \(teto) \(regra.unidade.rotulo). Confira se não faltou trocar a unidade.",
                        conservacao: conservacao
                    ))
                }
            } else {
                erros.append(ErroDeProduto(mensagem: "O prazo de \(rotulo) precisa ser um número inteiro.", conservacao: conservacao))
            }
        }

        return erros
    }

    /// Converte o rascunho no produto. Devolve nulo quando há erro.
    ///
    /// Devolver nulo em vez de lançar é deliberado: a tela já tem a lista de
    /// erros de `validar` e precisa exibi-la campo a campo. Erro lançado aqui
    /// obrigaria a chamar a validação duas vezes ou a capturar para reconstruir
    /// a mesma lista.
    public static func converter(_ rascunho: RascunhoDeProduto) -> Produto? {
        guard validar(rascunho).isEmpty else { return nil }

        var regras: [Conservacao: RegraDeValidade] = [:]
        for (conservacao, rascunhoDaRegra) in rascunho.regras {
            guard
                let quantidade = rascunhoDaRegra.quantidadeNumerica,
                let regra = RegraDeValidade(
                    quantidade: quantidade,
                    unidade: rascunhoDaRegra.unidade,
                    observacao: rascunhoDaRegra.observacao
                        .trimmingCharacters(in: .whitespacesAndNewlines)
                        .isEmpty ? nil : rascunhoDaRegra.observacao.trimmingCharacters(in: .whitespacesAndNewlines)
                )
            else { return nil }
            regras[conservacao] = regra
        }

        let categoria = rascunho.categoria.trimmingCharacters(in: .whitespacesAndNewlines)
        return Produto(
            id: rascunho.id ?? .novo(),
            unidadeId: rascunho.unidadeId,
            nome: rascunho.nome.trimmingCharacters(in: .whitespacesAndNewlines),
            categoria: categoria.isEmpty ? nil : categoria,
            regras: regras,
            ativo: rascunho.ativo
        )
    }
}
