import SwiftData
import SwiftUI
import SaniflowKit

/// Uma linha da tela Mais.
///
/// A lista é dados, e não uma `View` por módulo: uma tela nova entra com uma
/// linha em `EntradaDeMais.catalogo`, e a regra de quem a vê fica ao lado dela.
/// Só entram módulos que têm tela no iOS; o resto do Android (`TelaMais.kt`)
/// entra aqui quando a tela existir.
struct EntradaDeMais: Identifiable {

    enum Grupo: Int, CaseIterable {
        case operacao, cadastros, consulta, conta, ajuda

        var titulo: String {
            switch self {
            case .operacao: "Operação"
            case .cadastros: "Cadastros"
            case .consulta: "Consulta"
            case .conta: "Conta"
            case .ajuda: "Ajuda"
            }
        }
    }

    /// O que acontece ao tocar.
    enum Abertura {
        /// Destino da pilha, que também serve a link externo.
        case destino(Rota.Destino)
        /// Tela empilhada sem rota própria.
        case tela(@MainActor () -> AnyView)
        /// A folha da fila de sincronização.
        case sincronizacao
        /// Página do site, no navegador.
        case link(URL)
    }

    /// Identificador estável: vira o `accessibilityIdentifier` (`mais.<id>`).
    let id: String
    let grupo: Grupo
    let titulo: String
    let detalhe: String?
    /// SF Symbol de traço.
    let icone: String
    let abertura: Abertura
}

/// O que a tela Mais conta para as linhas que mostram estado.
struct ResumoDeMais: Equatable {
    var acoesAbertas = 0
    var acoesAtrasadas = 0
    var ocorrenciasAbertas = 0
    var modelos = 0
    var sincronizacao = ""
    var emDemonstracao = false
}

extension EntradaDeMais {

    /// Os módulos do perfil, na ordem do Android. `campo` é quem conduz visita
    /// (responsável técnica e nutricionista): produção, validades e temperaturas
    /// não são aba dele, então aparecem aqui; `gestao` é quem vê custo.
    @MainActor
    static func catalogo(perfil: Perfil, resumo: ResumoDeMais) -> [EntradaDeMais] {
        let campo = perfil.conduzVisita
        let gestao = perfil.veCusto
        let cliente = perfil == .cliente
        var linhas: [EntradaDeMais] = []
        func entra(_ quando: Bool, _ linha: EntradaDeMais) { if quando { linhas.append(linha) } }

        entra(campo, EntradaDeMais(id: "producao", grupo: .operacao, titulo: "Produção e lotes",
                                   detalhe: "Etiquetar o que foi produzido", icone: "shippingbox", abertura: .destino(.producao)))
        entra(campo, EntradaDeMais(id: "validades", grupo: .operacao, titulo: "Validades", detalhe: nil,
                                   icone: "clock.badge.exclamationmark", abertura: .destino(.validades)))
        entra(campo, EntradaDeMais(id: "temperaturas", grupo: .operacao, titulo: "Temperaturas", detalhe: nil,
                                   icone: "thermometer.medium", abertura: .destino(.temperaturas)))
        entra(true, EntradaDeMais(id: "planoDeAcao", grupo: .operacao, titulo: "Plano de ação",
                                  detalhe: detalheDoPlano(resumo), icone: "list.bullet.clipboard",
                                  abertura: .destino(.planoDeAcao(soAtrasadas: false))))
        entra(true, EntradaDeMais(id: "documentos", grupo: .operacao, titulo: "Documentos",
                                  detalhe: "Pasta da vigilância sanitária", icone: "doc.text", abertura: .destino(.documentos)))
        entra(true, EntradaDeMais(id: "ocorrencias", grupo: .operacao, titulo: "Ocorrências",
                                  detalhe: cliente ? "Reclamações e incidentes da unidade"
                                      : (resumo.ocorrenciasAbertas > 0
                                          ? "\(resumo.ocorrenciasAbertas) em aberto · registrar reclamação, DTA ou falta de energia"
                                          : "Registrar reclamação, DTA ou falta de energia"),
                                  icone: "exclamationmark.bubble", abertura: .destino(.ocorrencias)))
        entra(true, EntradaDeMais(id: "perdas", grupo: .operacao, titulo: "Relatório de perdas", detalhe: "Baixas do período",
                                  icone: "chart.line.downtrend.xyaxis", abertura: .tela { AnyView(TelaPerdas()) }))
        entra(true, EntradaDeMais(id: "equipe", grupo: .operacao, titulo: "Equipe e carteira", detalhe: "Pessoas e acessos",
                                  icone: "person.2", abertura: .tela { AnyView(TelaEquipe()) }))

        entra(gestao, EntradaDeMais(id: "modelos", grupo: .cadastros, titulo: "Modelos de visita",
                                    detalhe: resumo.modelos == 1 ? "1 modelo" : "\(resumo.modelos) modelos",
                                    icone: "checklist", abertura: .destino(.modelos)))
        entra(gestao, EntradaDeMais(id: "fichas", grupo: .cadastros, titulo: "Fichas técnicas", detalhe: "Fichas e insumos",
                                    icone: "fork.knife", abertura: .tela { AnyView(TelaFichas()) }))
        entra(true, EntradaDeMais(id: "produtos", grupo: .cadastros, titulo: "Produtos", detalhe: "Catálogo e regras de validade",
                                  icone: "storefront", abertura: .tela { AnyView(TelaProdutos()) }))
        entra(!cliente, EntradaDeMais(id: "impressoras", grupo: .cadastros, titulo: "Impressoras",
                                      detalhe: "Etiqueta direto na térmica, por Bluetooth ou Wi-Fi",
                                      icone: "printer", abertura: .tela { AnyView(TelaImpressoras()) }))

        for gestaoDaUnidade in EntradasDeGestao.para(perfil) {
            let grupo: Grupo = switch gestaoDaUnidade.grupo {
            case .operacao: .operacao
            case .cadastros: .cadastros
            case .consulta: .consulta
            }
            linhas.append(EntradaDeMais(id: gestaoDaUnidade.destino.rawValue, grupo: grupo,
                                        titulo: gestaoDaUnidade.titulo, detalhe: gestaoDaUnidade.subtitulo,
                                        icone: gestaoDaUnidade.simbolo,
                                        abertura: .tela { AnyView(gestaoDaUnidade.tela()) }))
        }

        entra(true, EntradaDeMais(id: "minhaConta", grupo: .conta, titulo: "Minha conta",
                                  detalhe: resumo.emDemonstracao ? "Demonstração local" : perfil.rotulo,
                                  icone: "person.crop.circle", abertura: .destino(.minhaConta)))
        entra(true, EntradaDeMais(id: "sincronizacao", grupo: .conta, titulo: "Sincronização",
                                  detalhe: resumo.sincronizacao.isEmpty ? nil : resumo.sincronizacao,
                                  icone: "arrow.triangle.2.circlepath", abertura: .sincronizacao))

        entra(true, EntradaDeMais(id: "privacidade", grupo: .ajuda, titulo: "Privacidade e termos",
                                  detalhe: "Como os dados da operação são tratados", icone: "hand.raised",
                                  abertura: .link(PaginasDoSite.privacidade)))
        return linhas
    }

    static func detalheDoPlano(_ resumo: ResumoDeMais) -> String {
        if resumo.acoesAbertas == 0 { return "Nenhuma ação em aberto" }
        let abertas = resumo.acoesAbertas == 1 ? "1 em aberto" : "\(resumo.acoesAbertas) em aberto"
        guard resumo.acoesAtrasadas > 0 else { return abertas }
        return abertas + (resumo.acoesAtrasadas == 1 ? " · 1 atrasada" : " · \(resumo.acoesAtrasadas) atrasadas")
    }
}

/// A tela Mais: os módulos que não cabem na barra, agrupados por uso.
///
/// Espelha `TelaMais.kt`. O estado de cada módulo vem do banco local, como o
/// Início.
struct TelaMais: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(\.openURL) private var abrirLink
    @Environment(Sessao.self) private var sessao

    @State private var resumo = ResumoDeMais()
    @State private var mostrandoPendencias = false

    var body: some View {
        let entradas = EntradaDeMais.catalogo(perfil: sessao.perfil, resumo: resumo)
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                CabecalhoDeTela(titulo: "Mais", subtitulo: "Todos os módulos da operação")

                CartaoNoite {
                    Text(sessao.nomeDaUnidadeAtual.isEmpty ? "Unidade" : sessao.nomeDaUnidadeAtual)
                        .font(FonteRelativa.secao)
                        .foregroundStyle(Color.white)
                        .accessibilityAddTraits(.isHeader)
                    Text(sessao.emDemonstracao ? "\(sessao.perfil.rotulo) · demonstração local" : sessao.perfil.rotulo)
                        .font(FonteRelativa.corpoMenor)
                        .foregroundStyle(cores.noiteTexto)
                        .padding(.top, 2)
                    if !resumo.sincronizacao.isEmpty {
                        SeloNoite(texto: resumo.sincronizacao)
                            .padding(.top, Medidas.espaco)
                    }
                }
                .padding(.horizontal, Medidas.margem)
                .padding(.bottom, Medidas.espaco)

                ForEach(EntradaDeMais.Grupo.allCases, id: \.self) { grupo in
                    let doGrupo = entradas.filter { $0.grupo == grupo }
                    if !doGrupo.isEmpty {
                        Text(grupo.titulo)
                            .font(FonteRelativa.secao)
                            .foregroundStyle(cores.tinta)
                            .accessibilityAddTraits(.isHeader)
                            .padding(.horizontal, Medidas.margem)
                            .padding(.top, Medidas.espacoLongo)
                            .padding(.bottom, Medidas.espacoCurto)
                        Cartao(preenchimento: 0) {
                            ForEach(Array(doGrupo.enumerated()), id: \.element.id) { indice, entrada in
                                if indice > 0 { Regua() }
                                linha(entrada)
                            }
                        }
                        .padding(.horizontal, Medidas.margem)
                    }
                }
                Spacer(minLength: 96)
            }
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
        .refreshable { carregar() }
        .sheet(isPresented: $mostrandoPendencias, onDismiss: carregar) { TelaPendenciasDeSincronizacao() }
    }

    @ViewBuilder
    private func linha(_ entrada: EntradaDeMais) -> some View {
        switch entrada.abertura {
        case let .destino(destino):
            NavigationLink(value: destino) { conteudo(entrada) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("mais.\(entrada.id)")
        case let .tela(construir):
            NavigationLink { construir() } label: { conteudo(entrada) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("mais.\(entrada.id)")
        case .sincronizacao:
            Button { mostrandoPendencias = true } label: { conteudo(entrada) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("mais.\(entrada.id)")
        case let .link(url):
            Button { abrirLink(url) } label: { conteudo(entrada) }
                .buttonStyle(.plain)
                .accessibilityIdentifier("mais.\(entrada.id)")
        }
    }

    private func conteudo(_ entrada: EntradaDeMais) -> some View {
        HStack(spacing: Medidas.espaco) {
            QuadroDeIcone(icone: entrada.icone)
            VStack(alignment: .leading, spacing: 2) {
                Text(entrada.titulo)
                    .font(FonteRelativa.cabecalhoDeLinha)
                    .foregroundStyle(cores.tinta)
                if let detalhe = entrada.detalhe {
                    Text(detalhe)
                        .font(FonteRelativa.miudo)
                        .foregroundStyle(cores.tinta3)
                        .lineLimit(2)
                }
            }
            Spacer(minLength: Medidas.espacoCurto)
            Image(systemName: {
                if case .link = entrada.abertura { return "arrow.up.right" }
                return "chevron.right"
            }())
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(cores.tinta4)
                .accessibilityHidden(true)
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.vertical, 10)
        .frame(minHeight: Medidas.alvoDeToque)
        .contentShape(Rectangle())
    }

    private func carregar() {
        let repositorio = Repositorio(contexto: contexto, sessao: sessao)
        var novo = ResumoDeMais()
        if let unidade = sessao.unidadeAtual {
            let apontamentos = repositorio.todasAsNaoConformidades(daUnidade: unidade)
            novo.acoesAbertas = apontamentos.filter(\.aberta).count
            novo.acoesAtrasadas = apontamentos.filter { $0.atrasada(hoje: .now) }.count
            novo.ocorrenciasAbertas = repositorio.ocorrencias(daUnidade: unidade).filter { $0.situacao != .encerrada }.count
        }
        novo.modelos = ModelosDeVisita.atuais(repositorio.todosOsModelos()).count
        novo.sincronizacao = FilaDeSaida.estado(repositorio.alteracoesPendentes(), ultimaSincronizacao: sessao.ultimaSincronizacao)
            .rotulo(agora: .now)
        novo.emDemonstracao = sessao.emDemonstracao
        resumo = novo
    }
}
