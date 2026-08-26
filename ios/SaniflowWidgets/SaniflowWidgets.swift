import ActivityKit
import SwiftUI
import WidgetKit
import SaniflowKit

/// Extensão de widget: Live Activities e widgets da tela de início.
///
/// A extensão não abre o banco. Ler `SwiftData` de dentro dela custa tempo de
/// inicialização que o sistema não concede, e um widget que demora é um widget
/// que o iOS para de atualizar. O aplicativo publica um resumo pequeno no grupo
/// compartilhado, e a extensão só desenha.
@main
struct SaniflowWidgets: WidgetBundle {
    var body: some Widget {
        ResfriamentoAoVivo()
        ImpressaoAoVivo()
        VisitaAoVivo()
        WidgetDeValidades()
        WidgetDaProximaVisita()
    }
}

// MARK: - Paleta

/// A paleta é repetida aqui de propósito.
///
/// A extensão não pode importar o alvo do aplicativo, e mover o tema inteiro para
/// o pacote de domínio arrastaria SwiftUI para dentro dele. São seis cores; a
/// duplicação custa menos que a dependência.
private enum Cor {
    static let verde = Color(red: 0x0B / 255, green: 0x6B / 255, blue: 0x4C / 255)
    static let verdeClaro = Color(red: 0x54 / 255, green: 0xC8 / 255, blue: 0x9C / 255)
    static let vermelho = Color(red: 0xA3 / 255, green: 0x20 / 255, blue: 0x17 / 255)
    static let ambar = Color(red: 0x8A / 255, green: 0x5A / 255, blue: 0x00 / 255)
    static let tinta = Color(red: 0x0D / 255, green: 0x12 / 255, blue: 0x11 / 255)
    static let tinta3 = Color(red: 0x79 / 255, green: 0x82 / 255, blue: 0x7F / 255)
}

// MARK: - Resfriamento

/// Resfriamento na tela de bloqueio e na Dynamic Island.
///
/// Os três estados da ilha são desenhados separadamente porque cada um tem um
/// espaço muito diferente: o mínimo cabe um ícone, o compacto cabe um número, e o
/// expandido cabe o processo inteiro. Reaproveitar o mesmo desenho nos três faz o
/// texto sumir no menor deles.
struct ResfriamentoAoVivo: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AtributosDeResfriamento.self) { contexto in
            TelaDeBloqueioDoResfriamento(contexto: contexto)
                .activityBackgroundTint(Color.black.opacity(0.55))
                .activitySystemActionForegroundColor(Cor.verdeClaro)
        } dynamicIsland: { contexto in
            DynamicIsland {
                // ── Expandido ────────────────────────────────────────────
                DynamicIslandExpandedRegion(.leading) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Resfriamento")
                            .font(.system(size: 11, weight: .medium, design: .monospaced))
                            .foregroundStyle(Cor.tinta3)
                        Text(contexto.attributes.nomeDoProduto)
                            .font(.system(size: 15, weight: .semibold))
                            .lineLimit(1)
                        if let lote = contexto.attributes.codigoDoLote {
                            Text(lote)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(Cor.tinta3)
                        }
                    }
                    .padding(.leading, 4)
                }

                DynamicIslandExpandedRegion(.trailing) {
                    VStack(alignment: .trailing, spacing: 2) {
                        Text(contexto.state.temperaturaFormatada)
                            .font(.system(size: 26, weight: .medium, design: .monospaced))
                            .foregroundStyle(contexto.state.estourado ? Cor.vermelho : .primary)
                        Text("alvo \(contexto.attributes.alvoFormatado)")
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(Cor.tinta3)
                    }
                    .padding(.trailing, 4)
                }

                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 6) {
                        ProgressView(value: min(max(contexto.state.progresso, 0), 1))
                            .tint(contexto.state.estourado ? Cor.vermelho : Cor.verdeClaro)
                        HStack {
                            // O sistema conta o tempo sozinho a partir da data
                            // limite: o aplicativo não precisa publicar uma
                            // atualização por minuto só para o relógio andar.
                            Text(timerInterval: Date.now...contexto.state.limite, countsDown: true)
                                .font(.system(size: 13, weight: .medium, design: .monospaced))
                                .foregroundStyle(contexto.state.estourado ? Cor.vermelho : .primary)
                            Text("restantes")
                                .font(.system(size: 12))
                                .foregroundStyle(Cor.tinta3)
                            Spacer()
                            Link(destination: URL(string: "saniflow://resfriamento/\(contexto.attributes.resfriamentoId)")!) {
                                Text("Registrar medição")
                                    .font(.system(size: 12, weight: .medium))
                            }
                        }
                    }
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                // ── Compacto ─────────────────────────────────────────────
                Image(systemName: contexto.state.estourado ? "exclamationmark.triangle.fill" : "thermometer.snowflake")
                    .foregroundStyle(contexto.state.estourado ? Cor.vermelho : Cor.verdeClaro)
            } compactTrailing: {
                Text(timerInterval: Date.now...contexto.state.limite, countsDown: true)
                    .font(.system(size: 13, weight: .medium, design: .monospaced))
                    .frame(maxWidth: 44)
                    .foregroundStyle(contexto.state.estourado ? Cor.vermelho : .primary)
            } minimal: {
                // ── Mínimo ───────────────────────────────────────────────
                Image(systemName: "thermometer.snowflake")
                    .foregroundStyle(contexto.state.estourado ? Cor.vermelho : Cor.verdeClaro)
            }
            .widgetURL(URL(string: "saniflow://resfriamento/\(contexto.attributes.resfriamentoId)"))
            .keylineTint(contexto.state.estourado ? Cor.vermelho : Cor.verdeClaro)
        }
    }
}

private struct TelaDeBloqueioDoResfriamento: View {
    let contexto: ActivityViewContext<AtributosDeResfriamento>

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(contexto.state.estourado ? "Resfriamento fora do limite" : "Resfriamento em andamento")
                        .font(.system(size: 15, weight: .semibold))
                    Text(
                        [contexto.attributes.nomeDoProduto, contexto.attributes.codigoDoLote]
                            .compactMap { $0 }
                            .joined(separator: " · ")
                    )
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                }
                Spacer()
                Text(contexto.state.temperaturaFormatada)
                    .font(.system(size: 30, weight: .medium, design: .monospaced))
                    .foregroundStyle(contexto.state.estourado ? Cor.vermelho : .primary)
            }

            ProgressView(value: min(max(contexto.state.progresso, 0), 1))
                .tint(contexto.state.estourado ? Cor.vermelho : Cor.verdeClaro)

            HStack {
                Text(timerInterval: Date.now...contexto.state.limite, countsDown: true)
                    .font(.system(size: 14, weight: .medium, design: .monospaced))
                Text("restantes · meta \(contexto.attributes.alvoFormatado)")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                Spacer()
                Text(contexto.attributes.nomeDaUnidade)
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundStyle(.secondary)
            }
        }
        .padding(14)
    }
}

// MARK: - Impressão

struct ImpressaoAoVivo: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AtributosDeImpressao.self) { contexto in
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(contexto.state.concluido ? "Lote impresso" : "Imprimindo etiquetas")
                            .font(.system(size: 15, weight: .semibold))
                        Text("\(contexto.attributes.nome) · \(contexto.attributes.impressora)")
                            .font(.system(size: 12))
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    Text("\(contexto.state.emitidas) de \(contexto.state.total)")
                        .font(.system(size: 15, weight: .medium, design: .monospaced))
                }

                ProgressView(value: contexto.state.progresso)
                    .tint(contexto.state.erro == nil ? Cor.verdeClaro : Cor.vermelho)

                if let erro = contexto.state.erro {
                    Text(erro).font(.system(size: 11)).foregroundStyle(Cor.vermelho)
                }
            }
            .padding(14)
            .activityBackgroundTint(Color.black.opacity(0.55))
        } dynamicIsland: { contexto in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Imprimindo")
                            .font(.system(size: 11, weight: .medium, design: .monospaced))
                            .foregroundStyle(Cor.tinta3)
                        Text(contexto.attributes.nome)
                            .font(.system(size: 15, weight: .semibold))
                            .lineLimit(1)
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text("\(contexto.state.emitidas)/\(contexto.state.total)")
                        .font(.system(size: 20, weight: .medium, design: .monospaced))
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 6) {
                        ProgressView(value: contexto.state.progresso).tint(Cor.verdeClaro)
                        HStack {
                            Text(contexto.attributes.impressora)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(Cor.tinta3)
                            Spacer()
                            Link(destination: URL(string: "saniflow://impressao/\(contexto.attributes.trabalhoId)")!) {
                                Text("Ver lote").font(.system(size: 12, weight: .medium))
                            }
                        }
                    }
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                Image(systemName: "printer.fill").foregroundStyle(Cor.verdeClaro)
            } compactTrailing: {
                Text("\(contexto.state.percentual)%")
                    .font(.system(size: 13, weight: .medium, design: .monospaced))
            } minimal: {
                Image(systemName: "printer.fill").foregroundStyle(Cor.verdeClaro)
            }
            .widgetURL(URL(string: "saniflow://impressao/\(contexto.attributes.trabalhoId)"))
            .keylineTint(Cor.verdeClaro)
        }
    }
}

// MARK: - Visita

struct VisitaAoVivo: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AtributosDeVisita.self) { contexto in
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(contexto.state.relatorioEnviado ? "Relatório enviado ao cliente" : "Visita em andamento")
                            .font(.system(size: 15, weight: .semibold))
                        Text("\(contexto.attributes.nomeDaUnidade) · \(contexto.attributes.nomeDoRoteiro)")
                            .font(.system(size: 12))
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    if let score = contexto.state.score {
                        Text("\(score)%")
                            .font(.system(size: 24, weight: .medium, design: .monospaced))
                            .foregroundStyle(score >= 85 ? Cor.verdeClaro : Cor.ambar)
                    }
                }
                ProgressView(value: contexto.state.progresso).tint(Cor.verdeClaro)
                Text("\(contexto.state.itensRespondidos) de \(contexto.state.totalDeItens) itens")
                    .font(.system(size: 12, design: .monospaced))
                    .foregroundStyle(.secondary)
            }
            .padding(14)
            .activityBackgroundTint(Color.black.opacity(0.55))
        } dynamicIsland: { contexto in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(contexto.attributes.nomeDaUnidade)
                        .font(.system(size: 15, weight: .semibold))
                        .lineLimit(1)
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text("\(contexto.state.itensRespondidos)/\(contexto.state.totalDeItens)")
                        .font(.system(size: 18, weight: .medium, design: .monospaced))
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    ProgressView(value: contexto.state.progresso)
                        .tint(Cor.verdeClaro)
                        .padding(.horizontal, 4)
                }
            } compactLeading: {
                Image(systemName: "checklist").foregroundStyle(Cor.verdeClaro)
            } compactTrailing: {
                Text("\(contexto.state.itensRespondidos)")
                    .font(.system(size: 13, weight: .medium, design: .monospaced))
            } minimal: {
                Image(systemName: "checklist").foregroundStyle(Cor.verdeClaro)
            }
            .widgetURL(URL(string: "saniflow://checklist/\(contexto.attributes.visitaId)"))
        }
    }
}

// MARK: - Widgets da tela de início

private struct EntradaDeResumo: TimelineEntry {
    let date: Date
    let resumo: ResumoParaWidget?
}

private struct ProvedorDeResumo: TimelineProvider {
    func placeholder(in context: Context) -> EntradaDeResumo {
        EntradaDeResumo(
            date: .now,
            resumo: ResumoParaWidget(
                nomeDaUnidade: "Vila Nova", vencemHoje: 7, criticas: 3, atualizadoEm: .now
            )
        )
    }

    func getSnapshot(in context: Context, completion: @escaping (EntradaDeResumo) -> Void) {
        completion(EntradaDeResumo(date: .now, resumo: ResumoParaWidget.carregar()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<EntradaDeResumo>) -> Void) {
        /*
         Uma atualização por hora.

         O que o widget mostra muda com o dia, não com o minuto — e pedir
         atualização com frequência alta faz o sistema simplesmente reduzir a
         cota do aplicativo. O aplicativo republica o resumo a cada abertura,
         que é quando ele de fato muda.
         */
        let entrada = EntradaDeResumo(date: .now, resumo: ResumoParaWidget.carregar())
        completion(Timeline(entries: [entrada], policy: .after(.now.addingTimeInterval(3600))))
    }
}

struct WidgetDeValidades: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "br.com.saniflow.validades", provider: ProvedorDeResumo()) { entrada in
            VStack(alignment: .leading, spacing: 4) {
                Text("Vencem hoje")
                    .font(.system(size: 11, weight: .medium, design: .monospaced))
                    .foregroundStyle(.secondary)
                Text("\(entrada.resumo?.vencemHoje ?? 0)")
                    .font(.system(size: 40, weight: .medium, design: .monospaced))
                    .foregroundStyle((entrada.resumo?.vencemHoje ?? 0) > 0 ? Cor.vermelho : Cor.verde)
                Spacer(minLength: 0)
                Text(entrada.resumo?.nomeDaUnidade ?? "Nenhuma unidade")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .containerBackground(.background, for: .widget)
            .widgetURL(URL(string: "saniflow://validades"))
        }
        .configurationDisplayName("Validades")
        .description("Quantos produtos vencem hoje na unidade em que você está.")
        .supportedFamilies([.systemSmall, .accessoryRectangular])
    }
}

struct WidgetDaProximaVisita: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "br.com.saniflow.proxima-visita", provider: ProvedorDeResumo()) { entrada in
            VStack(alignment: .leading, spacing: 4) {
                Text("Próxima visita")
                    .font(.system(size: 11, weight: .medium, design: .monospaced))
                    .foregroundStyle(.secondary)

                if let quando = entrada.resumo?.proximaVisitaEm {
                    Text(FormatoBr.hora(quando))
                        .font(.system(size: 32, weight: .medium, design: .monospaced))
                    Text(entrada.resumo?.proximaVisitaUnidade ?? "")
                        .font(.system(size: 13))
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                } else {
                    Text("Sem visita agendada")
                        .font(.system(size: 15))
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .containerBackground(.background, for: .widget)
            .widgetURL(URL(string: "saniflow://agenda"))
        }
        .configurationDisplayName("Próxima visita")
        .description("O próximo compromisso da sua agenda.")
        .supportedFamilies([.systemSmall, .accessoryRectangular])
    }
}
