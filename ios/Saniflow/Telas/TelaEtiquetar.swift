import SwiftData
import SwiftUI
import UIKit
import SaniflowKit

/// Etiquetar (proposta aprovada em 04/11/2026): do produto à etiqueta, uma ou muitas.
///
/// Espelha `TelaEtiquetar.kt` e a área Etiquetar do portal. Toque no produto
/// para pô-lo na lista e use o −/+ para quantas etiquetas; na revisão, a
/// validade vem da regra de cada produto, e um botão só registra um lote por
/// produto (a quantidade do lote é o número de etiquetas) e gera um PDF com
/// todas, que sai pelo AirPrint ou vai para o aplicativo da impressora.
struct TelaEtiquetar: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(\.dynamicTypeSize) private var tamanhoDoTexto

    static let maisUsados = "Mais usados"
    static let todas = "Todas"
    static let maximoPorProduto = 200

    private struct Escolha: Equatable {
        var quantidade: Int
        var conservacao: Conservacao
    }

    @State private var produtos: [Produto] = []
    @State private var usos: [Id: Int] = [:]
    @State private var escolhas: [Id: Escolha] = [:]
    /// A ordem em que a pessoa pôs os produtos na lista.
    @State private var ordem: [Id] = []
    @State private var busca = ""
    @State private var filtro = TelaEtiquetar.maisUsados
    @State private var revisando = false
    @State private var formato = EtiquetasEmPdf.Formato.de60x40
    @State private var enviando = false
    @State private var aviso: String?
    @State private var erro: String?
    @State private var pdfGerado: URL?
    @State private var impressora: ImpressoraLocal?
    @State private var meio = MeioDeImpressao.pdf
    @State private var trabalhoParaImprimir: Id?

    private var repositorio: Repositorio { Repositorio(contexto: contexto, sessao: sessao) }
    private var total: Int { escolhas.values.reduce(0) { $0 + $1.quantidade } }

    /// Conservações de produção com regra no cadastro; o descongelamento sai do lote congelado.
    static func conservacoes(de produto: Produto) -> [Conservacao] {
        produto.conservacoesDisponiveis.filter { $0 != .descongelamento }
    }

    private var categorias: [String] {
        CategoriasDeProduto.sugeridas(produtos.compactMap(\.categoria))
            .filter { categoria in produtos.contains { $0.categoria?.trimmingCharacters(in: .whitespaces) == categoria } }
    }

    /// Categoria que ficou sem produto volta para "Mais usados", em vez de deixar a grade vazia sem chip marcado.
    private var filtroEfetivo: String {
        [Self.maisUsados, Self.todas].contains(filtro) || categorias.contains(filtro) ? filtro : Self.maisUsados
    }

    private var visiveis: [Produto] {
        let termo = busca.trimmingCharacters(in: .whitespaces)
        if !termo.isEmpty {
            return produtos.filter {
                $0.nome.localizedCaseInsensitiveContains(termo) || ($0.categoria ?? "").localizedCaseInsensitiveContains(termo)
            }.sorted { $0.nome < $1.nome }
        }
        switch filtroEfetivo {
        case Self.maisUsados where !usos.isEmpty:
            return produtos.filter { (usos[$0.id] ?? 0) > 0 }.sorted { (usos[$0.id] ?? 0) > (usos[$1.id] ?? 0) }
        case Self.maisUsados, Self.todas:
            return produtos.sorted { $0.nome < $1.nome }
        default:
            return produtos.filter { $0.categoria?.trimmingCharacters(in: .whitespaces) == filtroEfetivo }.sorted { $0.nome < $1.nome }
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: revisando ? "Revisar e imprimir" : "Etiquetar",
                subtitulo: revisando ? "A validade sai da regra de cada produto" : "Escolha o que foi produzido"
            ) {
                if revisando {
                    Button("Voltar") { revisando = false }
                        .font(Tipografia.botao)
                        .foregroundStyle(cores.acento)
                        .disabled(enviando)
                }
            }
            if produtos.isEmpty {
                vazio
            } else if revisando {
                revisao
            } else {
                catalogo
            }
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .navigationDestination(item: $trabalhoParaImprimir) { TelaFilaDeImpressao(trabalhoId: $0) }
        .task { carregar() }
        .onChange(of: sessao.unidadeAtual) { escolhas = [:]; ordem = []; revisando = false; carregar() }
        .onChange(of: sessao.ultimaSincronizacao) { carregar() }
    }

    // MARK: Telas

    private var vazio: some View {
        ScrollView {
            EstadoVazio(
                titulo: "Nenhum produto para etiquetar",
                detalhe: "Cadastre os produtos da unidade com a categoria e o prazo de cada conservação."
            ) {
                NavigationLink("Cadastrar produtos") { TelaProdutos() }
                    .font(Tipografia.botao)
                    .foregroundStyle(cores.acento)
                    .frame(minHeight: 44)
                NavigationLink("Registrar lote passo a passo") { TelaNovoLote() }
                    .font(Tipografia.botao)
                    .foregroundStyle(cores.acento)
                    .frame(minHeight: 44)
                    .accessibilityIdentifier("etiquetar.passoAPasso")
            }
        }
    }

    private var catalogo: some View {
        VStack(spacing: 0) {
            CampoDeTextoSimples(valor: $busca, dica: "Buscar produto")
                .padding(.horizontal, Medidas.margem)
                .padding(.vertical, Medidas.espacoCurto)
                .accessibilityLabel("Buscar produto")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: Medidas.espacoCurto) {
                    ForEach([Self.maisUsados, Self.todas] + categorias, id: \.self) { opcao in
                        ChipDeCategoria(texto: opcao, escolhido: busca.isEmpty && opcao == filtroEfetivo) {
                            filtro = opcao
                            busca = ""
                        }
                    }
                }
                .padding(.horizontal, Medidas.margem)
            }
            .padding(.bottom, Medidas.espacoCurto)
            if let aviso { Nota(texto: aviso, tom: .ok).padding(.horizontal, Medidas.margem) }
            if let erro { Nota(texto: erro, tom: .critico).padding(.horizontal, Medidas.margem) }
            if let pdfGerado {
                ShareLink(item: pdfGerado) { Text("Compartilhar o PDF das etiquetas").font(Tipografia.botao) }
                    .foregroundStyle(cores.acento)
                    .frame(minHeight: 44)
            }
            ScrollView {
                let lista = visiveis
                if lista.isEmpty {
                    Text("Nenhum produto encontrado. Tente outra busca ou a categoria Todas.")
                        .font(Tipografia.corpoMenor)
                        .foregroundStyle(cores.tinta3)
                        .padding(Medidas.margem)
                }
                // Uma coluna com letra grande: dois cartões estreitos cortariam o nome.
                LazyVGrid(columns: [GridItem(.adaptive(minimum: tamanhoDoTexto.isAccessibilitySize ? 280 : 160), spacing: 10)], spacing: 10) {
                    ForEach(lista) { produto in
                        CartaoDeProdutoParaEtiquetar(
                            produto: produto,
                            quantidade: escolhas[produto.id]?.quantidade ?? 0,
                            aoMudar: { mudar(produto, $0) }
                        )
                    }
                }
                .padding(.horizontal, Medidas.margem)
                NavigationLink("Registrar lote passo a passo") { TelaNovoLote() }
                    .font(Tipografia.botao)
                    .foregroundStyle(cores.acento)
                    .frame(minHeight: 44)
                    .padding(.vertical, Medidas.espaco)
                    .accessibilityIdentifier("etiquetar.passoAPasso")
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if total > 0 { barraDaLista }
            }
        }
    }

    /// O cartão escuro da tela: quantas etiquetas e o caminho para a revisão.
    private var barraDaLista: some View {
        CartaoNoite {
            LinhaAdaptavel {
                VStack(alignment: .leading, spacing: 2) {
                    Text(total == 1 ? "1 etiqueta" : "\(total) etiquetas")
                        .font(Tipografia.cabecalhoDeLinha).foregroundStyle(.white)
                    Text(escolhas.count == 1 ? "1 produto" : "\(escolhas.count) produtos")
                        .font(Tipografia.miudo).foregroundStyle(cores.noiteTexto)
                }
            } acessorio: {
                BotaoPrimario(texto: "Revisar e imprimir") { erro = nil; revisando = true }
                    .frame(maxWidth: 220)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, Medidas.espacoCurto)
    }

    private var revisao: some View {
        ScrollView {
            VStack(spacing: 10) {
                ForEach(ordem.filter { escolhas[$0] != nil }, id: \.self) { id in
                    if let produto = produtos.first(where: { $0.id == id }), let escolha = escolhas[id] {
                        linhaDaRevisao(produto, escolha)
                    }
                }
                Cartao {
                    VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                        if let impressora {
                            Text("Como imprimir").font(Tipografia.corpoMenor).foregroundStyle(cores.tinta2)
                            SeletorDeOpcoes(opcoes: MeioDeImpressao.allCases, escolhida: meio, rotulo: \.rotulo) { meio = $0 }
                            if meio == .termica {
                                Text("Na \(impressora.nome), em 60 × 40 mm.")
                                    .font(Tipografia.miudo).foregroundStyle(cores.tinta3)
                            }
                        }
                        if meio == .pdf {
                            Text("Tamanho da etiqueta").font(Tipografia.corpoMenor).foregroundStyle(cores.tinta2)
                            SeletorDeOpcoes(opcoes: EtiquetasEmPdf.Formato.allCases, escolhida: formato, rotulo: \.rotulo) { formato = $0 }
                            Text("O PDF sai pelo AirPrint ou vai para o aplicativo da impressora de etiquetas.")
                                .font(Tipografia.miudo).foregroundStyle(cores.tinta3)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        NavigationLink(impressora == nil ? "Configurar impressora térmica" : "Trocar impressora") { TelaImpressoras() }
                            .font(Tipografia.botao)
                            .foregroundStyle(cores.acento)
                            .frame(minHeight: 44)
                    }
                }
                if let erro { Nota(texto: erro, tom: .critico) }
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.top, Medidas.espacoCurto)
            .padding(.bottom, Medidas.espacoLongo)
            .larguraDeLeitura()
        }
        // O painel do botão reserva o próprio espaço: a última linha da
        // revisão (a frase do PDF, o erro) rola até ficar acima dele.
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 6) {
                BotaoPrimario(
                    texto: enviando ? "Registrando…"
                        : meio == .termica ? (total == 1 ? "Imprimir 1 etiqueta" : "Imprimir \(total) etiquetas")
                        : (total == 1 ? "Gerar 1 etiqueta" : "Gerar \(total) etiquetas"),
                    habilitado: total > 0 && !enviando && !sessao.perfil.somenteLeitura
                ) { Task { await emitir() } }
                .accessibilityIdentifier("etiquetar.emitir")
                Text("Registra \(escolhas.count == 1 ? "1 lote" : "\(escolhas.count) lotes") e abre a impressão em seguida.")
                    .font(Tipografia.miudo).foregroundStyle(cores.tinta3)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(Medidas.margem)
            .frame(maxWidth: .infinity)
            .background(cores.papel)
            .overlay(alignment: .top) { Regua() }
        }
    }

    private func linhaDaRevisao(_ produto: Produto, _ escolha: Escolha) -> some View {
        let validade = repositorio.previsaoDeValidade(produtoId: produto.id, conservacao: escolha.conservacao, manipuladoEm: .now)
        let opcoes = Self.conservacoes(de: produto)
        return Cartao {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                LinhaAdaptavel {
                    Text(produto.nome).font(Tipografia.cabecalhoDeLinha).foregroundStyle(cores.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                } acessorio: {
                    ContadorDeEtiquetas(nome: produto.nome, quantidade: escolha.quantidade) { mudar(produto, $0) }
                }
                if opcoes.count > 1 {
                    SeletorDeOpcoes(opcoes: opcoes, escolhida: escolha.conservacao, rotulo: \.rotulo) {
                        escolhas[produto.id]?.conservacao = $0
                    }
                    .disabled(enviando)
                } else {
                    Text(escolha.conservacao.rotulo).font(Tipografia.corpoMenor).foregroundStyle(cores.tinta2)
                }
                Text("Validade \(Self.rotuloDeValidade(validade.venceEm, calendario: calendario(de: produto)))")
                    .font(Tipografia.corpoMenor).foregroundStyle(cores.tinta)
                if validade.regraSugerida {
                    Nota(texto: "Prazo sugerido. Revise a regra do produto com o responsável técnico.", tom: .atencao)
                }
            }
        }
    }

    // MARK: Ações

    /// Como no Android: prazo que termina às 23:59 mostra só a data
    /// (`02/02/2027`); prazo em horas mostra data e hora (`02/02/2027 · 14:20`).
    static func rotuloDeValidade(_ venceEm: Date, calendario: Calendar) -> String {
        let hora = calendario.dateComponents([.hour, .minute], from: venceEm)
        return hora.hour == 23 && hora.minute == 59
            ? FormatoBr.data(venceEm, calendario: calendario)
            : FormatoBr.completo(venceEm, calendario: calendario)
    }

    private func calendario(de produto: Produto) -> Calendar {
        repositorio.calendarioDoLote(produto.unidadeId, instante: .now)
    }

    private func carregar() {
        let padrao = repositorio.impressoras().first(where: \.padrao)
        if padrao?.identificador != impressora?.identificador { meio = padrao == nil ? .pdf : .termica }
        impressora = padrao
        guard let unidade = sessao.unidadeAtual else { produtos = []; return }
        produtos = repositorio.produtos(daUnidade: unidade).filter { $0.ativo && !Self.conservacoes(de: $0).isEmpty }
        usos = Dictionary(grouping: repositorio.lotesAtivos(daUnidade: unidade), by: \.produtoId).mapValues(\.count)
        // Produto que saiu do catálogo (ou perdeu a regra) sai da lista; conservação que sumiu volta à primeira.
        for (id, escolha) in escolhas {
            guard let produto = produtos.first(where: { $0.id == id }), let primeira = Self.conservacoes(de: produto).first else {
                escolhas[id] = nil; continue
            }
            if !Self.conservacoes(de: produto).contains(escolha.conservacao) { escolhas[id]?.conservacao = primeira }
        }
        ordem.removeAll { escolhas[$0] == nil }
        if escolhas.isEmpty { revisando = false }
    }

    private func mudar(_ produto: Produto, _ delta: Int) {
        guard !enviando else { return }
        aviso = nil; erro = nil
        let nova = min((escolhas[produto.id]?.quantidade ?? 0) + delta, Self.maximoPorProduto)
        if nova <= 0 {
            escolhas[produto.id] = nil
            ordem.removeAll { $0 == produto.id }
        } else if escolhas[produto.id] == nil, let primeira = Self.conservacoes(de: produto).first {
            escolhas[produto.id] = Escolha(quantidade: nova, conservacao: primeira)
            ordem.append(produto.id)
        } else {
            escolhas[produto.id]?.quantidade = nova
        }
        if escolhas.isEmpty { revisando = false }
    }

    /// Um lote por produto, depois um PDF com todas as etiquetas. Lote criado sai
    /// da lista na hora: se o próximo falhar, tocar de novo não duplica este.
    @MainActor
    private func emitir() async {
        guard !enviando, total > 0, let unidade = sessao.unidadeAtual else { return }
        enviando = true
        defer { enviando = false }
        erro = nil; aviso = nil; pdfGerado = nil
        let repositorio = self.repositorio
        let autor = sessao.autoria(), nomeDaUnidade = sessao.nomeDaUnidadeAtual
        let agora = Date.now
        do { try await repositorio.prepararFaixa(unidade: unidade, data: agora, sessao: sessao) }
        catch { erro = error.localizedDescription; return }
        guard sessao.unidadeAtual == unidade, sessao.profissionalId == autor.profissionalId else {
            erro = "A conta ou a unidade mudou. Tente novamente."; return
        }
        var itens: [EtiquetasEmPdf.Item] = []
        var lotes: [(id: Id, copias: Int)] = []
        for id in ordem {
            guard let escolha = escolhas[id], let produto = produtos.first(where: { $0.id == id }) else { continue }
            guard let resultado = repositorio.etiquetar(unidadeId: unidade, nomeDaUnidade: nomeDaUnidade,
                produto: produto, conservacao: escolha.conservacao, manipuladoEm: agora,
                quantidade: Double(escolha.quantidade), autoria: autor) else {
                let feitos = lotes.isEmpty ? "" :
                    " \(lotes.count == 1 ? "1 lote já registrado saiu" : "\(lotes.count) lotes já registrados saíram") da lista."
                erro = "Não foi possível registrar \(produto.nome). Confira seu acesso e a reserva de códigos do dia." + feitos
                break
            }
            itens.append(.init(etiqueta: resultado.etiqueta, copias: escolha.quantidade))
            lotes.append((resultado.lote.id, escolha.quantidade))
            escolhas[id] = nil
            ordem.removeAll { $0 == id }
        }
        guard !itens.isEmpty else { return }
        let n = lotes.reduce(0) { $0 + $1.copias }
        let registrados = lotes.count == 1 ? "1 lote registrado" : "\(lotes.count) lotes registrados"
        if meio == .termica, let impressora {
            // A fila conta cada etiqueta no lote quando ela sai da impressora.
            let pedidos = zip(lotes, itens).map { FilaDeImpressao.Pedido(loteId: $0.id, etiqueta: $1.etiqueta, copias: $0.copias) }
            let nome = lotes.count == 1 ? (itens.first?.etiqueta.nomeDoProduto ?? "Etiqueta") : "\(lotes.count) lotes"
            switch FilaDeImpressao(repositorio: repositorio).enfileirar(unidadeId: unidade, nome: nome, impressora: impressora, pedidos: pedidos) {
            case let .success(trabalho):
                aviso = "\(registrados). \(n == 1 ? "1 etiqueta" : "\(n) etiquetas") na fila da \(impressora.nome)."
                trabalhoParaImprimir = trabalho.id
            case let .failure(falha):
                erro = "\(registrados), mas a impressão não começou: \(falha.localizedDescription) Reimprima em Validades."
            }
            revisando = !escolhas.isEmpty
            carregar()
            await Sincronizacao(repositorio: repositorio, sessao: sessao).enviarPendentes()
            return
        }
        guard let pdf = EtiquetasEmPdf.gerar(itens, formato: formato) else {
            erro = "Os lotes foram registrados, mas o PDF não foi gerado. Tente pelo rastreio do lote."
            revisando = !escolhas.isEmpty
            return
        }
        for lote in lotes { repositorio.registrarEtiquetasEmPdf(loteId: lote.id, copias: lote.copias, formato: formato.rotulo, motivo: nil, autoria: autor) }
        let arquivo = FileManager.default.temporaryDirectory.appendingPathComponent("etiquetas-\(Int(agora.timeIntervalSince1970)).pdf")
        try? pdf.write(to: arquivo, options: .atomic)
        pdfGerado = arquivo
        aviso = "\(n == 1 ? "1 etiqueta" : "\(n) etiquetas") de \(lotes.count == 1 ? "1 lote registrada" : "\(lotes.count) lotes registradas")."
        revisando = !escolhas.isEmpty
        imprimir(pdf, nome: lotes.count == 1 ? "Etiqueta" : "Etiquetas")
        carregar()
        await Sincronizacao(repositorio: repositorio, sessao: sessao).enviarPendentes()
    }

    private func imprimir(_ pdf: Data, nome: String) {
        let impressao = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.outputType = .grayscale
        info.jobName = nome
        impressao.printInfo = info
        impressao.printingItem = pdf
        _ = impressao.present(animated: true, completionHandler: nil)
    }
}

private struct CartaoDeProdutoParaEtiquetar: View {
    @Environment(\.cores) private var cores
    @Environment(\.dynamicTypeSize) private var tamanhoDoTexto
    let produto: Produto
    let quantidade: Int
    let aoMudar: (Int) -> Void

    var body: some View {
        let escolhido = quantidade > 0
        VStack(alignment: .leading, spacing: 4) {
            // O nome inteiro, quebrando a linha: "Frango desfiado cozido" e
            // "Frango desfiado temperado" não podem virar o mesmo "Frango desf…".
            Text(produto.nome)
                .font(Tipografia.cabecalhoDeLinha).foregroundStyle(cores.tinta)
                .lineLimit(tamanhoDoTexto.isAccessibilitySize ? nil : 3)
                .fixedSize(horizontal: false, vertical: true)
            Text(([produto.categoria].compactMap { $0 }.filter { !$0.isEmpty }
                + [TelaEtiquetar.conservacoes(de: produto).map(\.rotulo).joined(separator: " · ")]).joined(separator: " · "))
                .font(Tipografia.miudo).foregroundStyle(cores.tinta3)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 6)
            if escolhido {
                ContadorDeEtiquetas(nome: produto.nome, quantidade: quantidade, aoMudar: aoMudar)
                    .frame(maxWidth: .infinity)
            } else {
                BotaoSecundario(texto: "Adicionar") { aoMudar(1) }
                    .accessibilityLabel("Adicionar \(produto.nome)")
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(cores.papel, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                .stroke(escolhido ? cores.acento : cores.linha, lineWidth: escolhido ? 2 : 1)
        )
    }
}

/// −/+ com alvo de 48 pt (que cresce com o texto), borda visível nos dois
/// botões e o nome do produto no rótulo de acessibilidade.
private struct ContadorDeEtiquetas: View {
    @Environment(\.cores) private var cores
    let nome: String
    let quantidade: Int
    let aoMudar: (Int) -> Void

    var body: some View {
        let valor = quantidade == 1 ? "1 etiqueta" : "\(quantidade) etiquetas"
        HStack(spacing: 8) {
            BotaoDeContador(icone: "minus", descricao: "Menos uma etiqueta de \(nome)", valor: valor) { aoMudar(-1) }
            Text("\(quantidade)")
                .font(Tipografia.monoForte).foregroundStyle(cores.tinta)
                .lineLimit(1)
                .fixedSize()
                .frame(minWidth: 36)
                .accessibilityLabel("\(valor) de \(nome)")
            BotaoDeContador(icone: "plus", cheio: true, descricao: "Mais uma etiqueta de \(nome)", valor: valor) { aoMudar(1) }
                .disabled(quantidade >= TelaEtiquetar.maximoPorProduto)
        }
    }
}
