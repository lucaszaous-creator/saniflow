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
                LazyVStack(spacing: 0) {
                    HStack(spacing: Medidas.espacoCurto) {
                        CartaoDeMetrica(
                            rotulo: "Vencidos", valor: "\(resumo.vencidos)",
                            corDoValor: resumo.vencidos > 0 ? cores.critico : nil
                        ) { alternar(.vencido) }
                        CartaoDeMetrica(
                            rotulo: "Vencem em 48h", valor: "\(resumo.vencemEm48h)",
                            corDoValor: resumo.vencemEm48h > 0 ? cores.atencao : nil
                        ) { alternar(.venceEm48h) }
                    }
                    .padding(.horizontal, Medidas.margem)
                    .padding(.vertical, Medidas.espaco)

                    HStack(spacing: Medidas.espacoCurto) {
                        CartaoDeMetrica(rotulo: "Vencem em 7 dias", valor: "\(resumo.vencemEm7Dias)") {
                            alternar(.venceEm7Dias)
                        }
                        CartaoDeMetrica(rotulo: "Dentro do prazo", valor: "\(resumo.noPrazo)") {
                            alternar(.noPrazo)
                        }
                    }
                    .padding(.horizontal, Medidas.margem)
                    .padding(.bottom, Medidas.espaco)

                    if let filtro {
                        Text("Filtrando por \(filtro.rotulo.lowercased()) · toque de novo para ver tudo")
                            .font(Tipografia.monoMiudo)
                            .foregroundStyle(cores.acento)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, Medidas.margem)
                            .padding(.bottom, 4)
                    }

                    Regua(forte: true)

                    if locais.count > 1 {
                        SeletorDeOpcoes(
                            opcoes: locais,
                            escolhida: local,
                            rotulo: { $0 }
                        ) { local = $0 }
                        .padding(.horizontal, Medidas.margem)
                        .padding(.vertical, Medidas.espaco)
                    }

                    if visiveis.isEmpty {
                        EstadoVazio(
                            titulo: "Nada nesta faixa",
                            detalhe: "Nenhum lote ativo corresponde ao filtro escolhido."
                        )
                        .padding(.top, Medidas.espacoLongo)
                    } else {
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
        .background(cores.papel)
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
                Text(movimento.tipo.rotulo)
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
