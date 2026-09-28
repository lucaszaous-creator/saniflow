import SwiftData
import SwiftUI
import SaniflowKit

/// Navegação do aplicativo.
///
/// Cinco abas embaixo e o resto empilhado sobre elas. As telas de trabalho longo
/// — checklist, item do roteiro, encerramento — abrem em pilha, e não em aba,
/// porque nelas trocar de contexto por engano custa a vistoria inteira.
struct TelaRaiz: View {
    @Environment(Rota.self) private var rota
    @Environment(\.cores) private var cores

    var body: some View {
        @Bindable var rota = rota

        TabView(selection: $rota.aba) {
            NavegacaoDeAba(destinos: $rota.pilha) { TelaInicio() }
                .tabItem { Label("Início", systemImage: "house") }
                .tag(Rota.Aba.inicio)

            NavegacaoDeAba(destinos: $rota.pilha) { TelaNovaEtiqueta() }
                .tabItem { Label("Etiquetar", systemImage: "tag") }
                .tag(Rota.Aba.etiquetar)

            NavegacaoDeAba(destinos: $rota.pilha) { TelaValidades() }
                .tabItem { Label("Validades", systemImage: "clock.badge.exclamationmark") }
                .tag(Rota.Aba.validades)

            NavegacaoDeAba(destinos: $rota.pilha) { TelaTemperaturas() }
                .tabItem { Label("Temperaturas", systemImage: "thermometer.medium") }
                .tag(Rota.Aba.temperaturas)

            NavegacaoDeAba(destinos: $rota.pilha) { TelaVisitas() }
                .tabItem { Label("Visitas", systemImage: "checklist") }
                .tag(Rota.Aba.visitas)
        }
        .tint(cores.acento)
    }
}

/// Pilha de uma aba, com os destinos externos já resolvidos.
///
/// As cinco abas compartilham a mesma pilha porque a origem externa — QR, Live
/// Activity, widget — escolhe a aba e o destino juntos; manter uma pilha por aba
/// faria o QR abrir o rastreio numa aba e deixar a outra parada em uma tela
/// antiga.
struct NavegacaoDeAba<Conteudo: View>: View {
    @Binding var destinos: [Rota.Destino]
    @ViewBuilder let conteudo: () -> Conteudo

    var body: some View {
        NavigationStack(path: $destinos) {
            conteudo()
                .navigationDestination(for: Rota.Destino.self) { destino in
                    switch destino {
                    case let .rastreio(loteId): TelaRastreio(loteId: loteId)
                    case let .resfriamento(id): TelaResfriamento(resfriamentoId: id)
                    case let .impressao(id): TelaFilaDeImpressao(trabalhoId: id)
                    case let .checklist(id):
                        TelaChecklist(visitaId: id)
                            .toolbar(.hidden, for: .tabBar)
                    case .validades: TelaValidades()
                    case .agenda: TelaAgenda()
                    case .documentos: TelaDocumentos()
                    }
                }
        }
    }
}

/// Acesso ao repositório dentro das telas.
///
/// O `ModelContext` vem do ambiente e o repositório é construído em cima dele.
/// Concentrar isso aqui evita que cada tela repita a construção e que alguma
/// esqueça de usar o contexto principal.
struct ComRepositorio<Conteudo: View>: View {
    @Environment(\.modelContext) private var contexto
    @ViewBuilder let conteudo: (Repositorio) -> Conteudo

    var body: some View {
        conteudo(Repositorio(contexto: contexto))
    }
}
