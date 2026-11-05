import SwiftData
import SwiftUI
import SaniflowKit

/// Estado e escritas das ocorrências, fora da `View` para os testes usarem.
///
/// Espelha `ModeloDeOcorrencias` do Android. A equipe registra mesmo sem sinal;
/// a responsável técnica e a nutricionista investigam e encerram. O cliente só
/// lê. O id nasce quando o formulário abre e fica até o registro dar certo.
@Observable
@MainActor
final class ModeloDeOcorrencias {

    private(set) var ocorrencias: [OcorrenciaNaTela] = []
    private(set) var lotesDisponiveis: [OcorrenciaNaTela.Lote] = []
    private(set) var podeRegistrar = false
    private(set) var gestao = false
    /// Id do registro em edição.
    private(set) var rascunho: Id?

    private let repositorio: Repositorio
    private let sessao: Sessao

    init(repositorio: Repositorio, sessao: Sessao) {
        self.repositorio = repositorio
        self.sessao = sessao
    }

    var abertas: Int { ocorrencias.filter { $0.situacao != .encerrada }.count }
    var gravesAbertas: Int { ocorrencias.filter { $0.categoria.grave && $0.situacao != .encerrada }.count }

    func carregar() {
        guard let unidade = sessao.unidadeAtual else { ocorrencias = []; lotesDisponiveis = []; return }
        ocorrencias = repositorio.ocorrencias(daUnidade: unidade)
        lotesDisponiveis = repositorio.lotesAtivos(daUnidade: unidade)
            .map { OcorrenciaNaTela.Lote(id: $0.id.valor, codigo: $0.codigo, produto: $0.nomeDoProduto) }
        let autoria = sessao.autoria()
        podeRegistrar = sessao.autenticado && !sessao.perfil.somenteLeitura
            && repositorio.podeRegistrarOcorrencia(em: unidade, autoria: autoria)
        gestao = sessao.perfil == .responsavelTecnica || sessao.perfil == .nutricionista
    }

    func ocorrencia(_ id: String) -> OcorrenciaNaTela? { ocorrencias.first { $0.id == id } }

    @discardableResult
    func abrirFormulario() -> Id {
        if let rascunho { return rascunho }
        let novo = Id.novo()
        rascunho = novo
        return novo
    }

    func descartarFormulario() { rascunho = nil }

    func registrar(categoria: CategoriaDeOcorrencia?, descricao: String, ocorridoEm: Date, lotes: [String]) throws {
        guard let unidade = sessao.unidadeAtual else { throw RecusaNoAparelho(mensagem: "Escolha a unidade antes de registrar.") }
        try repositorio.registrarOcorrencia(id: abrirFormulario(), unidadeId: unidade, categoria: categoria, descricao: descricao,
                                            ocorridoEm: ocorridoEm, lotes: lotes, autoria: sessao.autoria())
        rascunho = nil
        carregar()
    }

    func acrescentarNota(_ id: String, texto: String) throws {
        try repositorio.acrescentarNota(naOcorrencia: Id(id), texto: texto, autoria: sessao.autoria())
        carregar()
    }

    func mudarSituacao(_ id: String, para: SituacaoDaOcorrencia, conclusao: String? = nil) throws {
        try repositorio.mudarSituacao(daOcorrencia: Id(id), para: para, conclusao: conclusao, autoria: sessao.autoria())
        carregar()
    }
}

/// Ocorrências e reclamações (G8): reclamação de cliente, suspeita de DTA,
/// corpo estranho, falta de energia ou de água. Espelha `TelaOcorrencias.kt`.
struct TelaOcorrencias: View {
    @Environment(\.modelContext) private var contexto
    @Environment(Sessao.self) private var sessao

    var body: some View {
        ListaDeOcorrencias(modelo: ModeloDeOcorrencias(repositorio: Repositorio(contexto: contexto, sessao: sessao), sessao: sessao))
    }
}

private struct ListaDeOcorrencias: View {
    @State var modelo: ModeloDeOcorrencias

    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @State private var formulario = false
    @State private var aviso: String?

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                CabecalhoDeTela(titulo: "Ocorrências",
                                subtitulo: sessao.nomeDaUnidadeAtual.isEmpty ? "Reclamações e incidentes" : sessao.nomeDaUnidadeAtual)

                CartaoNoite {
                    Text("\(modelo.abertas)")
                        .font(FonteRelativa.numero)
                        .foregroundStyle(Color.white)
                    Text(modelo.abertas == 1 ? "ocorrência em aberto" : "ocorrências em aberto")
                        .font(FonteRelativa.corpoMenor)
                        .foregroundStyle(cores.noiteTexto)
                    if modelo.gravesAbertas > 0 {
                        SeloNoite(texto: modelo.gravesAbertas == 1 ? "1 grave: investigar hoje" : "\(modelo.gravesAbertas) graves: investigar hoje")
                            .padding(.top, Medidas.espaco)
                    }
                }
                .accessibilityElement(children: .combine)
                .padding(.horizontal, Medidas.margem)
                .padding(.bottom, Medidas.espaco)

                if let aviso {
                    Text(aviso)
                        .font(FonteRelativa.corpoMenor)
                        .foregroundStyle(cores.ok)
                        .padding(.horizontal, Medidas.margem)
                        .padding(.bottom, Medidas.espacoCurto)
                        .accessibilityIdentifier("ocorrencias.aviso")
                }

                if modelo.podeRegistrar {
                    BotaoPrimario(texto: "Registrar ocorrência", icone: "plus") {
                        modelo.abrirFormulario()
                        aviso = nil
                        formulario = true
                    }
                    .accessibilityIdentifier("ocorrencias.registrar")
                    .padding(.horizontal, Medidas.margem)
                    Text("Funciona sem internet: fica no aparelho e sobe na próxima sincronização.")
                        .font(FonteRelativa.miudo)
                        .foregroundStyle(cores.tinta3)
                        .padding(.horizontal, Medidas.margem)
                        .padding(.top, 6)
                        .padding(.bottom, Medidas.espaco)
                }

                if sessao.unidadeAtual == nil {
                    EstadoVazio(titulo: "Escolha uma unidade", detalhe: "As ocorrências são registradas por unidade.")
                } else if modelo.ocorrencias.isEmpty {
                    EstadoVazio(
                        titulo: "Nenhuma ocorrência nesta unidade",
                        detalhe: modelo.podeRegistrar
                            ? "Reclamação de cliente, suspeita de DTA, corpo estranho ou falta de energia: registre assim que acontecer."
                            : "As ocorrências registradas pela equipe aparecem aqui."
                    )
                }

                ForEach(modelo.ocorrencias) { ocorrencia in
                    NavigationLink {
                        DetalheDaOcorrencia(modelo: modelo, id: ocorrencia.id) { aviso = $0 }
                    } label: {
                        cartao(ocorrencia)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("ocorrencia.\(ocorrencia.id)")
                    .padding(.horizontal, Medidas.margem)
                    .padding(.bottom, Medidas.espaco)
                }
                Spacer(minLength: 96)
            }
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .navigationBarTitleDisplayMode(.inline)
        .task { modelo.carregar() }
        .refreshable { modelo.carregar() }
        .sheet(isPresented: $formulario) {
            FormularioDeOcorrencia(modelo: modelo) {
                formulario = false
                aviso = "Ocorrência registrada. Sobe para a consultoria na próxima sincronização."
            }
        }
    }

    private func cartao(_ ocorrencia: OcorrenciaNaTela) -> some View {
        Cartao {
            HStack(alignment: .top, spacing: Medidas.espaco) {
                QuadroDeIcone(icone: "exclamationmark.bubble", tom: ocorrencia.categoria.grave && ocorrencia.situacao != .encerrada ? .critico : .neutro)
                VStack(alignment: .leading, spacing: 4) {
                    Text(ocorrencia.categoria.rotulo)
                        .font(FonteRelativa.cabecalhoDeLinha)
                        .foregroundStyle(cores.tinta)
                    Text(ocorrencia.descricao)
                        .font(FonteRelativa.corpoMenor)
                        .foregroundStyle(cores.tinta2)
                        .lineLimit(2)
                    Text(FormatoBr.curto(ocorrencia.ocorridoEm))
                        .font(FonteRelativa.mono)
                        .foregroundStyle(cores.tinta3)
                }
                Spacer(minLength: 0)
                Selo(texto: ocorrencia.situacao.rotulo, tom: ocorrencia.situacao.tomDoSelo)
            }
            if ocorrencia.categoria.grave && ocorrencia.situacao != .encerrada {
                Selo(texto: "Grave: investigar hoje", tom: .critico)
                    .padding(.top, Medidas.espacoCurto)
            }
            if ocorrencia.pendente {
                Text("Aguardando sincronização")
                    .font(FonteRelativa.miudo)
                    .foregroundStyle(cores.atencao)
                    .padding(.top, 6)
            }
        }
    }
}

extension SituacaoDaOcorrencia {
    var tomDoSelo: TomDeSelo {
        switch self {
        case .aberta: .atencao
        case .emInvestigacao: .info
        case .encerrada: .ok
        }
    }
}

/// Quando aconteceu, em toques: a hora exata raramente é sabida, e digitar data
/// com luva é o que faz a ocorrência não ser registrada.
enum QuandoAconteceu: CaseIterable {
    case agora, meiaHora, umaHora, duasHoras, quatroHoras, ontem

    var rotulo: String {
        switch self {
        case .agora: "Agora"
        case .meiaHora: "Há 30 min"
        case .umaHora: "Há 1 h"
        case .duasHoras: "Há 2 h"
        case .quatroHoras: "Há 4 h"
        case .ontem: "Ontem, nesta hora"
        }
    }

    var minutos: Int {
        switch self {
        case .agora: 0
        case .meiaHora: 30
        case .umaHora: 60
        case .duasHoras: 120
        case .quatroHoras: 240
        case .ontem: 24 * 60
        }
    }

    func data(agora: Date = .now) -> Date { agora.addingTimeInterval(TimeInterval(-minutos * 60)) }
}

private struct FormularioDeOcorrencia: View {
    let modelo: ModeloDeOcorrencias
    let aoConcluir: () -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.cores) private var cores
    @State private var categoria: CategoriaDeOcorrencia?
    @State private var descricao = ""
    @State private var quando = QuandoAconteceu.agora
    @State private var lotes: [String] = []
    @State private var erro: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Medidas.espaco) {
                    rotulo("Categoria")
                    ForEach(CategoriaDeOcorrencia.allCases, id: \.self) { opcao in
                        Button { categoria = opcao; erro = nil } label: {
                            HStack(spacing: Medidas.espaco) {
                                Image(systemName: categoria == opcao ? "largecircle.fill.circle" : "circle")
                                    .foregroundStyle(categoria == opcao ? cores.acento : cores.tinta4)
                                    .accessibilityHidden(true)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(opcao.rotulo).font(FonteRelativa.cabecalhoDeLinha).foregroundStyle(cores.tinta)
                                    Text(opcao.ajuda).font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
                                }
                                Spacer(minLength: 0)
                            }
                            .padding(12)
                            .frame(minHeight: Medidas.alvoDeToque)
                            .background(categoria == opcao ? cores.acentoFundo : cores.papel,
                                        in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                                .stroke(categoria == opcao ? cores.acento : cores.linhaForte, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(categoria == opcao ? [.isSelected, .isButton] : .isButton)
                        .accessibilityIdentifier("ocorrencia.categoria.\(opcao.rawValue)")
                    }

                    rotulo("O que aconteceu")
                    CampoDeTextoSimples(valor: $descricao, dica: "Ex.: cliente achou um fio de cabelo na salada do almoço; prato trocado na hora", linhas: 4)
                        .accessibilityIdentifier("ocorrencia.descricao")
                    Text("Não escreva nome, telefone ou documento de quem reclamou: descreva o fato.")
                        .font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)

                    rotulo("Quando aconteceu")
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: Medidas.espacoCurto) {
                            ForEach(QuandoAconteceu.allCases, id: \.self) { opcao in
                                FichaDeFiltro(texto: opcao.rotulo, escolhida: quando == opcao) { quando = opcao }
                            }
                        }
                    }

                    if !modelo.lotesDisponiveis.isEmpty {
                        rotulo("Lotes envolvidos (opcional)")
                        ForEach(modelo.lotesDisponiveis, id: \.id) { lote in
                            let marcado = lotes.contains(lote.id)
                            Button {
                                if marcado { lotes.removeAll { $0 == lote.id } } else { lotes.append(lote.id) }
                            } label: {
                                HStack(spacing: Medidas.espaco) {
                                    Image(systemName: marcado ? "checkmark.square" : "square")
                                        .foregroundStyle(marcado ? cores.acento : cores.tinta4)
                                        .accessibilityHidden(true)
                                    Text(lote.produto).font(FonteRelativa.corpo).foregroundStyle(cores.tinta)
                                    Spacer(minLength: 0)
                                    Text(lote.codigo).font(FonteRelativa.mono).foregroundStyle(cores.tinta3).lineLimit(1)
                                }
                                .frame(minHeight: 44)
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(marcado ? [.isSelected, .isButton] : .isButton)
                        }
                    }

                    if let erro {
                        Text(erro).font(FonteRelativa.corpoMenor).foregroundStyle(cores.critico)
                    }
                    BotaoPrimario(texto: "Registrar ocorrência") { registrar() }
                        .accessibilityIdentifier("ocorrencia.salvar")
                        .padding(.top, Medidas.espaco)
                    Text("A responsável técnica é avisada pelas pendências e investiga pelo portal ou pelo app.")
                        .font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
                }
                .padding(Medidas.margem)
                .larguraDeLeitura()
            }
            .background(cores.papel2)
            .navigationTitle("Nova ocorrência")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { modelo.descartarFormulario(); dismiss() }
                }
            }
        }
    }

    private func rotulo(_ texto: String) -> some View {
        Text(texto)
            .font(FonteRelativa.rotulo)
            .foregroundStyle(cores.tinta2)
            .accessibilityAddTraits(.isHeader)
            .padding(.top, Medidas.espacoCurto)
    }

    private func registrar() {
        do {
            try modelo.registrar(categoria: categoria, descricao: descricao, ocorridoEm: quando.data(), lotes: lotes)
            aoConcluir()
        } catch {
            erro = error.localizedDescription
        }
    }
}

/// Detalhe da ocorrência: o fato, os lotes, a linha do tempo, a nota e, para a
/// gestão, investigar e encerrar.
private struct DetalheDaOcorrencia: View {
    let modelo: ModeloDeOcorrencias
    let id: String
    let aoAvisar: (String) -> Void

    @Environment(\.cores) private var cores
    @State private var nota = ""
    @State private var erro: String?
    @State private var encerrando = false
    @State private var conclusao = ""

    var body: some View {
        ScrollView {
            if let r = modelo.ocorrencia(id) {
                VStack(alignment: .leading, spacing: Medidas.espaco) {
                    CartaoNoite {
                        Text(r.categoria.rotulo)
                            .font(FonteRelativa.secao)
                            .foregroundStyle(Color.white)
                            .accessibilityAddTraits(.isHeader)
                        Text(r.descricao)
                            .font(FonteRelativa.corpo)
                            .foregroundStyle(cores.noiteTexto)
                            .padding(.top, 4)
                        Text("Aconteceu em \(FormatoBr.data(r.ocorridoEm)) às \(FormatoBr.hora(r.ocorridoEm)) · registrada por \(r.autorNome)")
                            .font(FonteRelativa.miudo)
                            .foregroundStyle(cores.noiteTexto)
                            .padding(.top, 6)
                        SeloNoite(texto: r.situacao.rotulo)
                            .padding(.top, Medidas.espaco)
                    }
                    // Categoria, descrição, quando e situação numa leitura só.
                    .accessibilityElement(children: .combine)

                    if r.situacao == .encerrada {
                        Cartao {
                            Text("Conclusão: \(r.conclusao ?? "")")
                                .font(FonteRelativa.cabecalhoDeLinha).foregroundStyle(cores.tinta)
                            Text("Encerrada por \(r.encerradaPorNome ?? "gestão") em \(r.encerradaEm.map { FormatoBr.curto($0) } ?? "—")")
                                .font(FonteRelativa.miudo).foregroundStyle(cores.tinta3).padding(.top, 4)
                        }
                        .accessibilityElement(children: .combine)
                    }

                    if !r.lotes.isEmpty {
                        titulo("Lotes envolvidos")
                        Cartao {
                            ForEach(r.lotes, id: \.id) { lote in
                                HStack {
                                    Text(lote.produto.isEmpty ? "Lote" : lote.produto).font(FonteRelativa.corpo).foregroundStyle(cores.tinta)
                                    Spacer(minLength: Medidas.espacoCurto)
                                    Text(lote.codigo).font(FonteRelativa.mono).foregroundStyle(cores.tinta3).lineLimit(1)
                                }
                                .frame(minHeight: 36)
                                .accessibilityElement(children: .combine)
                                .accessibilityLabel("\(lote.produto.isEmpty ? "Lote" : lote.produto), lote \(lote.codigo)")
                            }
                        }
                    }

                    titulo("Linha do tempo")
                    Cartao {
                        Text("Registrada · \(r.autorNome)")
                            .font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
                        ForEach(Array(r.notas.enumerated()), id: \.offset) { _, n in
                            VStack(alignment: .leading, spacing: 2) {
                                Text([n.situacao.map { "Situação: \($0.rotulo)" }, n.texto].compactMap { $0 }.joined(separator: " · "))
                                    .font(FonteRelativa.corpoMenor).foregroundStyle(cores.tinta)
                                Text([n.autorNome, n.em.map { FormatoBr.curto($0) }, n.pendente ? "aguardando sincronização" : nil]
                                        .compactMap { $0 }.joined(separator: " · "))
                                    .font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
                            }
                            .padding(.top, Medidas.espacoCurto)
                            .accessibilityElement(children: .combine)
                        }
                    }

                    if r.situacao != .encerrada && modelo.podeRegistrar {
                        Text("Acrescentar nota").font(FonteRelativa.rotulo).foregroundStyle(cores.tinta2)
                            .accessibilityAddTraits(.isHeader)
                        CampoDeTextoSimples(valor: $nota, dica: "O que foi apurado, conversado ou feito", linhas: 2)
                            .accessibilityIdentifier("ocorrencia.nota")
                        BotaoSecundario(texto: "Salvar nota") {
                            executar("Nota salva. Sobe na próxima sincronização.") {
                                try modelo.acrescentarNota(id, texto: nota)
                                nota = ""
                            }
                        }
                    }

                    if modelo.gestao {
                        ForEach(RegraDaOcorrencia.proximas(r.situacao, gestao: true), id: \.self) { proxima in
                            switch proxima {
                            case .encerrada:
                                BotaoPrimario(texto: "Encerrar ocorrência") { encerrando = true }
                            case .emInvestigacao:
                                BotaoPrimario(texto: "Iniciar investigação") {
                                    executar("Investigação iniciada.") { try modelo.mudarSituacao(id, para: .emInvestigacao) }
                                }
                                .accessibilityIdentifier("ocorrencia.investigar")
                            case .aberta:
                                BotaoSecundario(texto: "Voltar para aberta") {
                                    executar("A ocorrência voltou para aberta.") { try modelo.mudarSituacao(id, para: .aberta) }
                                }
                            }
                        }
                    } else if r.situacao != .encerrada {
                        Text("A responsável técnica ou a nutricionista investiga e encerra esta ocorrência.")
                            .font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
                    }

                    if let erro {
                        Text(erro).font(FonteRelativa.corpoMenor).foregroundStyle(cores.critico)
                            .accessibilityLabel("Erro: \(erro)")
                    }
                }
                .padding(Medidas.margem)
                .larguraDeLeitura()
            } else {
                EstadoVazio(titulo: "Ocorrência indisponível", detalhe: "Ela não está mais neste aparelho.")
            }
        }
        .background(cores.papel2)
        .navigationTitle("Ocorrência")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $encerrando) {
            NavigationStack {
                VStack(alignment: .leading, spacing: Medidas.espaco) {
                    Text("Conclusão da investigação").font(FonteRelativa.rotulo).foregroundStyle(cores.tinta2)
                        .accessibilityAddTraits(.isHeader)
                    CampoDeTextoSimples(valor: $conclusao, dica: "Causa encontrada, o que foi feito com os lotes e com a equipe", linhas: 4)
                    Text("Encerrada, a ocorrência não muda mais.").font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
                    if let erro { Text(erro).font(FonteRelativa.corpoMenor).foregroundStyle(cores.critico) }
                    BotaoPrimario(texto: "Encerrar") {
                        executar("Ocorrência encerrada. Sobe na próxima sincronização.") {
                            try modelo.mudarSituacao(id, para: .encerrada, conclusao: conclusao)
                            encerrando = false
                        }
                    }
                    Spacer()
                }
                .padding(Medidas.margem)
                .larguraDeLeitura()
                .background(cores.papel2)
                .navigationTitle("Encerrar ocorrência")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { encerrando = false } }
                }
            }
        }
    }

    private func titulo(_ texto: String) -> some View {
        Text(texto)
            .font(FonteRelativa.secao)
            .foregroundStyle(cores.tinta)
            .accessibilityAddTraits(.isHeader)
            .padding(.top, Medidas.espacoCurto)
    }

    private func executar(_ mensagem: String, _ acao: () throws -> Void) {
        erro = nil
        do {
            try acao()
            aoAvisar(mensagem)
        } catch {
            erro = error.localizedDescription
        }
    }
}
