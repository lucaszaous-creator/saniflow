import SwiftData
import SwiftUI
import SaniflowKit

/// Produção registrada localmente, com código reservado e validade por produto.
/// O registro de lote funciona sem impressora e segue a fila normal de sync.
struct TelaNovoLote: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(Rota.self) private var rota

    @State private var produtos: [Produto] = []
    @State private var produtoEscolhido: Produto?
    @State private var conservacao: Conservacao = .congelado
    @State private var manipuladoEm = Date.now
    @State private var quantidade = 12
    @State private var nomeDoLocal = ""
    @State private var validade: ValidadeCalculada?
    @State private var erro: String?
    @State private var salvando = false

    private var repositorio: Repositorio { Repositorio(contexto: contexto, sessao: sessao) }
    private var calendarioDaUnidade: Calendar {
        sessao.unidadeAtual.map { repositorio.calendarioDoLote($0, instante: manipuladoEm) }
            ?? ReservadorDeFaixas.calendario("America/Sao_Paulo")
    }
    private var podeRegistrar: Bool {
        !salvando && !sessao.perfil.somenteLeitura && produtoEscolhido != nil && validade != nil && quantidade > 0
    }
    private var conservacoes: [Conservacao] {
        let cadastradas = produtoEscolhido?.conservacoesDisponiveis ?? []
        return cadastradas.isEmpty ? Conservacao.principais : cadastradas
    }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(titulo: "Produção", subtitulo: "Registre o lote e acompanhe sua validade")
            ScrollView {
                Cartao {
                    VStack(alignment: .leading, spacing: Medidas.espaco) {
                        if sessao.perfil.somenteLeitura {
                            Nota(texto: "Seu perfil consulta os lotes. O registro de produção é feito pela equipe da unidade.", tom: .info)
                        }
                        if produtos.isEmpty {
                            EstadoVazio(titulo: "Cadastre um produto", detalhe: "O produto define a regra de validade do lote.")
                            NavigationLink("Abrir produtos") { TelaProdutos() }
                        } else {
                            Picker("Produto", selection: Binding(
                                get: { produtoEscolhido?.id },
                                set: { id in escolher(produtos.first { $0.id == id }) }
                            )) {
                                ForEach(produtos) { produto in
                                    Text(produto.nome).tag(Optional(produto.id))
                                }
                            }
                            .pickerStyle(.menu)
                            .disabled(salvando)

                            RotuloMono("Conservação")
                            SeletorDeOpcoes(
                                opcoes: conservacoes,
                                escolhida: conservacao,
                                rotulo: { $0.rotulo }
                            ) { conservacao = $0 }
                            .disabled(salvando)

                            CampoDeLeitura(rotulo: "Manipulação", valor: FormatoBr.curto(manipuladoEm, calendario: calendarioDaUnidade), mono: true)
                            CampoDeLeitura(rotulo: "Validade", valor: validade.map {
                                FormatoBr.curto($0.venceEm, calendario: calendarioDaUnidade)
                            } ?? "—", mono: true, corDoValor: cores.acento)
                            if let validade {
                                Text("Regra: \(validade.regraAplicada?.rotulo ?? "Origem indisponível")")
                                    .font(Tipografia.miudo).foregroundStyle(cores.tinta3)
                                if validade.regraSugerida {
                                    Nota(texto: "Prazo sugerido. Revise a regra com o responsável técnico antes de usar em produção.", tom: .atencao)
                                }
                            }

                            Stepper("Quantidade: \(quantidade) un.", value: $quantidade, in: 1...9999)
                                .disabled(salvando)
                            CampoDeFormulario(rotulo: "Local de armazenamento", valor: $nomeDoLocal,
                                dica: "Ex.: Câmara 1 · prateleira 2", habilitado: !salvando)
                            CampoDeLeitura(rotulo: "Responsável", valor: sessao.nome)

                            if let erro {
                                Text(erro).font(Tipografia.corpoMenor).foregroundStyle(cores.critico)
                            }
                            BotaoPrimario(texto: salvando ? "Registrando…" : "Registrar lote", habilitado: podeRegistrar) {
                                Task { await registrar() }
                            }
                            .accessibilityIdentifier("production.save")
                            Text("O lote fica no aparelho e é sincronizado com a unidade. A reserva inicial de códigos exige conexão.")
                                .font(Tipografia.miudo).foregroundStyle(cores.tinta3)
                        }
                    }
                }
                .padding(.horizontal, Medidas.margem)
                .padding(.top, Medidas.espacoCurto)
                .padding(.bottom, Medidas.espacoLongo)
            }
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
        .onChange(of: conservacao) { recalcular() }
        .onChange(of: sessao.ultimaSincronizacao) { carregar() }
    }

    private func carregar() {
        guard let unidade = sessao.unidadeAtual else { return }
        produtos = repositorio.produtos(daUnidade: unidade)
        escolher(produtos.first { $0.id == produtoEscolhido?.id } ?? produtos.first)
    }

    private func escolher(_ produto: Produto?) {
        produtoEscolhido = produto
        if !conservacoes.contains(conservacao) {
            conservacao = conservacoes.first ?? .congelado
        }
        recalcular()
    }

    private func recalcular() {
        erro = nil
        guard let produto = produtoEscolhido else { validade = nil; return }
        manipuladoEm = .now
        validade = repositorio.previsaoDeValidade(produtoId: produto.id, conservacao: conservacao, manipuladoEm: manipuladoEm)
    }

    @MainActor
    private func registrar() async {
        guard podeRegistrar, let unidade = sessao.unidadeAtual, let produto = produtoEscolhido else { return }
        salvando = true
        defer { salvando = false }
        erro = nil
        let repositorio = self.repositorio
        let autor = sessao.autoria(), nomeDaUnidade = sessao.nomeDaUnidadeAtual
        let data = Date.now, conservacaoDoLote = conservacao, quantidadeDoLote = quantidade
        let local = nomeDoLocal.trimmingCharacters(in: .whitespacesAndNewlines)
        do { try await repositorio.prepararFaixa(unidade: unidade, data: data, sessao: sessao) }
        catch { erro = error.localizedDescription; return }
        guard sessao.unidadeAtual == unidade, sessao.profissionalId == autor.profissionalId else {
            erro = "A conta ou a unidade mudou. Tente novamente."; return
        }
        guard let resultado = repositorio.etiquetar(unidadeId: unidade, nomeDaUnidade: nomeDaUnidade,
            produto: produto, conservacao: conservacaoDoLote, manipuladoEm: data,
            quantidade: Double(quantidadeDoLote), nomeDoLocal: local.isEmpty ? nil : local, autoria: autor) else {
            erro = "Não foi possível registrar. Confira seu acesso e a reserva de códigos do dia."; return
        }
        rota.aba = .validades
        rota.pilha = [.rastreio(resultado.lote.id)]
        await Sincronizacao(repositorio: repositorio, sessao: sessao).enviarPendentes()
    }
}
