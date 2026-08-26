import ActivityKit
import Foundation
import SaniflowKit

/// Live Activities: resfriamento, impressão em lote e sincronização de visita.
///
/// São exatamente os três processos longos que o site promete manter visíveis
/// fora do aplicativo. O que a Dynamic Island mostra, a tela de bloqueio repete —
/// e as duas leem o mesmo `ContentState`, então não há como uma dizer 21°C e a
/// outra dizer 19°C.
@MainActor
final class GerenteDeAtividades {

    static let compartilhado = GerenteDeAtividades()

    private init() {}

    /// A pessoa pode ter desligado Live Activities nos Ajustes.
    ///
    /// Nesse caso o produto não insiste nem mostra alerta: o cronômetro continua
    /// dentro do aplicativo, e a notificação de desvio continua chegando. Live
    /// Activity é conveniência, não é o registro.
    var disponivel: Bool {
        ActivityAuthorizationInfo().areActivitiesEnabled
    }

    // MARK: - Resfriamento

    @discardableResult
    func iniciarResfriamento(
        _ resfriamento: Resfriamento,
        nomeDaUnidade: String,
        agora: Date = .now
    ) -> String? {
        guard disponivel else { return nil }

        let atributos = AtributosDeResfriamento(
            resfriamentoId: resfriamento.id.valor,
            nomeDoProduto: resfriamento.nomeDoProduto,
            codigoDoLote: resfriamento.codigoDoLote,
            temperaturaAlvo: resfriamento.temperaturaAlvo,
            nomeDaUnidade: nomeDaUnidade
        )
        let estado = estadoDe(resfriamento, agora: agora)

        do {
            let atividade = try Activity.request(
                attributes: atributos,
                content: .init(state: estado, staleDate: proximaRevisao(agora)),
                pushType: nil
            )
            return atividade.id
        } catch {
            // Falhar aqui não pode interromper o registro do resfriamento: o
            // processo já está gravado no banco e a curva continua sendo medida.
            return nil
        }
    }

    func atualizarResfriamento(_ resfriamento: Resfriamento, agora: Date = .now) async {
        let estado = estadoDe(resfriamento, agora: agora)

        for atividade in Activity<AtributosDeResfriamento>.activities
        where atividade.attributes.resfriamentoId == resfriamento.id.valor {
            /*
             Alerta só quando o limite estoura.

             Atualização silenciosa é o padrão: um alerta a cada medição faria a
             equipe silenciar a Live Activity inteira, e aí o aviso que importa
             também some.
             */
            let alerta: AlertConfiguration? = estado.estourado
                ? AlertConfiguration(
                    title: "Resfriamento fora do limite",
                    body: "\(resfriamento.nomeDoProduto) passou do tempo previsto",
                    sound: .default
                )
                : nil

            await atividade.update(
                ActivityContent(state: estado, staleDate: proximaRevisao(agora)),
                alertConfiguration: alerta
            )
        }
    }

    func encerrarResfriamento(_ resfriamento: Resfriamento, agora: Date = .now) async {
        var estado = estadoDe(resfriamento, agora: agora)
        estado.concluido = true

        for atividade in Activity<AtributosDeResfriamento>.activities
        where atividade.attributes.resfriamentoId == resfriamento.id.valor {
            // Fica alguns minutos na tela de bloqueio depois de concluído: quem
            // estava acompanhando precisa ver que terminou, e não só a ausência.
            await atividade.end(
                ActivityContent(state: estado, staleDate: nil),
                dismissalPolicy: .after(.now.addingTimeInterval(4 * 60))
            )
        }
    }

    private func estadoDe(
        _ resfriamento: Resfriamento,
        agora: Date
    ) -> AtributosDeResfriamento.ContentState {
        let analise = AnaliseDeResfriamento.estado(de: resfriamento, agora: agora)
        return AtributosDeResfriamento.ContentState(
            temperaturaAtual: analise.temperaturaAtual,
            progresso: analise.progresso,
            limite: resfriamento.iniciadoEm
                .addingTimeInterval(Double(resfriamento.limiteEmHoras) * 3600),
            estourado: analise.situacao == .estourado,
            concluido: resfriamento.concluidoEm != nil
        )
    }

    /// O sistema marca o conteúdo como velho depois disto e o desenho fica
    /// esmaecido — o que é honesto: o número parou de ser confiável.
    private func proximaRevisao(_ agora: Date) -> Date {
        agora.addingTimeInterval(30 * 60)
    }

    // MARK: - Impressão

    @discardableResult
    func iniciarImpressao(_ trabalho: TrabalhoDeImpressao) -> String? {
        guard disponivel else { return nil }

        let atributos = AtributosDeImpressao(
            trabalhoId: trabalho.id.valor,
            nome: trabalho.nome,
            impressora: trabalho.impressora
        )
        let estado = AtributosDeImpressao.ContentState(
            emitidas: trabalho.emitidas, total: trabalho.totalDeEtiquetas, pausado: trabalho.pausado
        )

        return try? Activity.request(
            attributes: atributos,
            content: .init(state: estado, staleDate: nil),
            pushType: nil
        ).id
    }

    func atualizarImpressao(_ trabalho: TrabalhoDeImpressao) async {
        let estado = AtributosDeImpressao.ContentState(
            emitidas: trabalho.emitidas,
            total: trabalho.totalDeEtiquetas,
            pausado: trabalho.pausado,
            erro: trabalho.itens.compactMap(\.erro).first
        )

        for atividade in Activity<AtributosDeImpressao>.activities
        where atividade.attributes.trabalhoId == trabalho.id.valor {
            if trabalho.concluido {
                await atividade.end(
                    ActivityContent(state: estado, staleDate: nil),
                    dismissalPolicy: .after(.now.addingTimeInterval(60))
                )
            } else {
                await atividade.update(ActivityContent(state: estado, staleDate: nil))
            }
        }
    }

    // MARK: - Visita

    @discardableResult
    func iniciarVisita(_ visita: Visita, totalDeItens: Int) -> String? {
        guard disponivel else { return nil }

        let atributos = AtributosDeVisita(
            visitaId: visita.id.valor,
            nomeDaUnidade: visita.nomeDaUnidade,
            nomeDoRoteiro: visita.nomeDoRoteiro
        )
        let estado = AtributosDeVisita.ContentState(
            itensRespondidos: visita.respostas.count, totalDeItens: totalDeItens
        )

        return try? Activity.request(
            attributes: atributos,
            content: .init(state: estado, staleDate: nil),
            pushType: nil
        ).id
    }

    func atualizarVisita(_ visita: Visita, totalDeItens: Int, score: Int? = nil) async {
        let estado = AtributosDeVisita.ContentState(
            itensRespondidos: visita.respostas.count,
            totalDeItens: totalDeItens,
            score: score
        )

        for atividade in Activity<AtributosDeVisita>.activities
        where atividade.attributes.visitaId == visita.id.valor {
            await atividade.update(ActivityContent(state: estado, staleDate: nil))
        }
    }

    func encerrarVisita(_ visitaId: Id, score: Int, relatorioEnviado: Bool) async {
        for atividade in Activity<AtributosDeVisita>.activities
        where atividade.attributes.visitaId == visitaId.valor {
            let estado = AtributosDeVisita.ContentState(
                itensRespondidos: atividade.content.state.totalDeItens,
                totalDeItens: atividade.content.state.totalDeItens,
                score: score,
                relatorioEnviado: relatorioEnviado
            )
            await atividade.end(
                ActivityContent(state: estado, staleDate: nil),
                dismissalPolicy: .after(.now.addingTimeInterval(5 * 60))
            )
        }
    }

    /// Encerra tudo o que ficou aberto.
    ///
    /// Chamado na abertura do aplicativo: se o processo foi encerrado no banco mas
    /// a Live Activity ficou de pé — aplicativo morto no meio, por exemplo —, ela
    /// mostraria um cronômetro que não corresponde a nada.
    func encerrarOrfas(resfriamentosAtivos: [Id], trabalhosAtivos: [Id]) async {
        let ativosDeResfriamento = Set(resfriamentosAtivos.map(\.valor))
        for atividade in Activity<AtributosDeResfriamento>.activities
        where !ativosDeResfriamento.contains(atividade.attributes.resfriamentoId) {
            await atividade.end(nil, dismissalPolicy: .immediate)
        }

        let ativosDeImpressao = Set(trabalhosAtivos.map(\.valor))
        for atividade in Activity<AtributosDeImpressao>.activities
        where !ativosDeImpressao.contains(atividade.attributes.trabalhoId) {
            await atividade.end(nil, dismissalPolicy: .immediate)
        }
    }
}
