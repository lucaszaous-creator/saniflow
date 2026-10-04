import SwiftData
import SwiftUI
import SaniflowKit

struct TelaPendenciasDeSincronizacao: View {
    @Environment(\.modelContext) private var contexto
    @Environment(Sessao.self) private var sessao
    @Query(sort: \AlteracaoPendenteLocal.criadaEm) private var fila: [AlteracaoPendenteLocal]
    @Query private var anexos: [AnexoLocal]
    @State private var confirmar: String?
    @State private var trabalhando = false
    @State private var erro: String?
    private var minhas: [AlteracaoPendenteLocal] { fila.filter { $0.autorId == sessao.profissionalId?.valor } }
    private var revisao: RevisaoDePendencias { RevisaoDePendencias(repositorio: Repositorio(contexto: contexto), sessao: sessao) }
    var body: some View {
        NavigationStack {
            List {
                if minhas.isEmpty { Text("Nenhuma alteração aguardando envio.") }
                ForEach(minhas, id: \.identificador) { linha in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(linha.entidade.capitalized).font(.headline)
                        Text(linha.ultimoErro ?? "Aguardando conexão para enviar.").font(.caption)
                        Button("Tentar enviar novamente") {
                            revisao.tentarNovamente(linha.identificador)
                            Task { await Sincronizacao(repositorio: Repositorio(contexto: contexto), sessao: sessao).enviarPendentes() }
                        }.disabled(trabalhando)
                        if linha.ultimoErro != nil || linha.versaoBase == nil {
                            Button("Arquivar alteração e usar versão do servidor") { confirmar = linha.identificador }
                                .disabled(trabalhando || sessao.emDemonstracao)
                        }
                    }
                }
                ForEach(anexos.filter { !$0.enviado }, id: \.identificador) { anexo in
                    Text("Foto aguardando envio: \(anexo.ultimoErro ?? "tentativa automática em andamento")").font(.caption)
                }
            }
            .navigationTitle("Sincronização")
            .confirmationDialog("A alteração e as demais pendências deste registro ficarão arquivadas neste aparelho. O aplicativo carregará a versão atual do servidor.", isPresented: Binding(get: { confirmar != nil }, set: { if !$0 { confirmar = nil } }), titleVisibility: .visible) {
                Button("Arquivar e carregar versão atual") {
                    guard let id = confirmar else { return }
                    confirmar = nil; trabalhando = true
                    Task {
                        defer { trabalhando = false }
                        do { try await revisao.arquivarERecarregar(id) } catch { erro = error.localizedDescription }
                    }
                }
                Button("Manter minha alteração", role: .cancel) { confirmar = nil }
            }
            .alert("Sincronização", isPresented: Binding(get: { erro != nil }, set: { if !$0 { erro = nil } })) {
                Button("Entendi", role: .cancel) { erro = nil }
            } message: { Text(erro ?? "") }
        }
    }
}
