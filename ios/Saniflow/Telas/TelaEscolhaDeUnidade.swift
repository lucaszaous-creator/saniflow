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
    @Environment(BancoLocal.self) private var banco
    @Environment(\.modelContext) private var contexto
    @Environment(\.dismiss) private var fechar

    /// Verdadeiro quando a tela é aberta pelo cabeçalho, e não pelo portão.
    var comoFolha = false

    @State private var unidades: [Unidade] = []
    @State private var sincronizando = false
    @State private var erro: String?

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
                    .accessibilityIdentifier("unit.choice.\(unidade.id.valor)")
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(cores.papel)
                }
                .listStyle(.plain)
            }
            if let erro {
                Text(erro).font(Tipografia.miudo).padding(.horizontal, Medidas.margem)
            }
            HStack {
                Button(sincronizando ? "Atualizando…" : "Atualizar unidades") {
                    Task { await atualizar() }
                }
                .disabled(sincronizando || sessao.emDemonstracao)
                Spacer()
                Button("Sair da conta") { sair() }
            }
            .font(Tipografia.botao)
            .padding(Medidas.margem)
        }
        .background(cores.papel)
        .task(id: sessao.ultimaSincronizacao) { unidades = Repositorio(contexto: contexto).unidades() }
    }

    @MainActor
    private func atualizar() async {
        guard !sincronizando else { return }
        sincronizando = true
        defer { sincronizando = false }
        let repo = Repositorio(contexto: contexto, sessao: sessao)
        let sucesso = await Sincronizacao(repositorio: repo, sessao: sessao).enviarPendentes()
        unidades = repo.unidades()
        erro = sucesso ? nil : "Não foi possível atualizar. Confira a conexão e tente novamente."
    }

    private func sair() {
        let credencial = Cofre().ler()
        Cofre().limpar()
        sessao.sair()
        try? banco.fecharSessao()
        if let credencial { Task { await ApiSaniflow().sair(credencial) } }
        if comoFolha { fechar() }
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
            .frame(minHeight: Medidas.alvoDeToque)
            .background(cores.papel)
            .overlay(alignment: .bottom) { Regua(forte: true) }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(nome.isEmpty ? "Nenhuma unidade selecionada" : "Unidade \(nome)")
        .accessibilityHint("Troca de estabelecimento")
    }
}
