import SwiftUI
import SaniflowKit

/// Treinamentos (item 12): a lista de cursos com a situação de cada um, as
/// lições, o questionário e o resultado.
///
/// Espelha `TelaTreinamentos.kt`. As lições e as perguntas vêm do pacote
/// (`site/portal/dados/treinamentos.json`) e abrem sem rede. A nota que vale é
/// a do servidor, que tem o gabarito. Sem rede, as respostas ficam guardadas
/// no aparelho e sobem na próxima vez que esta tela abrir com sinal; a pessoa
/// é avisada na hora. Atribuir curso e prazo é da gestão, no portal: aqui a
/// gestão faz os cursos como a equipe e vê o caminho para atribuir.
struct TelaTreinamentos: View {
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(BancoLocal.self) private var banco

    @State private var catalogo: CatalogoDeTreinamentos?
    @State private var semCatalogo = false
    @State private var estado = TreinamentosNoAparelho()
    @State private var aviso: String?
    @State private var buscando = false

    private var hoje: DataCivil { Treinamentos.hoje(estado.ultima, aparelho: DataCivil(.now)) }

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: "Treinamentos", subtitulo: "Cursos curtos de boas práticas")
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                if let aviso { AvisoDeGestao(texto: aviso, tom: .atencao) }
                if let catalogo {
                    resumo(catalogo)
                    if sessao.perfil.veCusto {
                        TextoDeApoio(texto: "Para atribuir cursos e prazos à equipe, use o portal, em Treinamentos. Aqui você faz os cursos como a equipe.")
                    }
                    if let atualizada = estado.atualizadaEm {
                        TextoDeApoio(texto: "Situação atualizada em \(FormatoDeGestao.dataEHora(atualizada))")
                    } else if buscando {
                        TextoDeApoio(texto: "Buscando sua situação…")
                    }
                    ForEach(Treinamentos.ordenados(catalogo, meus: estado.ultima, hoje: hoje)) { curso in
                        NavigationLink {
                            TelaCursoDeTreinamento(curso: curso) { recarregarLocal() }
                        } label: {
                            CartaoDoCurso(curso: curso, rotulo: Treinamentos.rotulo(estado.ultima?.situacao(curso.id), hoje: hoje),
                                          aguardando: estado.pendentes.contains { $0.cursoId == curso.id })
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("treinamento.\(curso.id)")
                    }
                    TextoDeApoio(texto: catalogo.aviso)
                } else if semCatalogo {
                    EstadoVazio(titulo: "Cursos indisponíveis", detalhe: "Atualize o aplicativo para receber os cursos.")
                }
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.bottom, Medidas.espacoLongo)
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .task { await sincronizar() }
        .refreshable { await sincronizar() }
    }

    /// O cartão escuro: quantos cursos pedem ação agora.
    private func resumo(_ catalogo: CatalogoDeTreinamentos) -> some View {
        let pedem = Treinamentos.pedemAcao(estado.ultima, hoje: hoje)
        let titulo = pedem == 0 ? "Nenhum curso pendente" : (pedem == 1 ? "1 curso pede ação" : "\(pedem) cursos pedem ação")
        return CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text(titulo)
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(Color.white)
                Text("Leia as lições e responda o questionário. A nota vale quando o servidor recebe as respostas.")
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                SeloNoite(texto: catalogo.cursos.count == 1 ? "1 curso" : "\(catalogo.cursos.count) cursos")
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func recarregarLocal() {
        estado = CopiasDeGestao.treinamentos(escopo: banco.escopo).estado()
        Task { await sincronizar() }
    }

    /// Primeiro o que ficou guardado sem rede (o servidor devolve o que já tinha
    /// se for repetição), depois a situação atual.
    private func sincronizar() async {
        if catalogo == nil {
            do { catalogo = try CatalogosEmpacotados.treinamentos() } catch { semCatalogo = true }
        }
        let local = CopiasDeGestao.treinamentos(escopo: banco.escopo)
        estado = local.estado()
        guard let api = ApiSaniflow.daConta(sessao) else {
            aviso = sessao.emDemonstracao
                ? "Na demonstração a situação é de exemplo e as respostas não são registradas."
                : "Entre com sua conta para ver seus treinamentos."
            return
        }
        buscando = true
        defer { buscando = false }
        var enviadas = 0
        var recusa: String?
        for tentativa in local.estado().pendentes {
            do {
                _ = try await api.enviarTentativa(tentativa)
                try? local.guardar(local.estado().semPendente(tentativa.id))
                enviadas += 1
            } catch {
                if ApiSaniflow.valeTentarDepois(error) { break }
                try? local.guardar(local.estado().semPendente(tentativa.id))
                recusa = ApiSaniflow.fraseDeFalha(error, semRede: "Uma tentativa guardada foi recusada pelo servidor.")
            }
        }
        if let meus = try? await api.baixarTreinamentos() {
            var novo = local.estado()
            novo.ultima = meus
            novo.atualizadaEm = .now
            try? local.guardar(novo)
        }
        estado = local.estado()
        aviso = fraseDoEnvio(enviadas: enviadas, recusa: recusa)
    }

    private func fraseDoEnvio(enviadas: Int, recusa: String?) -> String? {
        if let recusa { return recusa }
        let faltam = estado.pendentes.count
        if faltam > 0 {
            return faltam == 1 ? "1 questionário aguarda envio. Vai assim que houver internet."
                : "\(faltam) questionários aguardam envio. Vão assim que houver internet."
        }
        if enviadas > 0 { return enviadas == 1 ? "O questionário guardado foi enviado." : "Os \(enviadas) questionários guardados foram enviados." }
        if estado.atualizadaEm == nil { return "Sem conexão. A situação aparece depois da primeira vez com internet." }
        return nil
    }
}

/// Um curso na lista: título, resumo, duração e a situação.
private struct CartaoDoCurso: View {
    @Environment(\.cores) private var cores
    let curso: CursoDeTreinamento
    let rotulo: RotuloDoTreinamento
    let aguardando: Bool

    private var tom: TomDeSelo {
        switch rotulo.tom {
        case .ok: .ok
        case .atencao: .atencao
        case .critico: .critico
        case .neutro: .neutro
        }
    }

    private var situacaoFalada: String {
        if aguardando { return "aguardando envio" }
        return rotulo.texto + (rotulo.apoio.map { ", \($0)" } ?? "")
    }

    var body: some View {
        Cartao {
            HStack(alignment: .top, spacing: Medidas.espaco) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(curso.titulo)
                        .font(FonteDeGestao.cabecalho)
                        .foregroundStyle(cores.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(curso.resumo)
                        .font(FonteDeGestao.miudo)
                        .foregroundStyle(cores.tinta2)
                        .fixedSize(horizontal: false, vertical: true)
                    // Duração, lições e nota são contagens: em mono, como os dados do padrão.
                    Text("\(curso.duracaoMinutos) min · \(curso.licoes.count) lições · mínimo \(curso.notaMinima)%")
                        .font(FonteDeGestao.monoMiudo)
                        .foregroundStyle(cores.tinta3)
                    FluxoDeChips(espaco: 6) {
                        if aguardando {
                            Selo(texto: "Aguardando envio", tom: .info)
                        } else {
                            Selo(texto: rotulo.texto, tom: tom)
                        }
                        if !aguardando, let apoio = rotulo.apoio {
                            Text(apoio)
                                .font(FonteDeGestao.miudo)
                                .foregroundStyle(cores.tinta3)
                                .padding(.vertical, 4)
                        }
                    }
                    .padding(.top, 2)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(cores.tinta4)
                    .accessibilityHidden(true)
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(curso.titulo). \(situacaoFalada). \(curso.duracaoMinutos) minutos, \(curso.licoes.count) lições, nota mínima \(curso.notaMinima) por cento.")
        .accessibilityHint("Abre as lições e o questionário")
    }
}

/// Lições, questionário e resultado de um curso.
struct TelaCursoDeTreinamento: View {
    @Environment(\.cores) private var cores
    @Environment(\.dismiss) private var voltar
    @Environment(Sessao.self) private var sessao
    @Environment(BancoLocal.self) private var banco

    let curso: CursoDeTreinamento
    let aoSair: () -> Void

    /// Resultado mostrado depois de enviar: do servidor, guardado para depois, ou da demonstração.
    enum Desfecho: Equatable {
        case doServidor(ResultadoDaTentativa)
        case guardado(acertos: Int, total: Int)
        case demonstracao(acertos: Int, total: Int)
    }

    @State private var passo = 0
    @State private var respostas: [String: Int] = [:]
    /// O id da tentativa nasce quando o questionário é enviado pela primeira vez: reenviar não duplica.
    @State private var tentativa: String?
    @State private var desfecho: Desfecho?
    @State private var enviando = false
    @State private var erro: String?

    private var total: Int { curso.licoes.count }
    private var perguntas: [PerguntaDeTreinamento] { curso.questionario.perguntas }
    private var faltam: Int { perguntas.filter { respostas[$0.id] == nil }.count }

    private var subtitulo: String {
        if desfecho != nil { return "Resultado" }
        return passo < total ? "Lição \(passo + 1) de \(total)" : "Questionário"
    }

    private var progresso: Double {
        desfecho != nil ? 1 : Double(passo + 1) / Double(total + 1)
    }

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: curso.titulo, subtitulo: subtitulo)
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                BarraDeProgresso(progresso: progresso)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Progresso do curso")
                    .accessibilityValue(subtitulo)
                if let desfecho {
                    resultado(desfecho)
                } else if passo < total {
                    licao(curso.licoes[passo])
                } else {
                    questionario
                }
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.bottom, Medidas.espacoLongo)
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .onDisappear { aoSair() }
    }

    // MARK: - Lição

    @ViewBuilder
    private func licao(_ l: LicaoDeTreinamento) -> some View {
        Text(l.titulo)
            .font(FonteDeGestao.secao)
            .tracking(Tipografia.apertado(22))
            .foregroundStyle(cores.tinta)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
        ForEach(Array(l.conteudo.enumerated()), id: \.offset) { _, paragrafo in
            ParagrafoDaLicao(texto: paragrafo)
        }
        HStack(spacing: Medidas.espacoCurto) {
            if passo > 0 {
                BotaoSecundario(texto: "Voltar") { passo -= 1 }
            }
            BotaoPrimario(texto: passo + 1 < total ? "Próxima lição" : "Ir para o questionário") { passo += 1 }
        }
        .padding(.top, Medidas.espacoCurto)
    }

    // MARK: - Questionário

    @ViewBuilder
    private var questionario: some View {
        TextoDeApoio(texto: "Para passar: \(curso.notaMinima)% de acerto. A nota vale quando o servidor recebe as respostas.")
        ForEach(Array(perguntas.enumerated()), id: \.element.id) { indice, pergunta in
            PerguntaDoQuestionario(numero: indice + 1, pergunta: pergunta, marcada: respostas[pergunta.id], habilitada: !enviando) { escolha in
                respostas[pergunta.id] = escolha
                erro = nil
            }
        }
        if let erro { AvisoDeGestao(texto: erro, tom: .critico) }
        if faltam > 0 {
            TextoDeApoio(texto: faltam == 1 ? "Falta responder 1 pergunta." : "Faltam \(faltam) perguntas.")
        }
        BotaoPrimario(texto: enviando ? "Enviando…" : (erro != nil ? "Enviar de novo" : "Enviar respostas"),
                      habilitado: faltam == 0 && !enviando) { enviar() }
            .accessibilityIdentifier("treinamento.enviar")
        BotaoSecundario(texto: "Reler as lições", habilitado: !enviando) { passo = 0 }
    }

    private func enviar() {
        let id = tentativa ?? UUID().uuidString.lowercased()
        tentativa = id
        let pendente = TentativaPendente(id: id, cursoId: curso.id, cursoVersao: curso.versao, respostas: respostas,
                                         respondidaEm: ISO8601DateFormatter().string(from: .now))
        let acertos = Treinamentos.acertosLocais(curso, respostas: respostas)
        let local = CopiasDeGestao.treinamentos(escopo: banco.escopo)
        guard let api = ApiSaniflow.daConta(sessao) else {
            if sessao.emDemonstracao {
                desfecho = .demonstracao(acertos: acertos, total: perguntas.count)
            } else {
                try? local.guardar(local.estado().comPendente(pendente))
                desfecho = .guardado(acertos: acertos, total: perguntas.count)
            }
            return
        }
        enviando = true
        erro = nil
        Task {
            do {
                let resultado = try await api.enviarTentativa(pendente)
                try? local.guardar(local.estado().semPendente(id))
                desfecho = .doServidor(resultado)
            } catch {
                if ApiSaniflow.valeTentarDepois(error) {
                    try? local.guardar(local.estado().comPendente(pendente))
                    desfecho = .guardado(acertos: acertos, total: perguntas.count)
                } else {
                    erro = ApiSaniflow.fraseDeFalha(error, semRede: "Não foi possível enviar. Tente de novo.")
                }
            }
            enviando = false
        }
    }

    // MARK: - Resultado

    @ViewBuilder
    private func resultado(_ d: Desfecho) -> some View {
        CartaoDoResultado(desfecho: d)
        if let r = doServidor(d), !r.erradas.isEmpty {
            SecaoDeGestao(titulo: r.erradas.count == 1 ? "Reveja esta pergunta" : "Reveja estas perguntas")
            ForEach(perguntas.filter { r.erradas.contains($0.id) }) { p in
                DetalheDeGestao(rotulo: p.enunciado, valor: p.explicacao)
            }
        }
        if let r = doServidor(d), !r.aprovado {
            BotaoPrimario(texto: "Refazer o questionário") { recomecar(paraLicoes: false) }
            BotaoSecundario(texto: "Reler as lições") { recomecar(paraLicoes: true) }
        } else {
            BotaoPrimario(texto: "Voltar aos treinamentos") { voltar() }
        }
    }

    private func doServidor(_ d: Desfecho) -> ResultadoDaTentativa? {
        if case let .doServidor(r) = d { return r }
        return nil
    }

    private func recomecar(paraLicoes: Bool) {
        respostas = [:]
        tentativa = nil
        desfecho = nil
        erro = nil
        passo = paraLicoes ? 0 : total
    }
}

/// Parágrafo da lição; "• " no começo vira item de lista com marcador.
private struct ParagrafoDaLicao: View {
    @Environment(\.cores) private var cores
    let texto: String

    var body: some View {
        if texto.hasPrefix("• ") {
            HStack(alignment: .firstTextBaseline, spacing: Medidas.espacoCurto) {
                Circle().fill(cores.acento).frame(width: 6, height: 6).accessibilityHidden(true)
                Text(String(texto.dropFirst(2)).replacingOccurrences(of: " • ", with: "\n"))
                    .font(FonteDeGestao.corpo)
                    .foregroundStyle(cores.tinta)
                    .fixedSize(horizontal: false, vertical: true)
            }
        } else {
            Text(texto)
                .font(FonteDeGestao.corpo)
                .foregroundStyle(cores.tinta)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Uma pergunta com as alternativas como opções de escolha única.
private struct PerguntaDoQuestionario: View {
    @Environment(\.cores) private var cores
    let numero: Int
    let pergunta: PerguntaDeTreinamento
    let marcada: Int?
    let habilitada: Bool
    let aoEscolher: (Int) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("\(numero). \(pergunta.enunciado)")
                .font(FonteDeGestao.cabecalho)
                .foregroundStyle(cores.tinta)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            ForEach(Array(pergunta.alternativas.enumerated()), id: \.offset) { indice, alternativa in
                alternativaView(indice, alternativa)
            }
        }
        .padding(.top, Medidas.espacoCurto)
    }

    private func alternativaView(_ indice: Int, _ texto: String) -> some View {
        let escolhida = marcada == indice
        return Button { aoEscolher(indice) } label: {
            HStack(spacing: Medidas.espaco) {
                Image(systemName: escolhida ? "largecircle.fill.circle" : "circle")
                    .font(.system(size: 18, weight: .regular))
                    .foregroundStyle(escolhida ? cores.acento : cores.tinta4)
                    .accessibilityHidden(true)
                Text(texto)
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.tinta)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, Medidas.espaco)
            .padding(.vertical, 8)
            .frame(minHeight: Medidas.alvoDeToque - 8)
            .background(escolhida ? cores.acentoFundo : cores.papel,
                        in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                .stroke(escolhida ? cores.acento : cores.linha, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!habilitada)
        .accessibilityLabel(texto)
        .accessibilityValue("opção \(indice + 1) de \(pergunta.alternativas.count)")
        .accessibilityAddTraits(escolhida ? [.isButton, .isSelected] : .isButton)
    }
}

/// O resultado no fundo claro do estado (verde, âmbar ou azul), sem faixa colorida.
private struct CartaoDoResultado: View {
    @Environment(\.cores) private var cores
    let desfecho: TelaCursoDeTreinamento.Desfecho

    private var conteudo: (titulo: String, texto: String, fundo: Color) {
        switch desfecho {
        case let .doServidor(r) where r.aprovado:
            return ("Curso concluído",
                    "Você acertou \(r.acertos) de \(r.total) (\(r.nota)%). Registro válido até \(Treinamentos.dataBr(r.validoAte)).",
                    cores.okFundo)
        case let .doServidor(r):
            return ("Ainda não foi desta vez",
                    "Você acertou \(r.acertos) de \(r.total) (\(r.nota)%). A nota mínima é \(r.notaMinima)%. Releia as lições e tente de novo.",
                    cores.atencaoFundo)
        case let .guardado(acertos, total):
            return ("Respostas guardadas no aparelho",
                    "Sem internet agora. As respostas vão para o servidor na próxima vez que você abrir Treinamentos com sinal, e só então a nota vale. Pela sua conta, foram \(acertos) acertos de \(total).",
                    cores.acentoFundo)
        case let .demonstracao(acertos, total):
            return ("Questionário da demonstração",
                    "Na demonstração a nota não é registrada. Pela sua conta, foram \(acertos) acertos de \(total).",
                    cores.acentoFundo)
        }
    }

    var body: some View {
        let c = conteudo
        VStack(alignment: .leading, spacing: 6) {
            Text(c.titulo)
                .font(FonteDeGestao.secao)
                .tracking(Tipografia.apertado(22))
                .foregroundStyle(cores.tinta)
                .fixedSize(horizontal: false, vertical: true)
            Text(c.texto)
                .font(FonteDeGestao.corpoMenor)
                .foregroundStyle(cores.tinta2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(c.fundo, in: RoundedRectangle(cornerRadius: Medidas.raio3, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}
