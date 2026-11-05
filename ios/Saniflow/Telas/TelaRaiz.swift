import SwiftData
import SwiftUI
import SaniflowKit

/// Navegação do aplicativo.
///
/// Cinco abas embaixo e o resto empilhado sobre elas. As abas mudam com o
/// perfil, como `Rotas.abasDe` no Android: a cozinha trabalha em produção,
/// validades e temperaturas; a responsável técnica e a nutricionista, em
/// agenda, visitas e ações. O que não é aba fica em «Mais».
///
/// As telas de trabalho longo — checklist, item do roteiro, encerramento — abrem
/// em pilha, e não em aba, porque nelas trocar de contexto por engano custa a
/// vistoria inteira.
struct TelaRaiz: View {
    @Environment(Rota.self) private var rota
    @Environment(Sessao.self) private var sessao
    @Environment(\.cores) private var cores

    var body: some View {
        @Bindable var rota = rota
        let abas = Rota.abas(de: sessao.perfil)

        TabView(selection: $rota.aba) {
            ForEach(abas) { item in
                NavegacaoDeAba(destinos: rota.vinculo(da: item.aba)) { raiz(de: item.aba) }
                    .tabItem { Label(item.titulo, systemImage: item.icone) }
                    .tag(item.aba)
            }
        }
        .tint(cores.acento)
        .onAppear { rota.definirAbas(abas.map(\.aba)) }
        .onChange(of: sessao.perfil) { rota.definirAbas(Rota.abas(de: sessao.perfil).map(\.aba)) }
    }

    @ViewBuilder
    private func raiz(de aba: Rota.Aba) -> some View {
        switch aba {
        case .inicio: TelaInicio()
        case .producao: TelaEtiquetar()
        case .validades: TelaValidades()
        case .temperaturas: TelaTemperaturas()
        case .visitas: TelaVisitas()
        case .agenda: TelaAgenda()
        case .acoes: TelaPlanoDeAcao(naRaiz: true)
        case .mais: TelaMais()
        }
    }
}

/// Uma aba da barra: rótulo, ícone de traço e a área que ela abre.
struct ItemDeAba: Identifiable, Hashable {
    let aba: Rota.Aba
    let titulo: String
    let icone: String
    var id: Rota.Aba { aba }

    init(_ aba: Rota.Aba, _ titulo: String, icone: String) {
        self.aba = aba; self.titulo = titulo; self.icone = icone
    }
}

extension Rota {
    /// As cinco abas da prévia do site, na ordem que `conferir-telas.py` cobra
    /// das três superfícies (é a lista `Rotas.abas` do Android).
    static let abasDaPrevia: [ItemDeAba] = [
        ItemDeAba(.inicio, "Início", icone: "house"),
        ItemDeAba(.producao, "Produção", icone: "shippingbox"),
        ItemDeAba(.validades, "Validades", icone: "clock.badge.exclamationmark"),
        ItemDeAba(.temperaturas, "Temperaturas", icone: "thermometer.medium"),
        ItemDeAba(.visitas, "Visitas", icone: "checklist")
    ]

    static let abaMais = ItemDeAba(.mais, "Mais", icone: "ellipsis.circle")

    /// Equipe da cozinha (e cliente): produção, validades e temperatura, e Mais.
    static let abasDaCozinha: [ItemDeAba] = abasDaPrevia.filter { $0.aba != .visitas } + [abaMais]

    /// Responsável técnica e nutricionista: o dia, a agenda, as visitas e as ações.
    static let abasDeCampo: [ItemDeAba] = [
        ItemDeAba(.inicio, "Início", icone: "house"),
        ItemDeAba(.agenda, "Agenda", icone: "calendar"),
        ItemDeAba(.visitas, "Visitas", icone: "checklist"),
        ItemDeAba(.acoes, "Ações", icone: "list.bullet.clipboard"),
        abaMais
    ]

    static func abas(de perfil: Perfil) -> [ItemDeAba] { perfil.conduzVisita ? abasDeCampo : abasDaCozinha }
}

/// Pilha de uma aba, com os destinos externos já resolvidos.
///
/// Cada aba preserva sua própria pilha; abrir um link externo seleciona a aba
/// correta antes de atualizar seus destinos.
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
                    case let .checklist(id):
                        TelaChecklist(visitaId: id)
                            .toolbar(.hidden, for: .navigationBar)
                    case .validades: AreaEmpilhada { TelaValidades() }
                    case .agenda: AreaEmpilhada { TelaAgenda() }
                    case .documentos: AreaEmpilhada { TelaDocumentos() }
                    case .producao: AreaEmpilhada { TelaEtiquetar() }
                    case .temperaturas: AreaEmpilhada { TelaTemperaturas() }
                    case .visitas: AreaEmpilhada { TelaVisitas() }
                    case let .planoDeAcao(soAtrasadas): TelaPlanoDeAcao(soAtrasadas: soAtrasadas)
                    case .ocorrencias: TelaOcorrencias()
                    case .modelos: TelaModelosDeVisita()
                    case let .modelo(id): TelaModeloDeVisita(roteiroId: id)
                    case let .editorDeModelo(edicao): TelaEditorDeModelo(edicao: edicao)
                    case .minhaConta: TelaMinhaConta()
                    }
                }
        }
    }
}

/// Tela de aba aberta em pilha (a partir de «Mais» ou do Início).
///
/// Essas telas escondem a barra de navegação porque são raiz de aba; empilhadas,
/// ganham aqui o caminho de volta, que de outro jeito só existiria no gesto.
struct AreaEmpilhada<Conteudo: View>: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.cores) private var cores
    @ViewBuilder let conteudo: () -> Conteudo

    var body: some View {
        conteudo()
            .safeAreaInset(edge: .top, spacing: 0) {
                HStack {
                    Button { dismiss() } label: {
                        Label("Voltar", systemImage: "chevron.left")
                            .font(FonteRelativa.botao)
                            .frame(minHeight: 44)
                    }
                    .foregroundStyle(cores.acento)
                    .accessibilityIdentifier("area.voltar")
                    Spacer()
                }
                .padding(.horizontal, Medidas.margem)
                .background(cores.papel2)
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
