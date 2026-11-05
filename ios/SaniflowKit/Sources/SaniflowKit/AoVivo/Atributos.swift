#if canImport(ActivityKit)
import ActivityKit
#endif
import Foundation

/// Atributos das Live Activities.
///
/// Ficam no pacote de domínio, e não no alvo do aplicativo, porque o aplicativo e
/// a extensão de widget precisam do mesmo tipo: o aplicativo publica o estado, a
/// extensão desenha. Duplicar a estrutura nos dois lados é o caminho mais rápido
/// para uma atualização que o sistema descarta em silêncio por incompatibilidade.
///
/// `ActivityKit` não é interface: é apenas o contrato de dado. O pacote continua
/// sem depender de SwiftUI.

#if canImport(ActivityKit)

/// Resfriamento acompanhado na tela de bloqueio e na Dynamic Island.
///
/// O conteúdo é deliberadamente pequeno. A Live Activity é atualizada por push e
/// por processo em segundo plano, e estado grande é rejeitado pelo sistema — o
/// limite prático é de poucos kilobytes.
public struct AtributosDeResfriamento: ActivityAttributes {

    public struct ContentState: Codable, Hashable, Sendable {
        public var temperaturaAtual: Double
        public var progresso: Double
        /// Quando o limite estoura. O sistema conta o tempo sozinho a partir daqui,
        /// sem o aplicativo precisar publicar uma atualização por minuto.
        public var limite: Date
        public var estourado: Bool
        public var concluido: Bool
        /// Quando a curva, no ritmo das medições, chega ao alvo. Opcional para
        /// uma atividade aberta por uma versão anterior continuar decodificando.
        public var previsaoDeChegada: Date?
        /// Hora da conclusão, para o conteúdo final dizer quando terminou.
        public var concluidoEm: Date?

        public init(
            temperaturaAtual: Double, progresso: Double, limite: Date,
            estourado: Bool = false, concluido: Bool = false,
            previsaoDeChegada: Date? = nil, concluidoEm: Date? = nil
        ) {
            self.temperaturaAtual = temperaturaAtual
            self.progresso = progresso
            self.limite = limite
            self.estourado = estourado
            self.concluido = concluido
            self.previsaoDeChegada = previsaoDeChegada
            self.concluidoEm = concluidoEm
        }

        public var temperaturaFormatada: String { FormatoBr.temperatura(temperaturaAtual) }

        /// O texto da atividade para o instante em que o sistema a desenha.
        public func painel(alvo: Double, agora: Date, calendario: Calendar = .current) -> PainelDeResfriamento {
            PainelDeResfriamento(
                temperaturaAtual: temperaturaAtual,
                temperaturaAlvo: alvo,
                progresso: progresso,
                limite: limite,
                estourado: estourado,
                concluido: concluido,
                concluidoEm: concluidoEm,
                previsaoDeChegada: previsaoDeChegada,
                agora: agora,
                calendario: calendario
            )
        }
    }

    public let resfriamentoId: String
    public let nomeDoProduto: String
    public let codigoDoLote: String?
    public let temperaturaAlvo: Double
    public let nomeDaUnidade: String

    public init(
        resfriamentoId: String, nomeDoProduto: String, codigoDoLote: String?,
        temperaturaAlvo: Double, nomeDaUnidade: String
    ) {
        self.resfriamentoId = resfriamentoId
        self.nomeDoProduto = nomeDoProduto
        self.codigoDoLote = codigoDoLote
        self.temperaturaAlvo = temperaturaAlvo
        self.nomeDaUnidade = nomeDaUnidade
    }

    public var alvoFormatado: String { FormatoBr.temperatura(temperaturaAlvo) }
}

/// Impressão em lote acompanhada ao vivo.
public struct AtributosDeImpressao: ActivityAttributes {

    public struct ContentState: Codable, Hashable, Sendable {
        public var emitidas: Int
        public var total: Int
        public var pausado: Bool
        public var erro: String?

        public init(emitidas: Int, total: Int, pausado: Bool = false, erro: String? = nil) {
            self.emitidas = emitidas
            self.total = total
            self.pausado = pausado
            self.erro = erro
        }

        public var progresso: Double { total == 0 ? 0 : Double(emitidas) / Double(total) }
        public var percentual: Int { Int((progresso * 100).rounded()) }
        public var concluido: Bool { emitidas >= total && total > 0 }
    }

    public let trabalhoId: String
    public let nome: String
    public let impressora: String

    public init(trabalhoId: String, nome: String, impressora: String) {
        self.trabalhoId = trabalhoId
        self.nome = nome
        self.impressora = impressora
    }
}

/// Sincronização de visita ao fim da vistoria.
///
/// Dura pouco, mas é o momento em que a profissional está saindo do
/// estabelecimento e precisa saber se o relatório já subiu antes de perder o
/// sinal do lugar.
public struct AtributosDeVisita: ActivityAttributes {

    public struct ContentState: Codable, Hashable, Sendable {
        public var itensRespondidos: Int
        public var totalDeItens: Int
        public var score: Int?
        public var relatorioEnviado: Bool

        public init(
            itensRespondidos: Int, totalDeItens: Int,
            score: Int? = nil, relatorioEnviado: Bool = false
        ) {
            self.itensRespondidos = itensRespondidos
            self.totalDeItens = totalDeItens
            self.score = score
            self.relatorioEnviado = relatorioEnviado
        }

        public var progresso: Double {
            totalDeItens == 0 ? 0 : Double(itensRespondidos) / Double(totalDeItens)
        }
    }

    public let visitaId: String
    public let nomeDaUnidade: String
    public let nomeDoRoteiro: String

    public init(visitaId: String, nomeDaUnidade: String, nomeDoRoteiro: String) {
        self.visitaId = visitaId
        self.nomeDaUnidade = nomeDaUnidade
        self.nomeDoRoteiro = nomeDoRoteiro
    }
}

#endif

/// Resumo que o widget mostra na tela de início.
///
/// Gravado no grupo compartilhado a cada abertura do aplicativo. O widget não
/// abre o banco: ler um `SwiftData` de dentro de uma extensão custa tempo de
/// inicialização que o sistema não concede, e um widget que demora é um widget
/// que o iOS para de atualizar.
public struct ResumoParaWidget: Codable, Hashable, Sendable {
    public let nomeDaUnidade: String
    public let vencemHoje: Int
    public let criticas: Int
    public let proximaVisitaEm: Date?
    public let proximaVisitaUnidade: String?
    public let atualizadoEm: Date

    public init(
        nomeDaUnidade: String, vencemHoje: Int, criticas: Int,
        proximaVisitaEm: Date? = nil, proximaVisitaUnidade: String? = nil, atualizadoEm: Date
    ) {
        self.nomeDaUnidade = nomeDaUnidade
        self.vencemHoje = vencemHoje
        self.criticas = criticas
        self.proximaVisitaEm = proximaVisitaEm
        self.proximaVisitaUnidade = proximaVisitaUnidade
        self.atualizadoEm = atualizadoEm
    }

    public static let chave = "resumo_para_widget"
    public static let grupo = "group.br.com.bopra"

    /// Publica o resumo para a extensão.
    public static func publicar(_ resumo: ResumoParaWidget) {
        guard let armazenamento = UserDefaults(suiteName: grupo),
              let dados = try? JSONEncoder().encode(resumo)
        else { return }
        armazenamento.set(dados, forKey: chave)
    }

    public static func carregar() -> ResumoParaWidget? {
        guard let armazenamento = UserDefaults(suiteName: grupo),
              let dados = armazenamento.data(forKey: chave)
        else { return nil }
        return try? JSONDecoder().decode(ResumoParaWidget.self, from: dados)
    }
}
