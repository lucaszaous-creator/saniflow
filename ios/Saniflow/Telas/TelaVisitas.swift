import SwiftData
import SwiftUI
import SaniflowKit

/// Visitas da unidade.
///
/// Uma visita em andamento sempre aparece no topo e continua exatamente onde
/// parou. Nada é perdido por fechar o aplicativo: cada resposta foi gravada no
/// momento em que foi dada.
struct TelaVisitas: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(Rota.self) private var rota

    @State private var visitas: [Visita] = []
    @State private var comparativo: ComparativoDeVisitas?
    @State private var serie: [PontoDeConformidade] = []
    @State private var modelos: [Roteiro] = []
    @State private var escolhendoModelo = false

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Visitas",
                subtitulo: "Roteiro preenchido offline, item a item"
            )

            ScrollView {
                LazyVStack(spacing: 16) {
                    BotaoPrimario(texto: "Iniciar visita técnica", icone: "plus") { iniciar() }
                        .confirmationDialog("Qual modelo de visita?", isPresented: $escolhendoModelo, titleVisibility: .visible) {
                            ForEach(modelos) { modelo in
                                Button(modelo.versao > 1 ? "\(modelo.nome) · v\(modelo.versao)" : modelo.nome) {
                                    abrirNova(com: modelo)
                                }
                            }
                        }

                    // A visita em andamento sobe para o cartão escuro, o único da
                    // tela: é a que continua de onde parou.
                    if let andamento = visitaEmAndamento {
                        NavigationLink(value: Rota.Destino.checklist(andamento.id)) {
                            cartaoDaVisitaEmAndamento(andamento)
                        }
                        .buttonStyle(.plain)
                    }

                    if let comparativo {
                        Cartao(preenchimento: 0) {
                            BlocoDeComparativo(comparativo: comparativo, serie: serie)
                        }
                    }

                    if visitas.isEmpty || !historico.isEmpty {
                        Cartao(preenchimento: 0) {
                            TituloDeSecao(titulo: "Histórico")
                                .padding(.horizontal, Medidas.margem)
                                .padding(.top, 18)
                                .padding(.bottom, Medidas.espacoCurto)

                            if visitas.isEmpty {
                                EstadoVazio(
                                    titulo: "Nenhuma visita nesta unidade",
                                    detalhe: "A primeira visita cria a linha de base de conformidade para comparar as próximas."
                                )
                            } else {
                                ForEach(Array(historico.enumerated()), id: \.element.id) { indice, visita in
                                    if indice > 0 { Regua() }
                                    NavigationLink(value: Rota.Destino.checklist(visita.id)) {
                                        LinhaDeLista(
                                            titulo: visita.nomeDoRoteiro,
                                            detalhe: "\(FormatoBr.data(visita.iniciadaEm)) · \(visita.respostas.count) itens respondidos",
                                            marcador: emAndamento(visita) ? cores.ambarForte : cores.ok
                                        ) {
                                            Selo(
                                                texto: visita.situacao.rotulo.lowercased(),
                                                tom: emAndamento(visita) ? .atencao : .ok
                                            )
                                        }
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
                .larguraDeLeitura()
            }
        }
        .background(cores.papel2)
        .navigationBarHidden(true)
        .task { carregar() }
        .refreshable { carregar() }
    }

    private func emAndamento(_ visita: Visita) -> Bool {
        visita.situacao == .emAndamento || visita.situacao == .rascunho
    }

    /// A primeira visita aberta da lista, mostrada no cartão escuro.
    private var visitaEmAndamento: Visita? {
        visitas.first { emAndamento($0) }
    }

    /// O histórico sem a visita que já está no cartão escuro.
    private var historico: [Visita] {
        guard let andamento = visitaEmAndamento else { return visitas }
        return visitas.filter { $0.id != andamento.id }
    }

    /// Cartão `noite` com `menta`, como a "Visita de hoje" do mockup aprovado.
    private func cartaoDaVisitaEmAndamento(_ visita: Visita) -> some View {
        CartaoNoite {
            LinhaAdaptavel {
                Text(visita.nomeDoRoteiro)
                    .font(Tipografia.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(Color.white)
                    .fixedSize(horizontal: false, vertical: true)
            } acessorio: {
                SeloNoite(texto: visita.situacao.rotulo.lowercased())
            }

            HStack(alignment: .center, spacing: Medidas.espaco) {
                Text("\(FormatoBr.data(visita.iniciadaEm)) · \(visita.respostas.count) itens respondidos")
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(Tipografia.corpoMenor.weight(.semibold))
                    .foregroundStyle(cores.menta)
                    .accessibilityHidden(true)
            }
            .padding(.top, 10)
        }
        .frame(minHeight: Medidas.alvoDeToque)
        .contentShape(RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityHint("Continua a visita de onde parou")
    }

    private func carregar() {
        guard let unidade = sessao.unidadeAtual else { return }
        let repositorio = Repositorio(contexto: contexto)
        visitas = repositorio.visitas(daUnidade: unidade)
        comparativo = repositorio.comparativoDeVisitas(daUnidade: unidade)
        serie = repositorio.serieDeConformidade(daUnidade: unidade)
    }

    /// Com um modelo só, a visita abre direto; com mais de um, a pessoa escolhe.
    private func iniciar() {
        modelos = Repositorio(contexto: contexto).modelosVigentes()
        if modelos.count == 1, let unico = modelos.first {
            abrirNova(com: unico)
        } else {
            escolhendoModelo = true
        }
    }

    private func abrirNova(com roteiro: Roteiro) {
        guard let unidade = sessao.unidadeAtual else { return }
        let repositorio = Repositorio(contexto: contexto)

        guard let visita = repositorio.abrirVisita(
            unidadeId: unidade,
            nomeDaUnidade: sessao.nomeDaUnidadeAtual,
            roteiro: roteiro,
            autoria: sessao.autoria()
        ) else { return }

        GerenteDeAtividades.compartilhado.iniciarVisita(visita, totalDeItens: roteiro.itens.count)
        carregar()
        rota.pilha = [.checklist(visita.id)]
    }
}

/// Checklist da visita — o roteiro preenchido em campo, item a item.
///
/// O progresso mostrado é `respondidos de total`, não o score: durante a visita o
/// que importa é quanto falta. O score aparece no encerramento, quando ele já
/// significa alguma coisa.
struct TelaChecklist: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores

    let visitaId: Id

    @State private var visita: Visita?
    @State private var roteiro: Roteiro?

    private var score: ScoreDeConformidade? {
        guard let visita, let roteiro else { return nil }
        return ScoreDeConformidade.de(visita: visita, roteiro: roteiro)
    }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(titulo: "Visita técnica", subtitulo: visita?.nomeDaUnidade) {
                if let score {
                    Selo(texto: "\(score.respondidos)/\(score.total)", tom: .info,
                         descricao: "\(score.respondidos) de \(score.total) itens respondidos")
                }
            }

            if let visita, let roteiro {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                            Text("\(score?.respondidos ?? 0) de \(roteiro.itens.count) itens · \(roteiro.nome)")
                                .font(Tipografia.corpoMenor)
                                .foregroundStyle(cores.tinta2)
                            BarraDeProgresso(
                                progresso: Double(score?.respondidos ?? 0) / Double(max(roteiro.itens.count, 1))
                            )
                        }
                        .padding(Medidas.margem)

                        Regua(forte: true)

                        ForEach(roteiro.blocos, id: \.self) { bloco in
                            let itens = roteiro.itens(doBloco: bloco)
                            let respondidos = itens.filter { visita.respostas[$0.id] != nil }.count

                            HStack {
                                RotuloMono(bloco)
                                Spacer()
                                Text("\(respondidos)/\(itens.count)")
                                    .font(Tipografia.monoMiudo)
                                    .foregroundStyle(cores.tinta3)
                                    .accessibilityLabel("\(respondidos) de \(itens.count) respondidos")
                            }
                            .padding(.horizontal, Medidas.margem)
                            .padding(.vertical, Medidas.espaco)
                            .accessibilityElement(children: .combine)
                            .accessibilityAddTraits(.isHeader)

                            ForEach(itens) { item in
                                NavigationLink {
                                    TelaItemDoRoteiro(visitaId: visitaId, itemId: item.id)
                                } label: {
                                    LinhaDeLista(
                                        titulo: item.titulo,
                                        detalhe: item.normaReferencia,
                                        marcador: cor(de: visita.respostas[item.id]?.resposta)
                                    ) {
                                        Selo(
                                            texto: rotulo(de: visita.respostas[item.id]?.resposta),
                                            tom: tom(de: visita.respostas[item.id]?.resposta),
                                            descricao: descricao(de: visita.respostas[item.id]?.resposta)
                                        )
                                    }
                                }
                                .buttonStyle(.plain)
                                Regua()
                            }
                        }

                        if !visita.itensExtras.isEmpty {
                            HStack {
                                RotuloMono(blocoDeExtras)
                                Spacer()
                                Text("fora da nota")
                                    .font(Tipografia.monoMiudo)
                                    .foregroundStyle(cores.tinta3)
                            }
                            .padding(.horizontal, Medidas.margem)
                            .padding(.vertical, Medidas.espaco)

                            ForEach(visita.itensExtras.sorted { $0.ordem < $1.ordem }) { item in
                                NavigationLink {
                                    TelaItemDoRoteiro(visitaId: visitaId, itemId: item.id)
                                } label: {
                                    LinhaDeLista(
                                        titulo: item.titulo,
                                        detalhe: nil,
                                        marcador: cor(de: visita.respostas[item.id]?.resposta)
                                    ) {
                                        Selo(
                                            texto: rotulo(de: visita.respostas[item.id]?.resposta),
                                            tom: tom(de: visita.respostas[item.id]?.resposta),
                                            descricao: descricao(de: visita.respostas[item.id]?.resposta)
                                        )
                                    }
                                }
                                .buttonStyle(.plain)
                                Regua()
                            }
                        }

                        VStack(spacing: Medidas.espacoCurto) {
                            NavigationLink {
                                TelaEncerramento(visitaId: visitaId)
                            } label: {
                                Text("Encerrar visita")
                                    .font(Tipografia.botao)
                                    .foregroundStyle(score?.completo == true ? .white : cores.tinta4)
                                    .padding(.vertical, 10)
                                    .frame(maxWidth: .infinity)
                                    .frame(minHeight: Medidas.alvoDeToque)
                                    .background(
                                        score?.completo == true ? cores.acento : cores.papel3,
                                        in: RoundedRectangle(cornerRadius: Medidas.raio2)
                                    )
                            }
                            .disabled(score?.completo != true)

                            if score?.completo != true {
                                Text(
                                    "Faltam \(score?.naoRespondidos ?? 0) itens. O relatório só é gerado com o roteiro completo."
                                )
                                .font(Tipografia.miudo)
                                .foregroundStyle(cores.tinta3)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }
                        .padding(Medidas.margem)
                    }
                    .larguraDeLeitura()
                }
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
        .onAppear { carregar() }
    }

    private func carregar() {
        let repositorio = Repositorio(contexto: contexto)
        guard let local = repositorio.visita(visitaId) else { return }
        visita = local.dominio
        roteiro = repositorio.roteiro(Id(local.roteiroId))
    }

    private func rotulo(de resposta: RespostaDeItem?) -> String {
        switch resposta {
        case .conforme: "conforme"
        case .naoConforme: "não conf."
        case .naoSeAplica: "N/A"
        case .registrado: "registrado"
        case nil: "responder"
        }
    }

    /// O que o VoiceOver lê no selo: "N/A" e "não conf." por extenso.
    private func descricao(de resposta: RespostaDeItem?) -> String {
        switch resposta {
        case .conforme: "conforme"
        case .naoConforme: "não conforme"
        case .naoSeAplica: "não se aplica"
        case .registrado: "registrado"
        case nil: "ainda não respondido"
        }
    }

    private func tom(de resposta: RespostaDeItem?) -> TomDeSelo {
        switch resposta {
        case .conforme: .ok
        case .naoConforme: .critico
        case .naoSeAplica, .registrado: .neutro
        case nil: .info
        }
    }

    private func cor(de resposta: RespostaDeItem?) -> Color {
        switch resposta {
        case .conforme: cores.ok
        case .naoConforme: cores.critico
        case .naoSeAplica, .registrado: cores.tinta4
        case nil: cores.linha
        }
    }
}

/// Comparativo entre as duas últimas visitas.
///
/// A linha que importa é a da reincidência: item não conforme em duas visitas
/// seguidas significa que houve apontamento, houve prazo, e nada mudou. É o pior
/// achado de uma inspeção e o que ninguém encontra folheando dois PDFs de
/// quarenta e oito itens.
private struct BlocoDeComparativo: View {
    @Environment(\.cores) private var cores
    let comparativo: ComparativoDeVisitas
    let serie: [PontoDeConformidade]

    /// Cinco linhas cabem sem empurrar o histórico para fora da primeira dobra.
    private static let limiteDeReincidentes = 5

    var body: some View {
        VStack(alignment: .leading, spacing: Medidas.espaco) {
            TituloDeSecao(titulo: "Comparativo entre visitas") {
                Selo(texto: comparativo.tendencia.rotulo.lowercased(), tom: tom)
            }

            Text(comparativo.resumo())
                .font(Tipografia.cabecalhoDeLinha)
                .foregroundStyle(cor)
                .fixedSize(horizontal: false, vertical: true)

            if serie.count > 1 {
                SerieDeConformidade(serie: serie)
            }

            // Três números lado a lado; com letra grande, um embaixo do outro.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Medidas.espacoLongo) { contagens }
                VStack(alignment: .leading, spacing: 0) { contagens }
            }

            if !comparativo.reincidentes.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Continua não conforme:")
                        .font(Tipografia.corpoMenor)
                        .foregroundStyle(cores.critico)
                    ForEach(comparativo.reincidentes.prefix(Self.limiteDeReincidentes)) { item in
                        Text("· \(item.bloco) — \(item.titulo)")
                            .font(Tipografia.corpoMenor)
                            .foregroundStyle(cores.tinta2)
                            .lineLimit(2)
                    }
                    if comparativo.reincidentes.count > Self.limiteDeReincidentes {
                        Text(
                            "e mais \(comparativo.reincidentes.count - Self.limiteDeReincidentes) "
                                + "no relatório da visita"
                        )
                        .font(Tipografia.monoMiudo)
                        .foregroundStyle(cores.tinta3)
                    }
                }
            }

            if let pior = comparativo.blocosQuePioraram.first {
                Text("Maior queda: \(pior.rotulo())")
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.atencao)
                    .lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Medidas.margem)
    }

    @ViewBuilder
    private var contagens: some View {
        CampoDeLeitura(
            rotulo: "Reincidentes", valor: "\(comparativo.reincidentes.count)", mono: true
        )
        CampoDeLeitura(
            rotulo: "Resolvidos", valor: "\(comparativo.resolvidos.count)", mono: true
        )
        CampoDeLeitura(rotulo: "Novos", valor: "\(comparativo.novos.count)", mono: true)
    }

    private var tom: TomDeSelo {
        switch comparativo.tendencia {
        case .melhorou: .ok
        case .piorou: .critico
        case .estavel: .neutro
        case .semBase: .info
        }
    }

    private var cor: Color {
        switch comparativo.tendencia {
        case .melhorou: cores.ok
        case .piorou: cores.critico
        default: cores.tinta
        }
    }
}

/// As últimas visitas encerradas, em barras.
///
/// Seis pontos no máximo, porque é a série que cabe na largura de um celular sem
/// virar traço. A altura é proporcional ao score e nunca zero: uma barra ausente
/// pareceria visita sem registro, e não visita com score baixo.
private struct SerieDeConformidade: View {
    @Environment(\.cores) private var cores
    let serie: [PontoDeConformidade]

    /// Barra de 6pt no score zero até 56pt no score cheio.
    private static let alturaMinima: CGFloat = 6
    private static let alturaPorPonto: CGFloat = 0.5

    var body: some View {
        HStack(alignment: .bottom, spacing: 6) {
            ForEach(serie) { ponto in
                VStack(spacing: 4) {
                    Text("\(ponto.percentual)%")
                        .font(Tipografia.monoMiudo)
                        .foregroundStyle(cores.tinta3)
                        .lineLimit(1)
                    RoundedRectangle(cornerRadius: 2)
                        .fill(cor(ponto))
                        .frame(height: Self.alturaMinima + CGFloat(ponto.percentual) * Self.alturaPorPonto)
                }
                .frame(maxWidth: .infinity)
            }
        }
        // O gráfico vira uma frase: as barras não dizem nada ao VoiceOver.
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "Conformidade das últimas visitas: " + serie.map { "\($0.percentual)%" }.joined(separator: ", ")
        )
    }

    private func cor(_ ponto: PontoDeConformidade) -> Color {
        switch ponto.faixa {
        case .critica: cores.critico
        case .atencao: cores.atencao
        default: cores.ok
        }
    }
}
