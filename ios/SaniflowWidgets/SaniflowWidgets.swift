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
        VisitaAoVivo()
        WidgetDeValidades()
        WidgetDaProximaVisita()
    }
}

// MARK: - Paleta dos widgets da tela de início

/// Os widgets da tela de início usam o fundo do sistema e só duas cores de
/// estado, do design system: `ok` e `critico`. A paleta das Live Activities,
/// que são cartões escuros, é `AoVivoPaleta` (AoVivo/VistasAoVivo.swift).
private enum Cor {
    static let verde = Color(red: 0x0B / 255, green: 0x6B / 255, blue: 0x4C / 255)
    static let vermelho = Color(red: 0xB4 / 255, green: 0x23 / 255, blue: 0x18 / 255)
}

// MARK: - Resfriamento

/// Resfriamento na tela de bloqueio e na Dynamic Island.
///
/// Cada apresentação responde à pergunta que cabe no espaço dela:
/// - tela de bloqueio: o processo inteiro (estágio, produto, temperatura,
///   queda, prazo e o botão de registrar);
/// - ilha expandida: o mesmo, sem o cabeçalho, nas três regiões;
/// - ilha compacta: a marca à esquerda e, à direita, o tempo que falta (ou o
///   atraso, ou a temperatura final);
/// - ilha mínima: um anel com a queda de temperatura na cor do estágio.
///
/// As vistas estão em `AoVivo/VistasAoVivo.swift`, compiladas também no alvo
/// de testes, que as desenha para as capturas do site.
struct ResfriamentoAoVivo: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AtributosDeResfriamento.self) { contexto in
            AoVivoResfriamentoBloqueio(
                atributos: contexto.attributes,
                estado: contexto.state,
                registrar: Self.endereco(contexto.attributes)
            )
            .activityBackgroundTint(AoVivoPaleta.noite)
            .activitySystemActionForegroundColor(AoVivoPaleta.noiteTexto)
            .widgetURL(Self.endereco(contexto.attributes))
        } dynamicIsland: { contexto in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    AoVivoResfriamentoIlhaEsquerda(atributos: contexto.attributes)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    AoVivoResfriamentoIlhaDireita(atributos: contexto.attributes, estado: contexto.state)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    AoVivoResfriamentoIlhaBase(
                        atributos: contexto.attributes,
                        estado: contexto.state,
                        registrar: Self.endereco(contexto.attributes)
                    )
                }
            } compactLeading: {
                AoVivoResfriamentoCompactoEsquerda()
            } compactTrailing: {
                AoVivoResfriamentoCompactoDireita(atributos: contexto.attributes, estado: contexto.state)
            } minimal: {
                AoVivoResfriamentoMinimo(atributos: contexto.attributes, estado: contexto.state)
            }
            .widgetURL(Self.endereco(contexto.attributes))
            .keylineTint(
                AoVivoPaleta.cor(
                    contexto.state.painel(alvo: contexto.attributes.temperaturaAlvo, agora: .now).estagio
                )
            )
        }
    }

    /// A tela do resfriamento no aplicativo, onde a medição é registrada.
    static func endereco(_ atributos: AtributosDeResfriamento) -> URL? {
        URL(string: "bopra://resfriamento/\(atributos.resfriamentoId)")
    }
}

// MARK: - Visita

struct VisitaAoVivo: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AtributosDeVisita.self) { contexto in
            AoVivoVisitaBloqueio(atributos: contexto.attributes, estado: contexto.state)
                .activityBackgroundTint(AoVivoPaleta.noite)
                .activitySystemActionForegroundColor(AoVivoPaleta.noiteTexto)
                .widgetURL(URL(string: "bopra://checklist/\(contexto.attributes.visitaId)"))
        } dynamicIsland: { contexto in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 8) {
                        AoVivoMarca(lado: 26)
                        Text(contexto.attributes.nomeDaUnidade)
                            .font(AoVivoLetra.titulo(16))
                            .lineLimit(1)
                    }
                    .foregroundStyle(Color.white)
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text("\(contexto.state.itensRespondidos)/\(contexto.state.totalDeItens)")
                        .font(AoVivoLetra.dado(20))
                        .foregroundStyle(Color.white)
                        .lineLimit(1)
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 8) {
                        AoVivoBarra(
                            progresso: contexto.state.progresso,
                            cor: contexto.state.relatorioEnviado ? AoVivoPaleta.menta : AoVivoPaleta.acentoNoEscuro
                        )
                        HStack {
                            Text(contexto.attributes.nomeDoRoteiro)
                                .font(AoVivoLetra.texto(13))
                                .foregroundStyle(AoVivoPaleta.noiteTexto)
                                .lineLimit(1)
                            Spacer(minLength: 8)
                            AoVivoVisitaSelo(estado: contexto.state)
                        }
                    }
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                AoVivoMarca(lado: 20)
            } compactTrailing: {
                Text("\(contexto.state.itensRespondidos)/\(contexto.state.totalDeItens)")
                    .font(AoVivoLetra.contagem(14))
                    .foregroundStyle(contexto.state.relatorioEnviado ? AoVivoPaleta.menta : Color.white)
                    .lineLimit(1)
            } minimal: {
                Image(systemName: contexto.state.relatorioEnviado ? "checkmark" : "checklist")
                    .foregroundStyle(contexto.state.relatorioEnviado ? AoVivoPaleta.menta : AoVivoPaleta.acentoNoEscuro)
            }
            .widgetURL(URL(string: "bopra://checklist/\(contexto.attributes.visitaId)"))
            .keylineTint(AoVivoPaleta.acentoNoEscuro)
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
        StaticConfiguration(kind: "br.com.bopra.validades", provider: ProvedorDeResumo()) { entrada in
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
            .widgetURL(URL(string: "bopra://validades"))
        }
        .configurationDisplayName("Validades")
        .description("Quantos produtos vencem hoje na unidade em que você está.")
        .supportedFamilies([.systemSmall, .accessoryRectangular])
    }
}

struct WidgetDaProximaVisita: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "br.com.bopra.proxima-visita", provider: ProvedorDeResumo()) { entrada in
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
            .widgetURL(URL(string: "bopra://agenda"))
        }
        .configurationDisplayName("Próxima visita")
        .description("O próximo compromisso da sua agenda.")
        .supportedFamilies([.systemSmall, .accessoryRectangular])
    }
}
