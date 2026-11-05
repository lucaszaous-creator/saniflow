import Charts
import SwiftData
import SwiftUI
import SaniflowKit

/// Temperaturas — rotina por turno, com faixa por equipamento.
///
/// Cada linha diz três coisas: qual a faixa, qual foi a última leitura e se falta
/// medir neste turno. Um desvio abre a exigência de ação corretiva na mesma tela,
/// porque desvio registrado sem correção registrada é meio registro.
struct TelaTemperaturas: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(Rota.self) private var rota

    @State private var equipamentos: [Equipamento] = []
    @State private var medicoes: [MedicaoDeTemperatura] = []
    @State private var resfriamentos: [Resfriamento] = []
    @State private var medindo: Id?
    @State private var leitura = ""
    @State private var corrigindo: Id?
    @State private var correcao = ""

    private var turno: Turno { Turno.de(hora: Calendar.brasileiro.component(.hour, from: .now)) }

    private var pendentes: Set<Id> {
        Set(
            RotinaDeMedicao
                .pendencias(equipamentos: equipamentos, medicoesDoDia: medicoes, turnoCorrente: turno)
                .map(\.equipamentoId)
        )
    }

    private var desvios: Int {
        equipamentos.filter { ultimaLeitura(de: $0)?.pendente == true }.count
    }

    /// Equipamentos que ainda não têm nenhuma leitura. Sem leitura não é "em
    /// dia": ninguém sabe a temperatura deles.
    private var semLeitura: Int {
        equipamentos.filter { ultimaLeitura(de: $0) == nil }.count
    }

    /// A ordem é a da urgência, e não a do cadastro.
    ///
    /// Quem abre a tela quer saber o que está fora da faixa e o que falta medir
    /// neste turno; ordem de cadastro põe isso no meio de uma lista de doze
    /// equipamentos em dia. Desvio primeiro, pendente depois, o resto por nome.
    private var porUrgencia: [Equipamento] {
        equipamentos.sorted { a, b in
            let (da, db) = (ultimaLeitura(de: a)?.pendente == true, ultimaLeitura(de: b)?.pendente == true)
            if da != db { return da }
            let (pa, pb) = (pendentes.contains(a.id), pendentes.contains(b.id))
            if pa != pb { return pa }
            return a.nome.localizedStandardCompare(b.nome) == .orderedAscending
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Temperaturas",
                subtitulo: "Turno da \(turno.rotulo.lowercased())"
            ) {
                if desvios > 0 {
                    Selo(texto: desvios == 1 ? "1 desvio" : "\(desvios) desvios", tom: .critico,
                         descricao: desvios == 1 ? "1 equipamento fora da faixa" : "\(desvios) equipamentos fora da faixa")
                } else if semLeitura > 0 {
                    Selo(texto: "\(semLeitura) sem leitura", tom: .neutro,
                         descricao: semLeitura == 1 ? "1 equipamento sem leitura" : "\(semLeitura) equipamentos sem leitura")
                } else if !equipamentos.isEmpty {
                    Selo(texto: "em dia", tom: .ok, descricao: "Todos os equipamentos na faixa")
                }
            }

            ScrollView {
                LazyVStack(spacing: 16) {
                    if !resfriamentos.isEmpty {
                        Cartao(preenchimento: 18) {
                            TituloDeSecao(titulo: "Processos em andamento")
                                .padding(.bottom, 14)

                            VStack(spacing: Medidas.espacoCurto) {
                                ForEach(resfriamentos) { resfriamento in
                                    NavigationLink(value: Rota.Destino.resfriamento(resfriamento.id)) {
                                        linhaDeResfriamento(resfriamento)
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }

                    Cartao(preenchimento: 18) {
                        TituloDeSecao(titulo: "Equipamentos")
                            .padding(.bottom, 14)

                        VStack(spacing: Medidas.espacoCurto) {
                            ForEach(porUrgencia) { equipamento in
                                linhaDeEquipamento(equipamento)
                            }
                        }
                    }

                    VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                        BotaoSecundario(texto: "Iniciar resfriamento") { iniciarResfriamento() }
                        Text(UIDevice.current.userInterfaceIdiom == .pad
                            ? "O cronômetro continua contando com a tela apagada e aparece na tela de bloqueio."
                            : "O cronômetro continua contando com a tela apagada e aparece na Dynamic Island.")
                            .font(Tipografia.miudo)
                            .foregroundStyle(cores.tinta3)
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

    @ViewBuilder
    private func linhaDeResfriamento(_ resfriamento: Resfriamento) -> some View {
        let estado = AnaliseDeResfriamento.estado(de: resfriamento, agora: .now)

        HStack(spacing: Medidas.espaco) {
            QuadroDeIcone(icone: "snowflake", tom: .info)
            VStack(alignment: .leading, spacing: 2) {
                Text(resfriamento.nomeDoProduto)
                    .font(Tipografia.cabecalhoDeLinha)
                    .foregroundStyle(cores.tinta)
                Text(
                    "\(FormatoBr.temperatura(estado.temperaturaAtual)) · alvo "
                        + FormatoBr.temperatura(estado.temperaturaAlvo)
                )
                .font(Tipografia.miudo)
                .foregroundStyle(cores.tinta3)
            }
            Spacer()
            Text(estado.rotuloDoRestante)
                .font(Tipografia.monoForte)
                .foregroundStyle(estado.situacao == .estourado ? cores.critico : cores.acento)
                .lineLimit(1)
                .fixedSize()
        }
        .padding(.horizontal, Medidas.espaco)
        .padding(.vertical, 10)
        .frame(minHeight: 64)
        // Resfriamento é processo, não desvio. Em branco, no meio das linhas
        // brancas dos equipamentos, a pessoa o procurava duas vezes.
        .background(cores.infoFundo, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    /// Desvio manda; depois a pendência do turno; depois se já há leitura.
    private func tomDaLinha(ultima: MedicaoDeTemperatura?, pendente: Bool) -> TomDeSelo {
        if ultima?.desvio == true { return .critico }
        if pendente { return .atencao }
        return ultima != nil ? .ok : .neutro
    }

    @ViewBuilder
    private func linhaDeEquipamento(_ equipamento: Equipamento) -> some View {
        let ultima = ultimaLeitura(de: equipamento)
        let pendente = pendentes.contains(equipamento.id)

        VStack(spacing: 0) {
            Button {
                medindo = medindo == equipamento.id ? nil : equipamento.id
                leitura = ""
            } label: {
                // Três colunas alinhadas, sem selo: o estado sai pela barra
                // lateral e pelo fundo tonal, o que libera a direita para a
                // leitura em mono — a coluna que a cozinha varre na vertical.
                LinhaDeEquipamento(
                    nome: equipamento.nome,
                    faixa: equipamento.faixa.rotulo,
                    leitura: ultima.map { FormatoBr.temperatura($0.leitura) } ?? "sem leitura",
                    tom: tomDaLinha(ultima: ultima, pendente: pendente),
                    barra: estadoDaBarra(faixa: equipamento.faixa, ultima: ultima),
                    preenchimento: ultima.map { Self.posicao(de: $0.leitura, em: equipamento.faixa) } ?? 0
                )
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(
                "\(equipamento.nome), faixa \(equipamento.faixa.rotulo), "
                    + (ultima.map { "última leitura \(FormatoBr.temperatura($0.leitura))" } ?? "sem leitura")
                    + (ultima?.desvio == true ? ", fora da faixa" : pendente ? ", leitura do turno pendente" : "")
            )
            .accessibilityHint(medindo == equipamento.id ? "Fecha o registro da leitura" : "Abre o registro da leitura")
            .accessibilityAddTraits(.isButton)

            if medindo == equipamento.id {
                VStack(spacing: Medidas.espacoCurto) {
                    CampoDeTextoSimples(valor: $leitura, dica: "Leitura em °C", numerico: true)
                    BotaoPrimario(
                        texto: "Registrar medição",
                        habilitado: Double(leitura.trocandoVirgula) != nil
                    ) { registrar(equipamento) }
                }
                .padding(.top, Medidas.espacoCurto)
                .padding(.bottom, Medidas.espaco)
            }

            if let ultima, ultima.pendente {
                VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                    // O desvio vem antes da instrução, como no Android: a Nota
                    // diz o que fazer, e ela só faz sentido depois de a pessoa
                    // saber o quanto está fora da faixa.
                    Text(
                        "Desvio de \(FormatoBr.temperatura(equipamento.faixa.desvioEmGraus(ultima.leitura), casas: 1)) "
                            + "fora da faixa. Registre a ação corretiva."
                    )
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.critico)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(cores.criticoFundo, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                            .stroke(cores.criticoBorda, lineWidth: 1)
                    )

                    Nota(
                        texto: "Ação corretiva exigida em \(equipamento.nome)",
                        tom: .atencao
                    )

                    if corrigindo == ultima.id {
                        CampoDeTextoSimples(
                            valor: $correcao, dica: "O que foi feito diante do desvio", linhas: 2
                        )
                        BotaoPrimario(
                            texto: "Salvar ação corretiva", habilitado: !correcao.isEmpty
                        ) { salvarAcaoCorretiva(ultima) }
                    } else {
                        BotaoSecundario(texto: "Registrar ação corretiva") { corrigindo = ultima.id }
                    }
                }
                .padding(.top, Medidas.espacoCurto)
                .padding(.bottom, Medidas.espaco)
            }
        }
    }

    /// Cor da barra: fora da faixa em `coral`, perto do limite em `ambar`, na
    /// faixa em `acento`, listrada quando ainda não há leitura.
    private func estadoDaBarra(
        faixa: FaixaTemperatura, ultima: MedicaoDeTemperatura?
    ) -> BarraDeTemperatura.Estado {
        guard let ultima else { return .semLeitura }
        if ultima.desvio { return .foraDaFaixa }
        return Self.pertoDoLimite(ultima.leitura, em: faixa) ? .pertoDoLimite : .naFaixa
    }

    /// Margem da escala desenhada além da faixa, em graus, quando a faixa só
    /// tem um dos limites (freezer, balcão quente).
    private static let folgaDaEscala: Double = 10

    /// Onde a leitura cai na escala desenhada: a faixa com um quarto de folga
    /// de cada lado, para que o fora da faixa encha a barra e o centro da faixa
    /// fique no meio dela. Só desenho; nada aqui decide estado.
    static func posicao(de leitura: Double, em faixa: FaixaTemperatura) -> Double {
        let inicio: Double
        let fim: Double
        switch (faixa.minimo, faixa.maximo) {
        case let (.some(minimo), .some(maximo)):
            let folga = max((maximo - minimo) / 4, 1)
            inicio = minimo - folga
            fim = maximo + folga
        case let (.none, .some(maximo)):
            inicio = maximo - folgaDaEscala
            fim = maximo + folgaDaEscala / 4
        case let (.some(minimo), .none):
            inicio = minimo - folgaDaEscala / 4
            fim = minimo + folgaDaEscala
        case (.none, .none):
            return 0.5
        }
        guard fim > inicio else { return 0.5 }
        return min(max((leitura - inicio) / (fim - inicio), 0), 1)
    }

    /// Dentro da faixa, mas no décimo mais próximo de um dos limites.
    static func pertoDoLimite(_ leitura: Double, em faixa: FaixaTemperatura) -> Bool {
        guard let minimo = faixa.minimo, let maximo = faixa.maximo, maximo > minimo else {
            return false
        }
        let margem = (maximo - minimo) * 0.1
        return leitura - minimo < margem || maximo - leitura < margem
    }

    private func ultimaLeitura(de equipamento: Equipamento) -> MedicaoDeTemperatura? {
        medicoes
            .filter { $0.equipamentoId == equipamento.id }
            .max { $0.autoria.em < $1.autoria.em }
    }

    private func carregar() {
        guard let unidade = sessao.unidadeAtual else { return }
        let repositorio = Repositorio(contexto: contexto)
        equipamentos = repositorio.equipamentos(daUnidade: unidade)
        medicoes = repositorio.medicoes(daUnidade: unidade, em: .now)
        resfriamentos = repositorio.resfriamentosAtivos(daUnidade: unidade)
    }

    private func registrar(_ equipamento: Equipamento) {
        guard let unidade = sessao.unidadeAtual,
              let valor = Double(leitura.trocandoVirgula)
        else { return }

        Repositorio(contexto: contexto).registrarMedicao(
            unidadeId: unidade, equipamento: equipamento, leitura: valor, autoria: sessao.autoria()
        )
        medindo = nil
        leitura = ""
        carregar()
    }

    private func salvarAcaoCorretiva(_ medicao: MedicaoDeTemperatura) {
        guard let unidade = sessao.unidadeAtual else { return }
        Repositorio(contexto: contexto).registrarAcaoCorretiva(
            medicaoId: medicao.id, unidadeId: unidade, descricao: correcao, autoria: sessao.autoria()
        )
        corrigindo = nil
        correcao = ""
        carregar()
    }

    private func iniciarResfriamento() {
        guard let unidade = sessao.unidadeAtual else { return }

        guard let resfriamento = Repositorio(contexto: contexto).iniciarResfriamento(
            unidadeId: unidade,
            loteId: nil,
            nomeDoProduto: "Preparação quente",
            codigoDoLote: nil,
            temperaturaInicial: 80,
            autoria: sessao.autoria()
        ) else { return }

        if let atividade = GerenteDeAtividades.compartilhado.iniciarResfriamento(
            resfriamento, nomeDaUnidade: sessao.nomeDaUnidadeAtual
        ) {
            Repositorio(contexto: contexto)
                .resfriamentoLocal(resfriamento.id)?.atividadeAoVivo = atividade
        }

        carregar()
        rota.pilha = [.resfriamento(resfriamento.id)]
    }
}

/// Curva de resfriamento.
///
/// A mesma informação que aparece na Live Activity: temperatura atual, tempo
/// restante e a curva medida até agora. A projeção avisa quando o ritmo não vai
/// dar conta do limite — antes de estourar, e não depois.
struct TelaResfriamento: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    let resfriamentoId: Id

    @State private var resfriamento: Resfriamento?
    @State private var leitura = ""
    @State private var agora = Date.now

    // O relógio da tela avança sozinho: um cronômetro que só atualiza ao tocar
    // não é cronômetro.
    private let relogio = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        VStack(spacing: 0) {
            if let resfriamento {
                let estado = AnaliseDeResfriamento.estado(de: resfriamento, agora: agora)

                CabecalhoDeTela(titulo: "Resfriamento", subtitulo: resfriamento.nomeDoProduto) {
                    Selo(texto: estado.situacao.rotulo.lowercased(), tom: tom(de: estado.situacao))
                }

                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        cabecalho(resfriamento, estado)
                        Regua(forte: true)
                        curva(resfriamento)
                        Regua()
                        campos(resfriamento)
                        if resfriamento.concluidoEm == nil { acoes() }
                    }
                    .larguraDeLeitura()
                }
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .onReceive(relogio) { _ in agora = .now }
        .task { carregar() }
    }

    @ViewBuilder
    private func cabecalho(
        _ resfriamento: Resfriamento,
        _ estado: AnaliseDeResfriamento.Estado
    ) -> some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            HStack(alignment: .lastTextBaseline, spacing: Medidas.espacoCurto) {
                Text(FormatoBr.temperatura(estado.temperaturaAtual))
                    .font(Tipografia.monoGrande)
                    .foregroundStyle(estado.alcancouAlvo ? cores.ok : cores.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .layoutPriority(1)
                Text("alvo \(FormatoBr.temperatura(estado.temperaturaAlvo))")
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.tinta3)
            }

            HStack(alignment: .lastTextBaseline, spacing: Medidas.espacoCurto) {
                Text(estado.rotuloDoRestante)
                    .font(Tipografia.monoMedio)
                    .foregroundStyle(estado.situacao == .estourado ? cores.critico : cores.acento)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .layoutPriority(1)
                Text("restantes · limite \(resfriamento.limiteEmHoras)h")
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.tinta3)
            }

            BarraDeProgresso(
                progresso: estado.progresso,
                cor: estado.alcancouAlvo ? cores.ok : cores.acento
            )

            if AnaliseDeResfriamento.vaiEstourar(resfriamento, agora: agora) {
                Text(
                    "No ritmo atual o processo não chega ao alvo dentro do limite. "
                        + "Considere fracionar em porções menores ou usar o resfriador rápido."
                )
                .font(Tipografia.miudo)
                .foregroundStyle(cores.atencao)
            }
        }
        .padding(Medidas.margem)
    }

    /// Desenho da curva com Swift Charts.
    ///
    /// A linha do alvo entra como régua: o que interessa não é a temperatura em si,
    /// é a distância dela até o alvo dentro do tempo.
    @ViewBuilder
    private func curva(_ resfriamento: Resfriamento) -> some View {
        let pontos = [
            LeituraDeResfriamento(
                em: resfriamento.iniciadoEm, temperatura: resfriamento.temperaturaInicial
            )
        ] + resfriamento.leituras

        VStack(alignment: .leading, spacing: Medidas.espaco) {
            RotuloMono("Curva medida")

            Chart {
                ForEach(Array(pontos.enumerated()), id: \.offset) { _, ponto in
                    LineMark(x: .value("Hora", ponto.em), y: .value("Temperatura", ponto.temperatura))
                        .foregroundStyle(cores.acento)
                    PointMark(x: .value("Hora", ponto.em), y: .value("Temperatura", ponto.temperatura))
                        .foregroundStyle(cores.acento)
                }
                RuleMark(y: .value("Alvo", resfriamento.temperaturaAlvo))
                    .foregroundStyle(cores.linha)
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [3, 3]))
            }
            .chartYScale(domain: (resfriamento.temperaturaAlvo - 2)...(resfriamento.temperaturaInicial + 2))
            .frame(height: 140)
        }
        .padding(Medidas.margem)
    }

    @ViewBuilder
    private func campos(_ resfriamento: Resfriamento) -> some View {
        VStack(spacing: 0) {
            CampoDeLeitura(rotulo: "Início", valor: FormatoBr.hora(resfriamento.iniciadoEm), mono: true)
            Regua()
            CampoDeLeitura(rotulo: "Leituras", valor: "\(resfriamento.leituras.count)", mono: true)
            if let codigo = resfriamento.codigoDoLote {
                Regua()
                CampoDeLeitura(rotulo: "Lote", valor: codigo, mono: true)
            }
        }
        .padding(.horizontal, Medidas.margem)
    }

    @ViewBuilder
    private func acoes() -> some View {
        VStack(spacing: Medidas.espacoCurto) {
            CampoDeTextoSimples(valor: $leitura, dica: "Temperatura medida em °C", numerico: true)

            BotaoPrimario(
                texto: "Registrar medição",
                habilitado: Double(leitura.trocandoVirgula) != nil
            ) { medir(concluindo: false) }

            BotaoSecundario(
                texto: "Concluir resfriamento",
                habilitado: Double(leitura.trocandoVirgula) != nil
            ) { medir(concluindo: true) }

            Text("Concluir grava a última leitura e encerra o processo. A curva inteira fica no histórico do lote.")
                .font(Tipografia.miudo)
                .foregroundStyle(cores.tinta3)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(Medidas.margem)
    }

    private func tom(de situacao: AnaliseDeResfriamento.Situacao) -> TomDeSelo {
        switch situacao {
        case .emAndamento: .info
        case .concluidoNoPrazo: .ok
        default: .critico
        }
    }

    private func carregar() {
        resfriamento = Repositorio(contexto: contexto).resfriamentoLocal(resfriamentoId)?.dominio
    }

    private func medir(concluindo: Bool) {
        guard let valor = Double(leitura.trocandoVirgula) else { return }

        let atualizado = Repositorio(contexto: contexto).medirResfriamento(
            resfriamentoId: resfriamentoId,
            temperatura: valor,
            autoria: sessao.autoria(),
            concluindo: concluindo
        )
        leitura = ""
        carregar()

        guard let atualizado else { return }
        Task {
            if concluindo {
                await GerenteDeAtividades.compartilhado.encerrarResfriamento(atualizado)
            } else {
                await GerenteDeAtividades.compartilhado.atualizarResfriamento(atualizado)
            }
        }
    }
}

extension String {
    /// Aceita vírgula e o sinal de menos tipográfico que o teclado brasileiro produz.
    var trocandoVirgula: String {
        trimmingCharacters(in: .whitespaces)
            .replacingOccurrences(of: ",", with: ".")
            .replacingOccurrences(of: "−", with: "-")
    }
}
