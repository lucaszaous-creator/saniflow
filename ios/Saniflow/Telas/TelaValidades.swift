import SwiftData
import SwiftUI
import UIKit
import SaniflowKit

/// Validades — o semáforo por câmara, prateleira e lote.
///
/// A ordenação é sempre pela urgência, nunca alfabética: a lista existe para
/// responder "o que eu preciso resolver agora", e essa pergunta não tem ordem
/// alfabética. O filtro por faixa serve à conferência de rotina.
struct TelaValidades: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var lotes: [Lote] = []
    @State private var filtro: SituacaoDeValidade?
    /// `Freezer 1` e `Freezer 2` viram `Freezer`: quem confere o freezer
    /// confere os dois, e três posições na barra não comportam a separação.
    @State private var local = Self.todosOsLocais
    @State private var agora = Date.now
    // Reimpressão em lote (proposta aprovada em 04/11/2026): marcar vários lotes e
    // reimprimir de uma vez, com o motivo pedido uma vez só, num PDF só.
    @State private var selecionando = false
    @State private var selecionados: Set<Id> = []
    @State private var motivo: MotivoDeReimpressao?
    @State private var copias = 1
    @State private var formato = EtiquetasEmPdf.Formato.de60x40
    @State private var aviso: String?
    @State private var erro: String?
    @State private var pdfGerado: URL?
    @State private var impressora: ImpressoraLocal?
    @State private var meio = MeioDeImpressao.pdf
    @State private var trabalhoParaImprimir: Id?
    /// A folha com motivo, cópias, formato e confirmação. Fica fechada
    /// enquanto a pessoa marca os lotes, para a lista continuar à vista.
    @State private var detalhando = false
    /// O que fazer quando a folha terminar de fechar: o AirPrint e a fila não
    /// abrem por cima de uma folha que ainda está descendo.
    @State private var aposFechar: (@MainActor () -> Void)?

    private static let todosOsLocais = "Todos"
    static let maximoDeCopias = 50

    private static func familia(de nomeDoLocal: String?) -> String? {
        nomeDoLocal?.split(separator: " ").first.map(String.init)
    }

    /// As famílias saem dos lotes que existem, e não de uma lista fixa: cozinha
    /// sem câmara não deve ver um botão de câmara vazio.
    private var locais: [String] {
        [Self.todosOsLocais] + Set(lotes.compactMap { Self.familia(de: $0.nomeDoLocal) }).sorted()
    }

    private var resumo: ResumoDeValidades {
        ResumoDeValidades.de(vencimentos: lotes.map(\.validade.venceEm), agora: agora)
    }

    private var visiveis: [Lote] {
        lotes
            .filter { filtro == nil || $0.situacao(agora: agora) == filtro }
            .filter { local == Self.todosOsLocais || Self.familia(de: $0.nomeDoLocal) == local }
            .sorted { $0.validade.venceEm < $1.validade.venceEm }
    }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Validades",
                subtitulo: "Semáforo por câmara, prateleira e lote"
            ) {
                HStack(spacing: Medidas.espacoCurto) {
                    if resumo.criticos > 0 && !selecionando {
                        Selo(texto: "\(resumo.criticos) críticos", tom: .critico,
                             descricao: "\(resumo.criticos) lotes vencidos")
                    }
                    if !lotes.isEmpty && !sessao.perfil.somenteLeitura {
                        Button(selecionando ? "Cancelar" : "Selecionar") { alternarSelecao() }
                            .font(Tipografia.botao)
                            .foregroundStyle(cores.acento)
                            .frame(minHeight: 44)
                            .accessibilityIdentifier("validades.selecionar")
                    }
                }
            }
            if let aviso {
                Nota(texto: aviso, tom: .ok).padding(.horizontal, Medidas.margem)
            }
            if let pdfGerado {
                ShareLink(item: pdfGerado) { Text("Compartilhar o PDF das etiquetas").font(Tipografia.botao) }
                    .foregroundStyle(cores.acento)
                    .frame(minHeight: 44)
            }

            ScrollView {
                LazyVStack(spacing: Medidas.espaco) {
                    // A régua é filtro e contador ao mesmo tempo, no lugar dos
                    // quatro cartões em 2×2: 96pt a menos no topo, e a lista
                    // começa acima da dobra em vez de logo abaixo dela.
                    ReguaDeFaixas(
                        faixas: [
                            .init(
                                rotulo: SituacaoDeValidade.vencido.rotuloCurto,
                                valor: "\(resumo.vencidos)",
                                cor: resumo.vencidos > 0 ? cores.critico : cores.tinta4
                            ),
                            .init(
                                rotulo: SituacaoDeValidade.venceEm48h.rotuloCurto,
                                valor: "\(resumo.vencemEm48h)",
                                cor: resumo.vencemEm48h > 0 ? cores.atencao : cores.tinta4
                            ),
                            .init(
                                rotulo: SituacaoDeValidade.venceEm7Dias.rotuloCurto,
                                valor: "\(resumo.vencemEm7Dias)",
                                cor: cores.tinta2
                            ),
                            .init(
                                rotulo: SituacaoDeValidade.noPrazo.rotuloCurto,
                                valor: "\(resumo.noPrazo)",
                                cor: cores.tinta2
                            )
                        ],
                        escolhida: filtro?.rotuloCurto
                    ) { curto in
                        if let faixa = SituacaoDeValidade.allCases.first(where: {
                            $0.rotuloCurto == curto
                        }) {
                            alternar(faixa)
                        }
                    }

                    if let filtro {
                        Text("Filtrando por \(filtro.rotulo.lowercased()) · toque de novo para ver tudo")
                            .font(Tipografia.miudo)
                            .foregroundStyle(cores.acento)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }

                    if locais.count > 1 {
                        SeletorDeOpcoes(
                            opcoes: locais,
                            escolhida: local,
                            rotulo: { $0 }
                        ) { local = $0 }
                    }

                    Cartao(preenchimento: visiveis.isEmpty ? Medidas.margem : 12) {
                        if visiveis.isEmpty {
                            EstadoVazio(
                                titulo: "Nada nesta faixa",
                                detalhe: "Nenhum lote ativo corresponde ao filtro escolhido."
                            )
                        } else {
                            LazyVStack(spacing: Medidas.espacoCurto) {
                                ForEach(visiveis) { lote in
                                    if selecionando {
                                        Button { alternar(lote.id) } label: {
                                            HStack(spacing: Medidas.espaco) {
                                                Image(systemName: selecionados.contains(lote.id) ? "checkmark.circle.fill" : "circle")
                                                    .font(Tipografia.secao)
                                                    .foregroundStyle(selecionados.contains(lote.id) ? cores.acento : cores.tinta3)
                                                    .accessibilityHidden(true)
                                                linha(lote)
                                            }
                                        }
                                        .buttonStyle(.plain)
                                        .accessibilityLabel("Selecionar o lote \(lote.codigo)")
                                        .accessibilityValue("\(lote.nomeDoProduto), \(descricaoDoPrazo(lote.rotuloDePrazo(agora: agora)))")
                                        .accessibilityAddTraits(selecionados.contains(lote.id) ? .isSelected : [])
                                    } else {
                                        NavigationLink(value: Rota.Destino.rastreio(lote.id)) { linha(lote) }
                                            .buttonStyle(.plain)
                                    }
                                }
                            }
                        }
                    }
                }
                .padding(.horizontal, Medidas.margem)
                .padding(.top, Medidas.espacoCurto)
                .padding(.bottom, Medidas.espacoLongo)
                .larguraDeLeitura()
            }
            // A barra fina ocupa o pé da lista sem cobri-la: a lista rola
            // inteira acima dela enquanto a pessoa marca os lotes.
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if selecionando && !selecionados.isEmpty { barraDeReimpressao }
            }
        }
        .background(cores.papel2)
        .navigationBarHidden(true)
        .navigationDestination(item: $trabalhoParaImprimir) { TelaFilaDeImpressao(trabalhoId: $0) }
        .sheet(isPresented: $detalhando, onDismiss: {
            let acao = aposFechar
            aposFechar = nil
            acao?()
        }) {
            folhaDeReimpressao
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
        .task { carregar() }
        .refreshable { carregar() }
    }

    private func linha(_ lote: Lote) -> some View {
        LinhaDeValidade(
            titulo: lote.nomeDoProduto,
            detalhe: [lote.codigo, lote.nomeDoLocal].compactMap { $0 }.joined(separator: " · "),
            prazo: lote.rotuloDePrazo(agora: agora),
            tom: tom(de: lote.situacao(agora: agora))
        )
    }

    /// O cartão escuro da tela, fino: quantos lotes e o botão que abre os
    /// detalhes. Motivo, cópias e formato ficam na folha, e não aqui, para a
    /// lista de lotes continuar visível enquanto a pessoa marca.
    private var barraDeReimpressao: some View {
        let n = selecionados.count
        return CartaoNoite {
            LinhaAdaptavel {
                Text(n == 1 ? "1 lote selecionado" : "\(n) lotes selecionados")
                    .font(Tipografia.cabecalhoDeLinha).foregroundStyle(.white)
            } acessorio: {
                BotaoPrimario(texto: "Reimprimir \(n)", icone: "printer") { erro = nil; detalhando = true }
                    .frame(maxWidth: 200)
                    .accessibilityLabel(n == 1 ? "Reimprimir 1 lote" : "Reimprimir \(n) lotes")
                    .accessibilityHint("Abre o motivo, as cópias e o formato")
                    .accessibilityIdentifier("validades.abrirReimpressao")
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, Medidas.espacoCurto)
    }

    /// A folha da reimpressão: motivo uma vez só, cópias de cada lote, meio,
    /// formato e o botão que confirma.
    private var folhaDeReimpressao: some View {
        let n = selecionados.count
        let total = n * copias
        return ScrollView {
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                Text(n == 1 ? "Reimprimir 1 lote" : "Reimprimir \(n) lotes")
                    .font(Tipografia.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(cores.tinta)
                    .accessibilityAddTraits(.isHeader)

                Text("Motivo da reimpressão").font(Tipografia.rotulo).foregroundStyle(cores.tinta2)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: Medidas.espacoCurto) {
                        ForEach(MotivoDeReimpressao.allCases, id: \.self) { opcao in
                            ChipDeCategoria(texto: opcao.rotulo, escolhido: motivo == opcao) { motivo = opcao; erro = nil }
                        }
                    }
                }

                LinhaAdaptavel {
                    Text("Etiquetas por lote").font(Tipografia.rotulo).foregroundStyle(cores.tinta2)
                } acessorio: {
                    HStack(spacing: Medidas.espacoCurto) {
                        let valor = copias == 1 ? "1 etiqueta por lote" : "\(copias) etiquetas por lote"
                        BotaoDeContador(icone: "minus", descricao: "Uma etiqueta a menos por lote", valor: valor) {
                            copias = max(1, copias - 1)
                        }
                        .disabled(copias <= 1)
                        Text("\(copias)")
                            .font(Tipografia.monoForte).foregroundStyle(cores.tinta)
                            .lineLimit(1).fixedSize()
                            .frame(minWidth: 28)
                            .accessibilityHidden(true)
                        BotaoDeContador(icone: "plus", cheio: true, descricao: "Mais uma etiqueta por lote", valor: valor) {
                            copias = min(Self.maximoDeCopias, copias + 1)
                        }
                        .disabled(copias >= Self.maximoDeCopias)
                    }
                }

                if impressora != nil {
                    Text("Como imprimir").font(Tipografia.rotulo).foregroundStyle(cores.tinta2)
                    SeletorDeOpcoes(opcoes: MeioDeImpressao.allCases, escolhida: meio, rotulo: \.rotulo) { meio = $0 }
                }
                if meio == .pdf {
                    Text("Tamanho da etiqueta").font(Tipografia.rotulo).foregroundStyle(cores.tinta2)
                    SeletorDeOpcoes(opcoes: EtiquetasEmPdf.Formato.allCases, escolhida: formato, rotulo: \.rotulo) { formato = $0 }
                }
                if let erro { Nota(texto: erro, tom: .critico) }
                BotaoPrimario(texto: total == 1 ? "Reimprimir 1 etiqueta" : "Reimprimir \(total) etiquetas") { reimprimir() }
                    .accessibilityIdentifier("validades.reimprimir")
                BotaoSecundario(texto: "Voltar à lista") { detalhando = false }
            }
            .padding(Medidas.margem)
        }
        .background(cores.papel2)
    }

    private func alternarSelecao() {
        selecionando.toggle()
        selecionados = []; motivo = nil; copias = 1; erro = nil; detalhando = false
        if selecionando { aviso = nil; pdfGerado = nil }
    }

    private func alternar(_ lote: Id) {
        erro = nil
        if selecionados.contains(lote) { selecionados.remove(lote) } else { selecionados.insert(lote) }
    }

    /// Um PDF com as etiquetas de todos os lotes marcados. O motivo só é exigido
    /// quando algum lote já tem etiqueta: lote ainda sem etiqueta sai como primeira emissão.
    @MainActor
    private func reimprimir() {
        let repositorio = Repositorio(contexto: contexto, sessao: sessao)
        let escolhidos = lotes.filter { selecionados.contains($0.id) }
        guard !escolhidos.isEmpty else { return }
        if escolhidos.contains(where: { $0.etiquetasImpressas > 0 }) && motivo == nil {
            erro = "Escolha o motivo da reimpressão."
            return
        }
        if meio == .termica, let impressora, let unidade = sessao.unidadeAtual {
            // A fila registra a reimpressão (com o motivo) e conta cada etiqueta quando ela sai.
            let pedidos = escolhidos.map { lote in
                FilaDeImpressao.Pedido(
                    loteId: lote.id,
                    etiqueta: EtiquetaDeManipulado(
                        lote: lote, nomeDaUnidade: sessao.nomeDaUnidadeAtual,
                        normas: NormasDaEtiqueta.para(uf: repositorio.unidade(lote.unidadeId)?.uf),
                        timeZone: repositorio.fusoDoLoteImpresso(lote.id, unidade: lote.unidadeId)
                    ),
                    copias: copias,
                    motivo: lote.etiquetasImpressas > 0 ? motivo : nil
                )
            }
            switch FilaDeImpressao(repositorio: repositorio).enfileirar(
                unidadeId: unidade, nome: escolhidos.count == 1 ? escolhidos[0].nomeDoProduto : "Reimpressão de \(escolhidos.count) lotes",
                impressora: impressora, pedidos: pedidos
            ) {
            case let .success(trabalho):
                selecionando = false
                selecionados = []; motivo = nil; copias = 1
                aposFechar = { trabalhoParaImprimir = trabalho.id }
                detalhando = false
            case let .failure(falha):
                erro = falha.localizedDescription
            }
            return
        }
        let itens = escolhidos.map { lote in
            EtiquetasEmPdf.Item(
                etiqueta: EtiquetaDeManipulado(
                    lote: lote,
                    nomeDaUnidade: sessao.nomeDaUnidadeAtual,
                    normas: NormasDaEtiqueta.para(uf: repositorio.unidade(lote.unidadeId)?.uf),
                    timeZone: repositorio.fusoDoLoteImpresso(lote.id, unidade: lote.unidadeId)
                ),
                copias: copias
            )
        }
        guard let pdf = EtiquetasEmPdf.gerar(itens, formato: formato) else {
            erro = "Não foi possível montar o PDF das etiquetas."
            return
        }
        let autor = sessao.autoria()
        let registrados = escolhidos.filter {
            repositorio.registrarEtiquetasEmPdf(loteId: $0.id, copias: copias, formato: formato.rotulo,
                motivo: $0.etiquetasImpressas > 0 ? motivo : nil, autoria: autor)
        }
        let arquivo = FileManager.default.temporaryDirectory.appendingPathComponent("reimpressao-\(Int(Date.now.timeIntervalSince1970)).pdf")
        try? pdf.write(to: arquivo, options: .atomic)
        pdfGerado = arquivo
        let n = registrados.count * copias
        aviso = registrados.count == escolhidos.count
            ? "\(n == 1 ? "1 etiqueta registrada" : "\(n) etiquetas registradas") em \(registrados.count == 1 ? "1 lote" : "\(registrados.count) lotes")."
            : "\(registrados.count) de \(escolhidos.count) lotes registrados; confira seu acesso aos que faltaram."
        selecionando = false
        selecionados = []; motivo = nil; copias = 1
        aposFechar = {
            let impressao = UIPrintInteractionController.shared
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .grayscale
            info.jobName = "Reimpressão de etiquetas"
            impressao.printInfo = info
            impressao.printingItem = pdf
            _ = impressao.present(animated: true, completionHandler: nil)
        }
        detalhando = false
        carregar()
    }

    private func carregar() {
        let padrao = Repositorio(contexto: contexto).impressoras().first(where: \.padrao)
        if padrao?.identificador != impressora?.identificador { meio = padrao == nil ? .pdf : .termica }
        impressora = padrao
        guard let unidade = sessao.unidadeAtual else { return }
        agora = .now
        lotes = Repositorio(contexto: contexto).lotesAtivos(daUnidade: unidade)
    }

    private func alternar(_ faixa: SituacaoDeValidade) {
        filtro = filtro == faixa ? nil : faixa
    }

    private func tom(de situacao: SituacaoDeValidade) -> TomDeSelo {
        switch situacao {
        case .vencido: .critico
        case .venceEm48h: .atencao
        case .venceEm7Dias: .info
        case .noPrazo: .ok
        }
    }
}

/// Rastreio do lote — o que a leitura do QR abre.
///
/// Mostra o histórico completo: quem etiquetou, onde guardou, quem conferiu a
/// temperatura e o que aconteceu depois. É esta tela que transforma uma etiqueta
/// colada num pote em rastreabilidade defensável.
struct TelaRastreio: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(\.dismiss) private var fechar

    let loteId: Id

    @State private var lote: Lote?
    @State private var movimentos: [MovimentoDeLote] = []
    @State private var escolhendoMotivo = false

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(titulo: "Rastreio do lote", subtitulo: lote?.codigo) {
                if let lote {
                    Selo(
                        texto: lote.ativo ? lote.rotuloDePrazo(agora: .now) : "baixado",
                        tom: lote.ativo ? tomDoPrazo(lote) : .neutro,
                        descricao: lote.ativo ? descricaoDoPrazo(lote.rotuloDePrazo(agora: .now)) : "lote baixado"
                    )
                }
            }

            if let lote {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        cabecalhoDoLote(lote)
                        Regua(forte: true)
                        camposDoLote(lote)
                        Regua(forte: true)

                        HStack {
                            RotuloMono("Histórico")
                            Spacer()
                        }
                        .padding(.horizontal, Medidas.margem)
                        .padding(.vertical, Medidas.espaco)

                        ForEach(movimentos) { movimento in
                            linhaDoHistorico(movimento)
                            Regua()
                        }

                        acoes(lote)
                    }
                    .larguraDeLeitura()
                }
            }
        }
        .background(cores.papel)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
    }

    @ViewBuilder
    private func cabecalhoDoLote(_ lote: Lote) -> some View {
        HStack(alignment: .top, spacing: Medidas.espaco) {
            VStack(alignment: .leading, spacing: 4) {
                Text(lote.nomeDoProduto).font(Tipografia.secao).foregroundStyle(cores.tinta)
                Text(lote.codigo).font(Tipografia.mono).foregroundStyle(cores.acento)
                    .accessibilityIdentifier("lot.code")
            }
            Spacer()
            QrDeRastreio(conteudo: EtiquetaDeManipulado.baseDoQr + lote.id.valor)
                .frame(width: 88, height: 88)
                .accessibilityLabel("QR de rastreio do lote \(lote.codigo)")
        }
        .padding(Medidas.margem)
    }

    @ViewBuilder
    private func camposDoLote(_ lote: Lote) -> some View {
        VStack(spacing: 0) {
            CampoDeLeitura(
                rotulo: "Manipulação",
                valor: FormatoBr.completo(lote.validade.manipuladoEm), mono: true
            )
            Regua()
            CampoDeLeitura(
                rotulo: "Validade", valor: FormatoBr.data(lote.validade.venceEm), mono: true,
                corDoValor: lote.situacao(agora: .now) == .vencido ? cores.critico : cores.tinta
            )
            Regua()
            CampoDeLeitura(rotulo: "Conservação", valor: lote.validade.conservacao.descricaoEtiqueta)
            Regua()
            CampoDeLeitura(
                rotulo: "Quantidade",
                valor: "\(Int(lote.quantidade)) \(lote.unidadeDeMedida)", mono: true
            )
            Regua()
            CampoDeLeitura(rotulo: "Responsável", valor: lote.autoria.rotuloEtiqueta)

            if let local = lote.nomeDoLocal {
                Regua()
                CampoDeLeitura(rotulo: "Local", valor: local)
            }
            if let baixa = lote.baixa {
                Regua()
                CampoDeLeitura(
                    rotulo: "Baixa",
                    valor: [baixa.motivo.rotulo, baixa.observacao].compactMap { $0 }.joined(separator: " · "),
                    corDoValor: cores.critico
                )
            }
        }
        .padding(.horizontal, Medidas.margem)
    }

    @ViewBuilder
    private func linhaDoHistorico(_ movimento: MovimentoDeLote) -> some View {
        HStack(alignment: .top, spacing: Medidas.espaco) {
            RoundedRectangle(cornerRadius: 2)
                .fill(cores.acento)
                .frame(width: 7, height: 7)
                .padding(.top, 6)
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 2) {
                Text(movimento.tipo == .etiquetaEmitida && lote?.etiquetasImpressas == 0
                    ? "Lote registrado" : movimento.tipo.rotulo)
                    .font(Tipografia.cabecalhoDeLinha)
                    .foregroundStyle(cores.tinta)
                if let detalhe = movimento.detalhe {
                    Text(detalhe).font(Tipografia.miudo).foregroundStyle(cores.tinta2)
                }
                Text(rodapeDo(movimento))
                    .font(Tipografia.monoMiudo)
                    .foregroundStyle(cores.tinta3)
            }
            Spacer()
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.vertical, 12)
        .accessibilityElement(children: .combine)
    }

    private func rodapeDo(_ movimento: MovimentoDeLote) -> String {
        var partes = [FormatoBr.completo(movimento.autoria.em), movimento.autoria.nome]
        if let temperatura = movimento.temperatura {
            partes.append(FormatoBr.temperatura(temperatura))
        }
        if let onde = movimento.autoria.onde { partes.append(onde.rotulo) }
        return partes.joined(separator: " · ")
    }

    @ViewBuilder
    private func acoes(_ lote: Lote) -> some View {
        VStack(spacing: Medidas.espacoCurto) {
            if lote.ativo {
                if escolhendoMotivo {
                    HStack { RotuloMono("Motivo da baixa"); Spacer() }
                    ForEach(MotivoDeBaixa.escolhiveisNaBaixa, id: \.self) { motivo in
                        BotaoSecundario(texto: motivo.rotulo) { darBaixa(motivo) }
                    }
                    Text("A baixa exige motivo e fica registrada com autor, data e hora.")
                        .font(Tipografia.miudo)
                        .foregroundStyle(cores.tinta3)
                        .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    BotaoPrimario(texto: "Registrar baixa") { escolhendoMotivo = true }
                }
            } else {
                Text(
                    "Este lote já recebeu baixa. O registro permanece consultável e não pode ser apagado."
                )
                .font(Tipografia.miudo)
                .foregroundStyle(cores.tinta3)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(Medidas.margem)
    }

    private func tomDoPrazo(_ lote: Lote) -> TomDeSelo {
        switch lote.situacao(agora: .now) {
        case .vencido: .critico
        case .venceEm48h: .atencao
        default: .ok
        }
    }

    private func carregar() {
        let repositorio = Repositorio(contexto: contexto)
        lote = repositorio.lote(loteId)
        movimentos = repositorio.movimentos(doLote: loteId)
    }

    private func darBaixa(_ motivo: MotivoDeBaixa) {
        Repositorio(contexto: contexto).darBaixa(
            loteId: loteId, motivo: motivo, observacao: nil, autoria: sessao.autoria()
        )
        escolhendoMotivo = false
        carregar()
    }
}
