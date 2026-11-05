import SwiftData
import SwiftUI
import SaniflowKit

/// Agenda — o roteiro do dia por profissional e por unidade.
///
/// O calendário marca os dias que têm compromisso e o dia de hoje. Abaixo dele, a
/// lista do dia escolhido. É a tela que a nutricionista abre no carro, antes de
/// entrar no estabelecimento.
struct TelaAgenda: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var diaEscolhido = Date.now
    @State private var doMes: [Compromisso] = []

    private let calendario = Calendar.brasileiro

    private static let meses = [
        "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
        "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
    ]

    private var doDia: [Compromisso] {
        doMes.filter { calendario.isDate($0.quando, inSameDayAs: diaEscolhido) }
    }

    private var diasComCompromisso: Set<Int> {
        Set(doMes.map { calendario.component(.day, from: $0.quando) })
    }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Agenda",
                subtitulo: "\(Self.meses[calendario.component(.month, from: diaEscolhido) - 1]) "
                    + "\(calendario.component(.year, from: diaEscolhido))"
            )

            ScrollView {
                LazyVStack(spacing: 0) {
                    HStack {
                        Button("‹ anterior") { mudarMes(-1) }
                        Spacer()
                        Button("seguinte ›") { mudarMes(1) }
                    }
                    .font(Tipografia.botao)
                    .foregroundStyle(cores.acento)
                    .padding(.horizontal, Medidas.margem)
                    .padding(.vertical, Medidas.espacoCurto)

                    calendarioDoMes
                    Regua(forte: true)

                    HStack {
                        RotuloMono(
                            "\(FormatoBr.data(diaEscolhido)) · \(doDia.count) compromisso(s)"
                        )
                        Spacer()
                    }
                    .padding(.horizontal, Medidas.margem)
                    .padding(.vertical, Medidas.espaco)

                    if doDia.isEmpty {
                        EstadoVazio(
                            titulo: "Nenhum compromisso neste dia",
                            detalhe: "Visitas recorrentes contratuais aparecem aqui automaticamente."
                        )
                    } else {
                        ForEach(doDia) { compromisso in
                            LinhaDeLista(
                                titulo: "\(FormatoBr.hora(compromisso.quando)) · \(compromisso.tipo.rotulo)",
                                detalhe: compromisso.nomeDaUnidade,
                                marcador: cor(de: compromisso.situacao)
                            ) {
                                Selo(
                                    texto: compromisso.situacao.rotulo.lowercased(),
                                    tom: tom(de: compromisso.situacao)
                                )
                            }
                            Regua()
                        }
                    }
                }
                .larguraDeLeitura()
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
    }

    private var calendarioDoMes: some View {
        let primeiroDoMes = calendario.date(
            from: calendario.dateComponents([.year, .month], from: diaEscolhido)
        ) ?? diaEscolhido
        // Domingo abre a semana, como no calendário brasileiro.
        let deslocamento = calendario.component(.weekday, from: primeiroDoMes) - 1
        let diasNoMes = calendario.range(of: .day, in: .month, for: primeiroDoMes)?.count ?? 30
        let semanas = Int(ceil(Double(deslocamento + diasNoMes) / 7))

        return VStack(spacing: 4) {
            HStack {
                ForEach(["D", "S", "T", "Q", "Q", "S", "S"], id: \.self) { letra in
                    Text(letra)
                        .font(Tipografia.monoMiudo)
                        .foregroundStyle(cores.tinta3)
                        .frame(maxWidth: .infinity)
                }
            }

            ForEach(0..<semanas, id: \.self) { semana in
                HStack(spacing: 2) {
                    ForEach(0..<7, id: \.self) { coluna in
                        let numero = semana * 7 + coluna - deslocamento + 1
                        if numero >= 1 && numero <= diasNoMes {
                            diaDoCalendario(numero, primeiroDoMes: primeiroDoMes)
                        } else {
                            Color.clear.aspectRatio(1, contentMode: .fit).frame(maxWidth: .infinity)
                        }
                    }
                }
            }
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.bottom, Medidas.espaco)
    }

    @ViewBuilder
    private func diaDoCalendario(_ numero: Int, primeiroDoMes: Date) -> some View {
        let data = calendario.date(byAdding: .day, value: numero - 1, to: primeiroDoMes) ?? primeiroDoMes
        let escolhido = calendario.isDate(data, inSameDayAs: diaEscolhido)
        let hoje = calendario.isDateInToday(data)
        let temCompromisso = diasComCompromisso.contains(numero)

        Button { diaEscolhido = data } label: {
            VStack(spacing: 2) {
                Text("\(numero)")
                    .font(Tipografia.monoMiudo)
                    .foregroundStyle(escolhido ? .white : (hoje ? cores.acento : cores.tinta2))
                if temCompromisso {
                    RoundedRectangle(cornerRadius: 1)
                        .fill(escolhido ? Color.white : cores.acento)
                        .frame(width: 10, height: 3)
                } else {
                    Color.clear.frame(height: 3)
                }
            }
            .frame(maxWidth: .infinity)
            .aspectRatio(1, contentMode: .fit)
            .background(
                escolhido ? cores.acento : .clear,
                in: RoundedRectangle(cornerRadius: Medidas.raio2)
            )
        }
        .buttonStyle(.plain)
    }

    private func cor(de situacao: SituacaoCompromisso) -> Color {
        switch situacao {
        case .concluida: cores.ok
        case .cancelada: cores.tinta4
        default: cores.acento
        }
    }

    private func tom(de situacao: SituacaoCompromisso) -> TomDeSelo {
        switch situacao {
        case .concluida: .ok
        case .cancelada: .neutro
        default: .info
        }
    }

    private func mudarMes(_ deslocamento: Int) {
        diaEscolhido = calendario.date(byAdding: .month, value: deslocamento, to: diaEscolhido) ?? diaEscolhido
        carregar()
    }

    private func carregar() {
        guard let profissional = sessao.profissionalId,
              let inicio = calendario.date(
                  from: calendario.dateComponents([.year, .month], from: diaEscolhido)
              ),
              let fim = calendario.date(byAdding: .month, value: 1, to: inicio)
        else { return }

        doMes = Repositorio(contexto: contexto)
            .compromissos(doProfissional: profissional, entre: inicio, e: fim)
    }
}

/// Lista de fichas técnicas da unidade.
struct TelaFichas: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var fichas: [FichaTecnica] = []

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Fichas técnicas",
                subtitulo: "Rendimento, porcionamento e custo por porção"
            )

            if fichas.isEmpty {
                EstadoVazio(
                    titulo: "Nenhuma ficha nesta unidade",
                    detalhe: "As fichas técnicas são cadastradas no painel web e chegam pela sincronização."
                )
                Spacer()
            } else {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(fichas) { ficha in
                            NavigationLink { TelaFichaTecnica(fichaId: ficha.id) } label: {
                                LinhaDeLista(
                                    titulo: ficha.nome,
                                    detalhe: "\(ficha.porcoes) porções · \(ficha.rendimento.formatada()) · v\(ficha.versao)"
                                )
                            }
                            .buttonStyle(.plain)
                            Regua()
                        }
                    }
                    .larguraDeLeitura()
                }
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .task {
            guard let unidade = sessao.unidadeAtual else { return }
            fichas = Repositorio(contexto: contexto).fichas(daUnidade: unidade)
        }
    }
}
