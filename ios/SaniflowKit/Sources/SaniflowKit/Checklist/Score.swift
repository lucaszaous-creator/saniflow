import Foundation

/// Score de conformidade da visita.
///
/// Itens marcados como N/A saem do denominador: uma cozinha sem forno não pode
/// ser penalizada por não ter registro de forno. O score é conformes sobre
/// conformes mais não conformes, arredondado ao inteiro mais próximo.
public struct ScoreDeConformidade: Hashable, Sendable {
    public let conformes: Int
    public let naoConformes: Int
    public let naoSeAplica: Int
    public let naoRespondidos: Int
    /// Itens informativos respondidos (texto, foto): feitos, mas fora da nota.
    public let registrados: Int

    public init(conformes: Int, naoConformes: Int, naoSeAplica: Int, naoRespondidos: Int, registrados: Int = 0) {
        self.conformes = conformes
        self.naoConformes = naoConformes
        self.naoSeAplica = naoSeAplica
        self.naoRespondidos = naoRespondidos
        self.registrados = registrados
    }

    /// Itens que entram na conta.
    public var avaliados: Int { conformes + naoConformes }

    public var total: Int { conformes + naoConformes + naoSeAplica + naoRespondidos + registrados }

    /// Itens já respondidos, de qualquer forma — o `34 de 48` da tela de checklist.
    public var respondidos: Int { conformes + naoConformes + naoSeAplica + registrados }

    public var completo: Bool { naoRespondidos == 0 }

    /// Percentual inteiro de 0 a 100. Roteiro sem item avaliável devolve 100.
    public var percentual: Int {
        avaliados == 0 ? 100 : Int((Double(conformes) * 100 / Double(avaliados)).rounded())
    }

    public var faixa: FaixaDeConformidade { FaixaDeConformidade.de(percentual: percentual) }

    /// Diferença em pontos contra a visita anterior: `+14 pontos`.
    public func variacao(contra scoreAnterior: Int?) -> Int? {
        scoreAnterior.map { percentual - $0 }
    }

    public static func de(respostas: [RespostaDeItem?]) -> ScoreDeConformidade {
        var conformes = 0, naoConformes = 0, naoSeAplica = 0, naoRespondidos = 0, registrados = 0
        for resposta in respostas {
            switch resposta {
            case .conforme: conformes += 1
            case .naoConforme: naoConformes += 1
            case .naoSeAplica: naoSeAplica += 1
            case .registrado: registrados += 1
            case nil: naoRespondidos += 1
            }
        }
        return ScoreDeConformidade(
            conformes: conformes, naoConformes: naoConformes,
            naoSeAplica: naoSeAplica, naoRespondidos: naoRespondidos, registrados: registrados
        )
    }

    public static func de(visita: Visita, roteiro: Roteiro) -> ScoreDeConformidade {
        de(respostas: roteiro.itens.map { visita.respostas[$0.id]?.resposta })
    }
}

/// Faixa de risco da unidade, usada para ordenar a lista de unidades que exigem atenção.
public enum FaixaDeConformidade: String, Sendable {
    case critica, atencao, adequada, excelente

    public var rotulo: String {
        switch self {
        case .critica: "Crítica"
        case .atencao: "Atenção"
        case .adequada: "Adequada"
        case .excelente: "Excelente"
        }
    }

    public static func de(percentual: Int) -> FaixaDeConformidade {
        switch percentual {
        case ..<70: .critica
        case ..<85: .atencao
        case ..<95: .adequada
        default: .excelente
        }
    }
}

/// Regra de bloqueio de encerramento.
///
/// Encerrar a visita gera o PDF que vai para o cliente. Deixar item sem resposta
/// ou não conformidade sem evidência transformaria o relatório em documento
/// frágil, então o encerramento é barrado até que o essencial esteja preenchido.
public enum EncerramentoDaVisita {

    public struct Pendencia: Hashable, Sendable, Identifiable {
        public let itemId: Id?
        public let descricao: String

        public var id: String { (itemId?.valor ?? "geral") + descricao }

        public init(itemId: Id?, descricao: String) {
            self.itemId = itemId
            self.descricao = descricao
        }
    }

    public static func pendencias(visita: Visita, roteiro: Roteiro) -> [Pendencia] {
        var pendencias: [Pendencia] = []
        let itens = roteiro.itens + visita.itensExtras

        for item in itens where visita.respostas[item.id] == nil {
            pendencias.append(
                Pendencia(itemId: item.id, descricao: "Item sem resposta: \(item.texto.prefix(60))")
            )
        }

        for item in itens {
            guard let resposta = visita.respostas[item.id] else { continue }
            if item.tipo == .foto, resposta.resposta == .registrado, resposta.anexos.isEmpty {
                pendencias.append(
                    Pendencia(itemId: item.id, descricao: "Item de foto sem foto: \(item.texto.prefix(60))")
                )
            }
            if resposta.resposta == .naoConforme,
               item.exigeFotoQuandoNaoConforme,
               resposta.anexos.isEmpty {
                pendencias.append(
                    Pendencia(
                        itemId: item.id,
                        descricao: "Não conformidade sem foto: \(item.texto.prefix(60))"
                    )
                )
            }
        }

        for apontamento in visita.naoConformidades where apontamento.responsavel.isEmpty {
            pendencias.append(
                Pendencia(
                    itemId: apontamento.itemId,
                    descricao: "Apontamento sem responsável: \(apontamento.descricao.prefix(60))"
                )
            )
        }

        if visita.assinatura == nil {
            pendencias.append(
                Pendencia(itemId: nil, descricao: "Assinatura do responsável do estabelecimento não coletada")
            )
        }

        return pendencias
    }

    public static func podeEncerrar(visita: Visita, roteiro: Roteiro) -> Bool {
        pendencias(visita: visita, roteiro: roteiro).isEmpty
    }

    /// Prazo sugerido para o apontamento, a partir da gravidade escolhida.
    public static func prazoSugerido(
        gravidade: Gravidade,
        hoje: Date,
        calendario: Calendar = .brasileiro
    ) -> Date {
        calendario.date(byAdding: .day, value: gravidade.prazoSugeridoEmDias, to: hoje) ?? hoje
    }
}
