import SwiftData
import SwiftUI
import SaniflowKit

/// Nova etiqueta.
///
/// A tela mais usada do produto. Escolher o produto, confirmar a conservação e
/// imprimir — três toques, com a validade recalculada a cada mudança e visível
/// antes de qualquer confirmação. A cozinha precisa ver o prazo antes de gastar
/// quarenta etiquetas com ele.
struct TelaNovaEtiqueta: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(Rota.self) private var rota

    @State private var produtos: [Produto] = []
    @State private var produtoEscolhido: Produto?
    @State private var conservacao: Conservacao = .congelado
    @State private var manipuladoEm = Date.now
    @State private var quantidade = 12
    @State private var validade: ValidadeCalculada?
    @State private var impressora: ImpressoraLocal?
    @State private var erro: String?
    @State private var mostrandoImpressoras = false

    private var repositorio: Repositorio { Repositorio(contexto: contexto) }

    private var podeImprimir: Bool {
        produtoEscolhido != nil && validade != nil && quantidade > 0 && impressora != nil
    }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Nova etiqueta",
                subtitulo: "Validade calculada pela regra do produto"
            )

            ScrollView {
                LazyVStack(spacing: 0, pinnedViews: []) {
                    secaoDeProdutos
                    secaoDeConservacao
                    secaoDeValidade
                    secaoDeQuantidade
                    secaoDeImpressao
                }
            }
        }
        .background(cores.papel)
        .navigationBarHidden(true)
        .navigationDestination(isPresented: $mostrandoImpressoras) { TelaImpressoras() }
        .task { carregar() }
        .onChange(of: conservacao) { _, _ in recalcular() }
        .onChange(of: produtoEscolhido?.id) { _, _ in recalcular() }
    }

    // MARK: Seções

    private var secaoDeProdutos: some View {
        Group {
            HStack {
                RotuloMono("Produto")
                Spacer()
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.vertical, Medidas.espaco)

            ForEach(produtos) { produto in
                Button { escolher(produto) } label: {
                    LinhaDeLista(
                        titulo: produto.nome,
                        detalhe: produto.categoria,
                        marcador: produto.id == produtoEscolhido?.id ? cores.acento : nil
                    ) {
                        if produto.id == produtoEscolhido?.id {
                            Selo(texto: "escolhido", tom: .ok)
                        }
                    }
                }
                .buttonStyle(.plain)
                Regua()
            }
        }
    }

    private var secaoDeConservacao: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            RotuloMono("Conservação")
            HStack(spacing: Medidas.espacoCurto) {
                ForEach(Conservacao.principais, id: \.self) { opcao in
                    BotaoDeEscolha(
                        texto: opcao.rotulo,
                        escolhido: conservacao == opcao,
                        habilitado: produtoEscolhido?.conservacoesDisponiveis.contains(opcao) ?? true
                    ) { conservacao = opcao }
                }
            }
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.top, Medidas.espaco)
    }

    @ViewBuilder
    private var secaoDeValidade: some View {
        VStack(alignment: .leading, spacing: 0) {
            CampoDeLeitura(rotulo: "Manipulação", valor: FormatoBr.curto(manipuladoEm), mono: true)
            Regua()
            CampoDeLeitura(
                rotulo: "Validade",
                valor: validade.map { FormatoBr.data($0.venceEm) } ?? "—",
                mono: true,
                corDoValor: cores.acento
            )

            if let validade {
                Text(
                    "Regra aplicada: \(validade.regraAplicada.rotulo)"
                        + (validade.regraAplicada.normaReferencia.map { " · \($0)" } ?? "")
                )
                .font(Tipografia.monoMiudo)
                .foregroundStyle(cores.tinta3)

                if validade.regraSugerida {
                    /*
                     Aviso de regra não confirmada.

                     Quando o produto não tem regra cadastrada, o sistema usa a
                     sugestão de implantação. Isso precisa estar visível na hora de
                     imprimir: uma etiqueta com prazo que ninguém habilitado revisou
                     não é registro de conformidade, é chute com aparência de
                     registro.
                     */
                    Text(
                        "Prazo sugerido pelo sistema. Este produto ainda não tem regra confirmada "
                            + "pelo responsável técnico — revise antes de usar em produção."
                    )
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.atencao)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(cores.atencaoFundo, in: RoundedRectangle(cornerRadius: Medidas.raio2))
                    .padding(.top, Medidas.espacoCurto)
                }
            }
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.top, Medidas.espacoLongo)
    }

    private var secaoDeQuantidade: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            RotuloMono("Quantidade")
            HStack(spacing: Medidas.espacoCurto) {
                ForEach([1, 6, 12, 24, 40], id: \.self) { opcao in
                    BotaoDeEscolha(texto: "\(opcao)", escolhido: quantidade == opcao) {
                        quantidade = opcao
                    }
                }
            }
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.top, Medidas.espacoLongo)
    }

    private var secaoDeImpressao: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            Text(impressora.map { "\($0.nome) conectada" } ?? "Nenhuma impressora pareada")
                .font(Tipografia.miudo)
                .foregroundStyle(impressora != nil ? cores.acento : cores.atencao)

            if let erro {
                Text(erro).font(Tipografia.miudo).foregroundStyle(cores.critico)
            }

            BotaoPrimario(texto: "Imprimir \(quantidade) etiquetas", habilitado: podeImprimir) {
                etiquetarEImprimir()
            }
            BotaoSecundario(texto: "Impressoras") { mostrandoImpressoras = true }
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.vertical, Medidas.espacoLongo)
    }

    // MARK: Ações

    private func carregar() {
        guard let unidade = sessao.unidadeAtual else { return }
        produtos = repositorio.produtos(daUnidade: unidade)
        impressora = repositorio.impressoraPadrao()
        if produtoEscolhido == nil, let primeiro = produtos.first { escolher(primeiro) }
    }

    private func escolher(_ produto: Produto) {
        produtoEscolhido = produto
        conservacao = produto.conservacoesDisponiveis.first ?? .congelado
        recalcular()
    }

    private func recalcular() {
        guard let produto = produtoEscolhido else { return }
        manipuladoEm = .now
        validade = repositorio.previsaoDeValidade(
            produtoId: produto.id, conservacao: conservacao, manipuladoEm: manipuladoEm
        )
    }

    /// Cria o lote e enfileira a impressão.
    ///
    /// O lote nasce antes de a impressora receber qualquer byte. Se a impressão
    /// falhar, o produto continua registrado e rastreável, e a etiqueta pode ser
    /// reimpressa — o inverso, imprimir sem registrar, produz etiqueta que não
    /// existe no sistema.
    private func etiquetarEImprimir() {
        guard let unidade = sessao.unidadeAtual,
              let produto = produtoEscolhido,
              let impressora
        else {
            erro = "Nenhuma impressora pareada. Configure em Impressoras."
            return
        }

        let repositorio = self.repositorio
        guard let resultado = repositorio.etiquetar(
            unidadeId: unidade,
            nomeDaUnidade: sessao.nomeDaUnidadeAtual,
            produto: produto,
            conservacao: conservacao,
            manipuladoEm: manipuladoEm,
            quantidade: Double(quantidade),
            autoria: sessao.autoria()
        ) else {
            erro = "Não foi possível gerar o código do lote."
            return
        }

        let fila = FilaDeImpressao(repositorio: repositorio)
        let enfileirado = fila.enfileirar(
            unidadeId: unidade,
            nome: "Etiquetagem · \(produto.nome)",
            impressora: impressora,
            pedidos: [
                .init(loteId: resultado.lote.id, etiqueta: resultado.etiqueta, copias: quantidade)
            ]
        )

        switch enfileirado {
        case let .success(trabalho):
            erro = nil
            rota.pilha = [.impressao(trabalho.id)]

            Task { @MainActor in
                guard let canal = fila.canal(para: impressora) else { return }
                await fila.executar(
                    trabalhoId: trabalho.id,
                    canal: canal,
                    modelo: impressora.dominio,
                    nomeDaUnidade: sessao.nomeDaUnidadeAtual,
                    autoria: sessao.autoria()
                )
            }
        case let .failure(falha):
            erro = falha.localizedDescription
        }
    }
}
