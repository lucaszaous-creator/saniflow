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
    @State private var previa: EtiquetaDeManipulado?
    @State private var preparandoFaixa = false

    private var repositorio: Repositorio { Repositorio(contexto: contexto, sessao: sessao) }
    private var calendarioDaUnidade: Calendar {
        sessao.unidadeAtual.map { repositorio.calendarioDoLote($0, instante: manipuladoEm) } ?? ReservadorDeFaixas.calendario("America/Sao_Paulo")
    }

    private var podeImprimir: Bool {
        !preparandoFaixa && produtoEscolhido != nil && validade != nil && quantidade > 0 && impressora != nil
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
        // `item:` e não `isPresented:`: a prévia só existe quando há rascunho
        // completo. Com um booleano, um rascunho incompleto empilharia uma tela
        // em branco em vez de simplesmente não abrir.
        .navigationDestination(item: $previa) { etiqueta in
            TelaPreviaDaEtiqueta(
                etiqueta: etiqueta,
                quantidade: quantidade,
                impressora: impressora
            ) {
                previa = nil
                etiquetarEImprimir()
            }
        }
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
            // `.sc-seg` do site: trilho em papel3 e escolhido em papel branco.
            // `BotaoDeEscolha` pesa como ação, e isto é escolha de leitura — o
            // Android já desenhava assim.
            SeletorDeOpcoes(
                opcoes: Conservacao.principais,
                escolhida: conservacao,
                rotulo: { $0.rotulo },
                habilitada: { produtoEscolhido?.conservacoesDisponiveis.contains($0) ?? true }
            ) { conservacao = $0 }
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.top, Medidas.espaco)
    }

    @ViewBuilder
    private var secaoDeValidade: some View {
        VStack(alignment: .leading, spacing: 0) {
            CampoDeLeitura(rotulo: "Manipulação", valor: FormatoBr.curto(manipuladoEm, calendario: calendarioDaUnidade), mono: true)
            Regua()
            CampoDeLeitura(
                rotulo: "Validade",
                valor: validade.map { FormatoBr.data($0.venceEm, calendario: calendarioDaUnidade) } ?? "—",
                mono: true,
                corDoValor: cores.acento
            )

            if let validade {
                Text(
                    "Regra aplicada: \(validade.regraAplicada?.rotulo ?? "Origem indisponível")"
                        + (validade.regraAplicada?.normaReferencia.map { " · \($0)" } ?? "")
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
            // O valor que vai para a etiqueta fica escrito, e não só implícito no
            // atalho aceso — é o que o Android já mostrava.
            CampoDeLeitura(rotulo: "Quantidade", valor: "\(quantidade) un.", mono: true)
            // Atalhos de quantidade: a cozinha porciona em cuba de 6, 12 ou 40, e
            // digitar o número a cada lote é o que faz alguém imprimir 4 quando
            // queria 40.
            SeletorDeOpcoes(
                opcoes: [1, 6, 12, 24, 40],
                escolhida: quantidade,
                rotulo: { String($0) }
            ) { quantidade = $0 }
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.top, Medidas.espacoLongo)
    }

    private var secaoDeImpressao: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            Nota(
                texto: impressora.map { "\($0.nome) conectada" } ?? "Nenhuma impressora pareada",
                tom: impressora != nil ? .ok : .atencao
            )

            if let erro {
                Text(erro).font(Tipografia.miudo).foregroundStyle(cores.critico)
            }

            // A prévia entra ANTES de `etiquetarEImprimir`: é o botão dela que
            // cria o lote. Assim a pessoa confere o prazo e o responsável antes
            // de gastar quarenta etiquetas, e o lote continua nascendo antes de a
            // impressora receber byte.
            BotaoPrimario(
                texto: TextosDaEtiqueta.botaoImprimir(quantidade: quantidade),
                habilitado: podeImprimir
            ) {
                previa = etiquetaDaPrevia()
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

    /// A etiqueta do rascunho, para a prévia — sem criar lote.
    ///
    /// O código e o QR ficam vazios de propósito: os dois nascem em `etiquetar`,
    /// e reservar a sequência só para exibi-la obrigaria a devolvê-la quando a
    /// pessoa desistisse. `ConferenciaDeEtiqueta.faltasAntesDoLote` sabe disso e
    /// não cobra o que ainda não existe.
    private func etiquetaDaPrevia() -> EtiquetaDeManipulado? {
        guard let unidadeId = sessao.unidadeAtual,
              let produto = produtoEscolhido,
              let validade
        else { return nil }

        return EtiquetaDeManipulado(
            // Sem lote ainda: o registro nasce no botão da prévia.
            loteId: Id(""),
            nomeDaUnidade: sessao.nomeDaUnidadeAtual,
            nomeDoProduto: produto.nome,
            manipuladoEm: manipuladoEm,
            venceEm: validade.venceEm,
            conservacao: conservacao,
            codigoDoLote: "",
            responsavel: sessao.autoria().rotuloEtiqueta,
            // A norma estadual vem da unidade, e não do padrão do modelo.
            normas: NormasDaEtiqueta.para(uf: repositorio.unidade(unidadeId)?.uf),
            quantidade: "\(quantidade) un.",
            urlDoQr: "", timeZone: calendarioDaUnidade.timeZone.identifier
        )
    }

    /// Cria o lote e enfileira a impressão.
    ///
    /// O lote nasce antes de a impressora receber qualquer byte. Se a impressão
    /// falhar, o produto continua registrado e rastreável, e a etiqueta pode ser
    /// reimpressa — o inverso, imprimir sem registrar, produz etiqueta que não
    /// existe no sistema.
    private func etiquetarEImprimir() {
        guard !preparandoFaixa else { return }
        guard let unidade = sessao.unidadeAtual,
              let produto = produtoEscolhido,
              let impressora
        else {
            erro = "Nenhuma impressora pareada. Configure em Impressoras."
            return
        }

        let repositorio = self.repositorio
        preparandoFaixa = true
        let dataDoLote = manipuladoEm, conservacaoDoLote = conservacao, quantidadeDoLote = quantidade
        let autoria = sessao.autoria(), nomeDaUnidade = sessao.nomeDaUnidadeAtual
        Task { @MainActor in
        defer { preparandoFaixa = false }
        do { try await repositorio.prepararFaixa(unidade: unidade, data: dataDoLote, sessao: sessao) }
        catch { erro = error.localizedDescription; return }
        guard let resultado = repositorio.etiquetar(
            unidadeId: unidade,
            nomeDaUnidade: nomeDaUnidade,
            produto: produto,
            conservacao: conservacaoDoLote,
            manipuladoEm: dataDoLote,
            quantidade: Double(quantidadeDoLote),
            autoria: autoria
        ) else {
            erro = "Conecte-se para reservar códigos de lote. Confira também o acesso e o limite de 999 códigos deste dia."
            return
        }

        let fila = FilaDeImpressao(repositorio: repositorio)
        let enfileirado = fila.enfileirar(
            unidadeId: unidade,
            nome: "Etiquetagem · \(produto.nome)",
            impressora: impressora,
            pedidos: [
                .init(loteId: resultado.lote.id, etiqueta: resultado.etiqueta, copias: quantidadeDoLote)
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
}
