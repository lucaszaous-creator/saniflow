import SwiftData
import SwiftUI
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

    private static let todosOsLocais = "Todos"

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
                if resumo.criticos > 0 {
                    Selo(texto: "\(resumo.criticos) críticos", tom: .critico)
                }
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
                                    NavigationLink(value: Rota.Destino.rastreio(lote.id)) {
                                        LinhaDeValidade(
                                            titulo: lote.nomeDoProduto,
                                            detalhe: [lote.codigo, lote.nomeDoLocal]
                                                .compactMap { $0 }.joined(separator: " · "),
                                            prazo: lote.rotuloDePrazo(agora: agora),
                                            tom: tom(de: lote.situacao(agora: agora))
                                        )
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }
                }
                .padding(.horizontal, Medidas.margem)
                .padding(.top, Medidas.espacoCurto)
                .padding(.bottom, Medidas.espacoLongo)
            }
        }
        .background(cores.papel2)
        .navigationBarHidden(true)
        .task { carregar() }
        .refreshable { carregar() }
    }

    private func carregar() {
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
                        tom: lote.ativo ? tomDoPrazo(lote) : .neutro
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
                    ForEach(MotivoDeBaixa.allCases, id: \.self) { motivo in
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
