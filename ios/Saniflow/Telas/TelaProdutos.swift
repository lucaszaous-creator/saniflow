import SwiftUI
import SaniflowKit

/// Produtos da unidade.
///
/// Espelha `TelaProdutos.kt`. É o catálogo que alimenta a tela de nova etiqueta:
/// só existe etiqueta de produto cadastrado, porque é o cadastro que carrega a
/// regra de validade.
///
/// A criação fica aqui e não só no painel web porque o caso real é descobrir no
/// meio da produção que vai etiquetar algo que ninguém cadastrou — e mandar a
/// cozinha abrir um computador que ela não tem é como o manipulado acaba
/// etiquetado à mão.
struct TelaProdutos: View {
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(\.modelContext) private var contexto

    @State private var produtos: [Produto] = []
    @State private var emEdicao: ProdutoEmEdicao?
    @State private var categoria = TelaProdutos.todas

    static let todas = "Todas"

    private var categorias: [String] {
        CategoriasDeProduto.sugeridas(produtos.compactMap(\.categoria))
            .filter { c in produtos.contains { $0.categoria?.trimmingCharacters(in: .whitespaces) == c } }
    }
    /// Categoria que ficou sem produto volta para "Todas".
    private var categoriaEfetiva: String { categorias.contains(categoria) ? categoria : Self.todas }
    private var visiveis: [Produto] {
        categoriaEfetiva == Self.todas ? produtos
            : produtos.filter { $0.categoria?.trimmingCharacters(in: .whitespaces) == categoriaEfetiva }
    }

    private var podeEditar: Bool { sessao.perfil.cadastraProduto }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(titulo: "Produtos", subtitulo: "Catálogo e regras de validade da produção") {
                if podeEditar {
                    Button("Novo") { emEdicao = novoRascunho() }
                        .font(Tipografia.botao)
                        .foregroundStyle(cores.acento)
                }
            }

            if produtos.isEmpty {
                EstadoVazio(
                    titulo: "Nenhum produto cadastrado",
                    detalhe: podeEditar
                        ? "Cadastre o primeiro produto para registrar lotes de produção. O cadastro define a regra de validade."
                        : "O acesso do cliente só consulta o cadastro de produtos."
                ) {
                    if podeEditar {
                        BotaoPrimario(texto: "Novo produto") { emEdicao = novoRascunho() }
                            .padding(.horizontal, Medidas.margem)
                    }
                }
                Spacer()
            } else {
                if categorias.count > 0 {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: Medidas.espacoCurto) {
                            ForEach([Self.todas] + categorias, id: \.self) { opcao in
                                ChipDeCategoria(texto: opcao, escolhido: opcao == categoriaEfetiva) { categoria = opcao }
                            }
                        }
                        .padding(.horizontal, Medidas.margem)
                        .padding(.vertical, Medidas.espacoCurto)
                    }
                }
                List(visiveis) { produto in
                    Button {
                        guard podeEditar else { return }
                        emEdicao = ProdutoEmEdicao(rascunho: .de(produto))
                    } label: {
                        LinhaDeLista(
                            titulo: produto.nome,
                            detalhe: Repositorio.descrever(produto)
                        ) {
                            Selo(texto: "\(produto.conservacoesDisponiveis.count) regras")
                        }
                    }
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(cores.papel)
                }
                .listStyle(.plain)
            }
        }
        .background(cores.papel)
        .task { recarregar() }
        .sheet(item: $emEdicao) { edicao in
            TelaProduto(rascunho: edicao.rascunho, categoriasExistentes: produtos.compactMap(\.categoria)) { recarregar() }
        }
    }

    private func novoRascunho() -> ProdutoEmEdicao? {
        sessao.unidadeAtual.map { ProdutoEmEdicao(rascunho: .novo(unidadeId: $0)) }
    }

    private func recarregar() {
        guard let unidade = sessao.unidadeAtual else { return }
        produtos = Repositorio(contexto: contexto).produtos(daUnidade: unidade)
    }
}

/// Invólucro para a folha modal.
///
/// `RascunhoDeProduto` não é `Identifiable` — e não deve ser: o `id` dele é nulo
/// enquanto o produto não existe, e `Identifiable` pede um identificador que
/// sempre existe. O invólucro carrega um identificador da apresentação, que é
/// coisa da interface e não do domínio.
private struct ProdutoEmEdicao: Identifiable {
    let id = UUID()
    let rascunho: RascunhoDeProduto
}

/// Criação e edição de produto.
///
/// A tela inteira é sobre uma coisa: o prazo. Nome e categoria são
/// identificação; a regra de validade é o que sai impresso e o que a
/// fiscalização lê.
///
/// Cada conservação ligada abre o próprio prazo, e o erro aparece colado na
/// linha daquela conservação — não numa faixa no topo, que obrigaria a pessoa a
/// descobrir qual das três linhas o aplicativo não aceitou.
struct TelaProduto: View {
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(\.modelContext) private var contexto
    @Environment(\.dismiss) private var fechar

    @State var rascunho: RascunhoDeProduto
    /// As categorias que a unidade já usa, para os chips depois das de partida.
    var categoriasExistentes: [String] = []
    let aoSalvar: () -> Void

    @State private var erros: [ErroDeProduto] = []
    @State private var recusado: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Medidas.espaco) {
                    CampoDeFormulario(
                        rotulo: "Nome do produto",
                        valor: $rascunho.nome,
                        dica: "Purê de batata rústico",
                        erro: erroGeral(contendo: "nome"),
                        apoio: "Como deve aparecer na etiqueta."
                    )
                    .onChange(of: rascunho.nome) { erros = [] }

                    Text("Categoria")
                        .font(Tipografia.rotulo)
                        .foregroundStyle(cores.tinta2)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: Medidas.espacoCurto) {
                            ForEach(CategoriasDeProduto.sugeridas(categoriasExistentes), id: \.self) { opcao in
                                ChipDeCategoria(
                                    texto: opcao,
                                    escolhido: rascunho.categoria.trimmingCharacters(in: .whitespaces) == opcao
                                ) { rascunho.categoria = opcao }
                            }
                        }
                    }
                    CampoDeFormulario(
                        rotulo: "Ou uma categoria nova",
                        valor: $rascunho.categoria,
                        dica: "Saladas",
                        apoio: "Serve para achar o produto na hora de etiquetar."
                    )

                    Regua().padding(.vertical, Medidas.espacoCurto)

                    Text("Prazo por forma de conservação")
                        .font(Tipografia.cabecalhoDeLinha)
                        .foregroundStyle(cores.tinta)

                    Text(
                        "O aplicativo sugere um valor de partida. Quem responde tecnicamente "
                            + "pela unidade confere antes de salvar — a sugestão não é opinião técnica."
                    )
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.tinta3)

                    if let erro = erroGeral(contendo: "conservação") {
                        Text(erro).font(Tipografia.miudo).foregroundStyle(cores.critico)
                    }

                    ForEach(Conservacao.principais, id: \.self) { conservacao in
                        BlocoDeConservacao(
                            conservacao: conservacao,
                            regra: vinculo(para: conservacao),
                            ligada: rascunho.regras[conservacao] != nil,
                            erro: erros.first { $0.conservacao == conservacao }?.mensagem,
                            aoLigar: { ligada in
                                rascunho = rascunho.com(conservacao, ligada: ligada)
                                erros = []
                            }
                        )
                    }

                    if let recusado {
                        Text(recusado).font(Tipografia.corpoMenor).foregroundStyle(cores.critico)
                    }

                    BotaoPrimario(texto: "Salvar produto") { salvar() }
                        .padding(.top, Medidas.espacoCurto)
                    if !rascunho.edicao {
                        BotaoSecundario(texto: "Salvar e cadastrar outro") { salvar(cadastrarOutro: true) }
                    }
                }
                .padding(Medidas.margem)
                .larguraDeLeitura()
            }
            .background(cores.papel)
            .navigationTitle(rascunho.edicao ? "Editar produto" : "Novo produto")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { fechar() }
                }
            }
        }
    }

    private func erroGeral(contendo trecho: String) -> String? {
        erros.first { $0.conservacao == nil && $0.mensagem.localizedCaseInsensitiveContains(trecho) }?
            .mensagem
    }

    /// Vínculo de leitura e escrita para o prazo de uma conservação.
    ///
    /// O rascunho é um valor, e o campo precisa de `Binding`. Escrever no vínculo
    /// reconstrói o rascunho pela mesma função que o Android usa, em vez de
    /// alterar o dicionário direto — assim ligar e desligar a conservação se
    /// comporta igual nos dois aplicativos.
    private func vinculo(para conservacao: Conservacao) -> Binding<RascunhoDeRegra> {
        Binding(
            get: { rascunho.regras[conservacao] ?? .sugerida(para: conservacao) },
            set: { nova in
                rascunho = rascunho.com(conservacao, regra: nova)
                erros = []
            }
        )
    }

    private func salvar(cadastrarOutro: Bool = false) {
        let locais = ValidacaoDeProduto.validar(rascunho)
        guard locais.isEmpty else {
            erros = locais
            return
        }
        recusado = nil

        let resultado = Repositorio(contexto: contexto).salvarProduto(
            rascunho,
            autoria: sessao.autoria(),
            perfil: sessao.perfil
        )

        switch resultado {
        case .salvo:
            aoSalvar()
            if cadastrarOutro {
                // Mesma unidade e mesma categoria: a cozinha cadastra em série o que produz junto.
                let categoria = rascunho.categoria
                rascunho = .novo(unidadeId: rascunho.unidadeId)
                rascunho.categoria = categoria
                erros = []
            } else {
                fechar()
            }
        case .semPermissao:
            recusado = "Sua conta não cadastra produtos nesta unidade. Peça à responsável técnica para liberar Validades."
        case let .invalido(mensagens):
            recusado = mensagens.joined(separator: " ")
        }
    }
}

private struct BlocoDeConservacao: View {
    @Environment(\.cores) private var cores
    let conservacao: Conservacao
    @Binding var regra: RascunhoDeRegra
    let ligada: Bool
    let erro: String?
    let aoLigar: (Bool) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Medidas.espaco) {
            Toggle(isOn: Binding(get: { ligada }, set: aoLigar)) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(conservacao.rotulo)
                        .font(Tipografia.cabecalhoDeLinha)
                        .foregroundStyle(cores.tinta)
                    Text(conservacao.descricaoEtiqueta)
                        .font(Tipografia.miudo)
                        .foregroundStyle(cores.tinta3)
                }
            }
            .tint(cores.acento)

            if ligada {
                HStack(alignment: .top, spacing: Medidas.espacoCurto) {
                    CampoDeFormulario(
                        rotulo: "Prazo",
                        valor: Binding(
                            get: { regra.quantidade },
                            set: { regra.quantidade = $0.filter(\.isNumber) }
                        ),
                        dica: "5",
                        erro: erro,
                        teclado: .numberPad
                    )

                    VStack(alignment: .leading, spacing: 6) {
                        Text("Unidade").font(Tipografia.miudo).foregroundStyle(cores.tinta3)
                        // Dois botões e não um menu: são só duas opções, e trocar
                        // a unidade é justamente o erro que o teto de prazo do
                        // núcleo tenta pegar. Visível o tempo todo custa menos que
                        // a mensagem de erro depois.
                        HStack(spacing: 4) {
                            ForEach(UnidadeDePrazo.allCases, id: \.self) { unidade in
                                BotaoDeEscolha(
                                    texto: unidade.rotulo,
                                    escolhido: regra.unidade == unidade
                                ) { regra.unidade = unidade }
                            }
                        }
                    }
                }
            }
        }
        .padding(Medidas.espaco)
        .background(ligada ? cores.acentoFundo : cores.papel2)
        .clipShape(RoundedRectangle(cornerRadius: Medidas.raio2))
    }
}

/// Chip de categoria: rola na horizontal, porque as categorias não cabem num seletor fixo.
struct ChipDeCategoria: View {
    @Environment(\.cores) private var cores
    let texto: String
    let escolhido: Bool
    let aoTocar: () -> Void

    var body: some View {
        Button(action: aoTocar) {
            Text(texto)
                .font(Tipografia.rotulo)
                .foregroundStyle(escolhido ? Color.white : cores.tinta)
                .padding(.horizontal, 14)
                .frame(minHeight: 44)
                .background(escolhido ? cores.acento : cores.papel, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                        .stroke(escolhido ? cores.acento : cores.linhaForte, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(escolhido ? .isSelected : [])
    }
}
