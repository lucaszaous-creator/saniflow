import SwiftUI
import SaniflowKit

/// Escolha do estabelecimento.
///
/// Espelha `TelaEscolhaDeUnidade.kt`. Uma consultoria atende dezenas de unidades
/// e a mesma pessoa troca de cozinha três vezes no mesmo dia. A unidade
/// escolhida decide o que aparece em toda tela seguinte — quais lotes, quais
/// câmaras, qual roteiro — e é por isso que ela é uma escolha explícita, e não
/// algo inferido da última visita.
struct TelaEscolhaDeUnidade: View {
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(\.modelContext) private var contexto
    @Environment(\.dismiss) private var fechar

    /// Verdadeiro quando a tela é aberta pelo cabeçalho, e não pelo portão.
    var comoFolha = false

    @State private var unidades: [Unidade] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            CabecalhoDeTela(
                titulo: "Estabelecimento",
                subtitulo: "O que você escolher aqui decide o que aparece nas outras telas"
            ) { EmptyView() }

            if unidades.isEmpty {
                EstadoVazio(
                    titulo: "Nenhuma unidade disponível",
                    detalhe: "Sua conta ainda não tem estabelecimento vinculado. "
                        + "Fale com quem administra a carteira da consultoria."
                ) { EmptyView() }
            } else {
                List(unidades) { unidade in
                    Button {
                        sessao.escolherUnidade(unidade.id, nome: unidade.nome)
                        if comoFolha { fechar() }
                    } label: {
                        LinhaDeLista(
                            titulo: unidade.nome,
                            detalhe: [unidade.segmento.rotulo, unidade.municipio, unidade.uf]
                                .compactMap { $0 }
                                .joined(separator: " · "),
                            marcador: unidade.id == sessao.unidadeAtual ? cores.acento : nil
                        ) {
                            if unidade.id == sessao.unidadeAtual {
                                Selo(texto: "Em uso", tom: .ok)
                            }
                        }
                    }
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(cores.papel)
                }
                .listStyle(.plain)
            }
        }
        .background(cores.papel)
        .task(id: sessao.ultimaSincronizacao) { unidades = Repositorio(contexto: contexto).unidades() }
    }
}

/// Faixa do cabeçalho que abre a troca de unidade.
///
/// O nome da unidade é a única coisa na interface que muda o significado de tudo
/// o que está abaixo dela, então precisa estar visível o tempo todo — não
/// escondido atrás de um menu.
struct FaixaDeUnidade: View {
    @Environment(\.cores) private var cores
    let nome: String
    let aoTrocar: () -> Void

    var body: some View {
        Button(action: aoTrocar) {
            VStack(alignment: .leading, spacing: 1) {
                Text(nome.isEmpty ? "Nenhuma unidade selecionada" : nome)
                    .font(Tipografia.cabecalhoDeLinha)
                    .foregroundStyle(cores.tinta)
                Text("Tocar para trocar de estabelecimento")
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.acento)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Medidas.margem)
            .padding(.vertical, Medidas.espacoCurto)
            .background(cores.papel2)
        }
        .buttonStyle(.plain)
    }
}
