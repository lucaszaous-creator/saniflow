import SwiftUI
import SaniflowKit

/// As telas de gestão e de cozinha que a tela Mais oferece, com quem vê cada uma.
///
/// Espelha os módulos de `TelaMais.kt` do Android para as telas que o iOS já
/// tem: título e subtítulo da linha, o SF Symbol de traço, o grupo da tela
/// Mais e os perfis. A navegação monta a tela com `tela()`, dentro da pilha da
/// aba — cada tela tem o próprio botão de voltar e esconde a barra de
/// navegação, como as outras telas empilhadas.
///
///     ForEach(EntradasDeGestao.para(sessao.perfil)) { entrada in
///         NavigationLink { entrada.tela() } label: { Label(entrada.titulo, systemImage: entrada.simbolo) }
///     }
///
/// O recolhimento também abre a partir de um lote (o rastreio do Android tem
/// esse atalho): `EntradasDeGestao.recolhimento(doLote:)`.
struct EntradaDeGestao: Identifiable, Hashable {

    enum Destino: String, CaseIterable, Hashable {
        case equipamentos, recolhimento, fornecedores, insumos, alergenos, mural, legislacao
        case planoAppcc, manualEPops, treinamentos
    }

    /// Os grupos da tela Mais do Android, na ordem em que aparecem.
    enum Grupo: String, CaseIterable, Hashable {
        case operacao = "Operação"
        case cadastros = "Cadastros"
        case consulta = "Consulta"
    }

    let destino: Destino
    let titulo: String
    let subtitulo: String
    /// SF Symbol de traço único (o design system proíbe emoji e ícone cheio decorativo).
    let simbolo: String
    let grupo: Grupo
    /// Quem vê a entrada. O servidor e o repositório conferem de novo ao gravar.
    let perfis: Set<Perfil>

    var id: Destino { destino }

    func visivel(para perfil: Perfil) -> Bool { perfis.contains(perfil) }

    /// A tela de destino, pronta para `NavigationLink` ou `navigationDestination`.
    @MainActor @ViewBuilder
    func tela() -> some View {
        switch destino {
        case .equipamentos: TelaEquipamentos()
        case .recolhimento: TelaRecolhimento()
        case .fornecedores: TelaFornecedores()
        case .insumos: TelaInsumos()
        case .alergenos: TelaAlergenos()
        case .mural: TelaMural()
        case .legislacao: TelaLegislacao()
        case .planoAppcc: TelaPlanoAppcc()
        case .manualEPops: TelaManualEPops()
        case .treinamentos: TelaTreinamentos()
        }
    }
}

enum EntradasDeGestao {

    private static let todosOsPerfis = Set(Perfil.allCases)
    /// `Perfil.veCusto` no Android (`gestao` em `TelaMais.kt`): RT e nutricionista.
    private static let gestao: Set<Perfil> = Set(Perfil.allCases.filter(\.veCusto))
    /// Quem faz curso: todos menos o cliente (docs/perfis.md).
    private static let quemTreina: Set<Perfil> = Set(Perfil.allCases.filter { $0 != .cliente })

    /// Na ordem da tela Mais do Android.
    static let todas: [EntradaDeGestao] = [
        EntradaDeGestao(destino: .planoAppcc, titulo: "Plano APPCC", subtitulo: "Perigos, PCC e controles da unidade",
                        simbolo: "checkmark.shield", grupo: .operacao, perfis: gestao),
        EntradaDeGestao(destino: .alergenos, titulo: "Alérgenos", subtitulo: "O que cada preparação contém",
                        simbolo: "fork.knife", grupo: .operacao, perfis: todosOsPerfis),
        EntradaDeGestao(destino: .manualEPops, titulo: "Manual e POPs", subtitulo: "Manual de Boas Práticas e os 4 POPs",
                        simbolo: "book.closed", grupo: .operacao, perfis: gestao),
        EntradaDeGestao(destino: .recolhimento, titulo: "Recolhimento", subtitulo: "Do insumo aos lotes produzidos",
                        simbolo: "shippingbox.and.arrow.backward", grupo: .operacao, perfis: gestao),
        EntradaDeGestao(destino: .mural, titulo: "Mural", subtitulo: "Avisos da consultoria",
                        simbolo: "megaphone", grupo: .operacao, perfis: todosOsPerfis),
        EntradaDeGestao(destino: .treinamentos, titulo: "Treinamentos", subtitulo: "Cursos curtos com questionário",
                        simbolo: "graduationcap", grupo: .operacao, perfis: quemTreina),
        EntradaDeGestao(destino: .insumos, titulo: "Insumos", subtitulo: "Custos, composição e alergênicos",
                        simbolo: "leaf", grupo: .cadastros, perfis: gestao),
        EntradaDeGestao(destino: .equipamentos, titulo: "Equipamentos", subtitulo: "Faixas, manutenção e calibração",
                        simbolo: "thermometer.medium", grupo: .cadastros, perfis: todosOsPerfis),
        EntradaDeGestao(destino: .legislacao, titulo: "Legislação", subtitulo: "Normas e o que cada uma exige",
                        simbolo: "building.columns", grupo: .consulta, perfis: todosOsPerfis),
        EntradaDeGestao(destino: .fornecedores, titulo: "Fornecedores", subtitulo: "Documentos e validade",
                        simbolo: "truck.box", grupo: .consulta, perfis: todosOsPerfis)
    ]

    static func para(_ perfil: Perfil) -> [EntradaDeGestao] { todas.filter { $0.visivel(para: perfil) } }

    static func entrada(_ destino: EntradaDeGestao.Destino) -> EntradaDeGestao? { todas.first { $0.destino == destino } }

    /// Recolhimento aberto a partir de um lote: mostra a composição do lote e
    /// considera a produção desde uma semana antes dele. Só para a gestão.
    @MainActor
    static func recolhimento(doLote loteId: Id) -> some View { TelaRecolhimento(loteId: loteId) }
}
