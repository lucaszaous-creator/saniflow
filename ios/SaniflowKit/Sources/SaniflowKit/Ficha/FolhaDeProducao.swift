import Foundation

/*
 Folha de produção — a ficha técnica como a cozinha usa.

 Espelho de `core/ficha/FolhaDeProducao.kt`.

 O site promete "folha de produção para a cozinha", e ela é outra coisa que a
 ficha técnica: a ficha existe para custear e padronizar, com custo por
 ingrediente e fator de correção; a folha existe para ser seguida com as mãos
 ocupadas.

 Três diferenças que não são estéticas:

 1. **Sem custo.** Preço de insumo não é informação de quem cozinha, e uma
    folha impressa fica na bancada onde qualquer pessoa lê.
 2. **Quantidade bruta.** A ficha guarda o líquido; quem separa precisa do
    bruto, que é o que sai do estoque antes de descascar.
 3. **Ponto crítico em destaque.** Os passos que definem segurança do alimento
    são os únicos que não podem ser pulados quando a produção atrasa.
 */
public struct FolhaDeProducao: Hashable, Sendable {
    public let nomeDaPreparacao: String
    public let versao: Int
    public let porcoes: Int
    public let rendimento: Quantidade
    public let pesoPorPorcao: Quantidade
    public let tempoDePreparoEmMinutos: Int?
    public let itens: [ItemDaFolha]
    public let passos: [PassoDaFolha]
    public let alergenicos: [String]

    public init(
        nomeDaPreparacao: String,
        versao: Int,
        porcoes: Int,
        rendimento: Quantidade,
        pesoPorPorcao: Quantidade,
        tempoDePreparoEmMinutos: Int?,
        itens: [ItemDaFolha],
        passos: [PassoDaFolha],
        alergenicos: [String]
    ) {
        self.nomeDaPreparacao = nomeDaPreparacao
        self.versao = versao
        self.porcoes = porcoes
        self.rendimento = rendimento
        self.pesoPorPorcao = pesoPorPorcao
        self.tempoDePreparoEmMinutos = tempoDePreparoEmMinutos
        self.itens = itens
        self.passos = passos
        self.alergenicos = alergenicos
    }

    public var temPontoCritico: Bool { passos.contains(where: \.pontoCritico) }

    /// `Purê de batata rústico · v3 · 40 porções de 200 g`.
    public func cabecalho() -> String {
        "\(nomeDaPreparacao) · v\(versao) · \(porcoes) porções de \(pesoPorPorcao.rotulo())"
    }

    /// Deriva a folha da ficha já calculada.
    ///
    /// Recebe a `FichaCalculada` e não a `FichaTecnica` porque o peso bruto vem
    /// do fator de correção, que é justamente o que o cálculo resolve. A cozinha
    /// que separa 6 kg de batata quando precisava de 6 kg descascada produz
    /// menos do que a ficha promete.
    public static func de(_ calculada: FichaCalculada) -> FolhaDeProducao {
        FolhaDeProducao(
            nomeDaPreparacao: calculada.ficha.nome,
            versao: calculada.ficha.versao,
            porcoes: calculada.ficha.porcoes,
            rendimento: calculada.ficha.rendimento,
            pesoPorPorcao: calculada.ficha.pesoDaPorcao,
            tempoDePreparoEmMinutos: calculada.ficha.tempoDePreparoEmMinutos,
            itens: calculada.linhas.map { linha in
                ItemDaFolha(
                    nome: linha.ingrediente.nome,
                    quantidadeBruta: linha.ingrediente.quantidadeBruta,
                    quantidadeLiquida: linha.ingrediente.quantidadeLiquida,
                    observacao: linha.ingrediente.observacao
                )
            },
            passos: calculada.ficha.modoDePreparo
                .sorted { $0.ordem < $1.ordem }
                .map { PassoDaFolha(ordem: $0.ordem, descricao: $0.descricao, pontoCritico: $0.pontoCritico) },
            alergenicos: calculada.alergenicos.map(\.rotulo).sorted()
        )
    }
}

/// Uma linha da separação.
///
/// Os dois pesos aparecem juntos de propósito: o bruto é o que se pega no
/// estoque, o líquido é o que entra na panela, e a diferença entre eles é o que
/// a cozinha costuma descobrir tarde demais.
public struct ItemDaFolha: Hashable, Sendable, Identifiable {
    public let nome: String
    public let quantidadeBruta: Quantidade
    public let quantidadeLiquida: Quantidade
    public let observacao: String?

    public var id: String { nome }

    public init(
        nome: String,
        quantidadeBruta: Quantidade,
        quantidadeLiquida: Quantidade,
        observacao: String? = nil
    ) {
        self.nome = nome
        self.quantidadeBruta = quantidadeBruta
        self.quantidadeLiquida = quantidadeLiquida
        self.observacao = observacao
    }

    public var temPerdaNaLimpeza: Bool { quantidadeBruta.naBase > quantidadeLiquida.naBase }

    /// `6,3 kg (líquido 6 kg)` — o segundo peso só aparece quando difere.
    public func rotuloDeQuantidade() -> String {
        temPerdaNaLimpeza
            ? "\(quantidadeBruta.rotulo()) (líquido \(quantidadeLiquida.rotulo()))"
            : quantidadeBruta.rotulo()
    }
}

public struct PassoDaFolha: Hashable, Sendable, Identifiable {
    public let ordem: Int
    public let descricao: String
    public let pontoCritico: Bool

    public var id: Int { ordem }

    public init(ordem: Int, descricao: String, pontoCritico: Bool) {
        self.ordem = ordem
        self.descricao = descricao
        self.pontoCritico = pontoCritico
    }
}
