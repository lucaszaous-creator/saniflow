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

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Visitas",
                subtitulo: "Roteiro preenchido offline, item a item"
            )

            ScrollView {
                LazyVStack(spacing: 0) {
                    BotaoPrimario(texto: "Iniciar visita técnica") { abrirNova() }
                        .padding(Medidas.margem)

                    Regua(forte: true)

                    HStack {
                        RotuloMono("Histórico")
                        Spacer()
                    }
                    .padding(.horizontal, Medidas.margem)
                    .padding(.vertical, Medidas.espaco)

                    if visitas.isEmpty {
                        EstadoVazio(
                            titulo: "Nenhuma visita nesta unidade",
                            detalhe: "A primeira visita cria a linha de base de conformidade para comparar as próximas."
                        )
                    } else {
                        ForEach(visitas) { visita in
                            NavigationLink(value: Rota.Destino.checklist(visita.id)) {
                                LinhaDeLista(
                                    titulo: visita.nomeDoRoteiro,
                                    detalhe: "\(FormatoBr.data(visita.iniciadaEm)) · \(visita.respostas.count) itens respondidos",
                                    marcador: emAndamento(visita) ? cores.atencao : cores.ok
                                ) {
                                    Selo(
                                        texto: visita.situacao.rotulo.lowercased(),
                                        tom: emAndamento(visita) ? .atencao : .ok
                                    )
                                }
                            }
                            .buttonStyle(.plain)
                            Regua()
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

    private func emAndamento(_ visita: Visita) -> Bool {
        visita.situacao == .emAndamento || visita.situacao == .rascunho
    }

    private func carregar() {
        guard let unidade = sessao.unidadeAtual else { return }
        visitas = Repositorio(contexto: contexto).visitas(daUnidade: unidade)
    }

    private func abrirNova() {
        guard let unidade = sessao.unidadeAtual else { return }
        let repositorio = Repositorio(contexto: contexto)
        let roteiro = repositorio.roteiro(RoteiroRdc216.roteiro().id) ?? RoteiroRdc216.roteiro()

        let visita = repositorio.abrirVisita(
            unidadeId: unidade,
            nomeDaUnidade: sessao.nomeDaUnidadeAtual,
            roteiro: roteiro,
            autoria: sessao.autoria()
        )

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
                    Selo(texto: "\(score.respondidos)/\(score.total)", tom: .info)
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
                            }
                            .padding(.horizontal, Medidas.margem)
                            .padding(.vertical, Medidas.espaco)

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
                                            tom: tom(de: visita.respostas[item.id]?.resposta)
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
                                    .frame(maxWidth: .infinity)
                                    .frame(height: Medidas.alvoDeToque)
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
        case nil: "responder"
        }
    }

    private func tom(de resposta: RespostaDeItem?) -> TomDeSelo {
        switch resposta {
        case .conforme: .ok
        case .naoConforme: .critico
        case .naoSeAplica: .neutro
        case nil: .info
        }
    }

    private func cor(de resposta: RespostaDeItem?) -> Color {
        switch resposta {
        case .conforme: cores.ok
        case .naoConforme: cores.critico
        case .naoSeAplica: cores.tinta4
        case nil: cores.linha
        }
    }
}
