import Foundation

/*
 Permissões que o aplicativo pede ao sistema.

 Espelho de `core/acesso/Permissao.kt`. O catálogo está no núcleo por causa do
 texto, não do código. A frase que explica *por que* uma permissão é pedida
 aparece em três lugares — na tela de preparo, no `Info.plist` (iOS) e na caixa
 do sistema (Android) — e é a diferença entre a pessoa conceder ou recusar.
 Escrita uma vez, ela não diverge; escrita em cada lugar, diverge na primeira
 revisão.
 */

/// Quando a permissão é pedida.
///
/// Pedir tudo na abertura é a forma mais rápida de perder o acesso à câmera: a
/// pessoa nega em bloco o que não entendeu, e recuperar exige que ela vá aos
/// ajustes do sistema por conta própria.
public enum MomentoDoPedido: String, Sendable {
    case preparo, primeiraImpressao, primeiraFoto
}

/// A ordem do `allCases` é a ordem em que as permissões são pedidas, e ela não é
/// arbitrária: notificação primeiro porque é a única sem a qual o produto perde
/// a função central, e câmera e localização por último porque são as que mais
/// assustam quando aparecem antes de a pessoa entender para que servem.
public enum PermissaoDoAparelho: String, CaseIterable, Identifiable, Sendable {
    case notificacao, bluetooth, camera, localizacao

    public var id: String { rawValue }

    public var titulo: String {
        switch self {
        case .notificacao: "Avisos de vencimento"
        case .bluetooth: "Impressora térmica"
        case .camera: "Foto da não conformidade"
        case .localizacao: "Local da vistoria"
        }
    }

    public var porque: String {
        switch self {
        case .notificacao:
            "É como o aplicativo avisa que um lote vence hoje ou que falta medir uma câmara, com o aplicativo fechado."
        case .bluetooth:
            "Envia a etiqueta direto para a impressora da bancada, sem depender de internet."
        case .camera:
            "Fotografa o que foi encontrado na visita. A foto recebe data, hora e local gravados na imagem."
        case .localizacao:
            "Grava onde a foto foi tirada, junto com a data e a hora, para comprovar onde a vistoria aconteceu."
        }
    }

    public var consequenciaSeRecusada: String {
        switch self {
        case .notificacao:
            "Sem os avisos, o vencimento só aparece quando alguém abre o aplicativo."
        case .bluetooth:
            "A etiqueta continua sendo gerada, mas precisa ser impressa de outro jeito."
        case .camera:
            "O item pode ser respondido, mas fica sem evidência anexada ao laudo."
        case .localizacao:
            "A foto continua valendo como evidência, com data e hora, e a trilha registra que o local não estava disponível."
        }
    }

    public var momento: MomentoDoPedido {
        switch self {
        case .notificacao: .preparo
        case .bluetooth: .primeiraImpressao
        case .camera, .localizacao: .primeiraFoto
        }
    }

    public var essencial: Bool { self == .notificacao }

    /// As pedidas na tela de preparo, logo depois da entrada.
    public static var doPreparo: [PermissaoDoAparelho] {
        allCases.filter { $0.momento == .preparo }
    }

    /// As adiadas até a função ser usada pela primeira vez.
    public static var sobDemanda: [PermissaoDoAparelho] {
        allCases.filter { $0.momento != .preparo }
    }
}

/// Situação de uma permissão, como o aplicativo a enxerga.
public enum SituacaoDaPermissao: String, Sendable {
    case concedida, naoPedida, recusada, bloqueada

    public var rotulo: String {
        switch self {
        case .concedida: "Concedida"
        case .naoPedida: "Ainda não pedida"
        case .recusada: "Recusada"
        case .bloqueada: "Bloqueada nos ajustes"
        }
    }

    public var podePedirDeNovo: Bool { self == .naoPedida || self == .recusada }
}

/// Resumo do preparo, exibido na tela.
///
/// `podeSeguir` é verdadeiro mesmo com permissão essencial recusada: travar a
/// entrada de quem negou a notificação transformaria uma escolha em um bloqueio,
/// e a pessoa ainda tem uma cozinha para tocar. O aplicativo insiste com um
/// aviso na tela inicial, não com uma porta fechada.
public struct ResumoDoPreparo: Sendable {
    public let situacoes: [PermissaoDoAparelho: SituacaoDaPermissao]

    public init(situacoes: [PermissaoDoAparelho: SituacaoDaPermissao]) {
        self.situacoes = situacoes
    }

    public var pendentes: [PermissaoDoAparelho] {
        PermissaoDoAparelho.doPreparo.filter { situacoes[$0] != .concedida }
    }

    public var essenciaisRecusadas: [PermissaoDoAparelho] {
        pendentes.filter { $0.essencial && situacoes[$0] != .naoPedida }
    }

    public var concluido: Bool { pendentes.isEmpty }

    public var podeSeguir: Bool { true }
}
