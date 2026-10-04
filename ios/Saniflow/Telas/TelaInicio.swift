import SwiftData
import SwiftUI
import SaniflowKit

/// Tela inicial — resumo da unidade e fila de ações.
///
/// Não é um painel de indicadores: é uma lista do que fazer agora. Os quatro
/// números existem para dizer se está tudo em ordem; abaixo deles vem o trabalho,
/// ordenado por urgência. Quem abre o aplicativo às sete da manhã com o celular na
/// mão precisa saber em dois segundos se pode começar a produção.
struct TelaInicio: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(Rota.self) private var rota
    @Environment(BancoLocal.self) private var banco

    @State private var resumo: ResumoDaUnidade?
    @State private var estadoDaFila: EstadoDaSincronizacao?
    @State private var mostrandoPendencias = false

    private var repositorio: Repositorio { Repositorio(contexto: contexto) }

    var body: some View {
        VStack(spacing: 0) {
            // A faixa vem acima do cabeçalho, como no Android: o nome da unidade
            // é a única coisa que muda o significado de tudo o que está abaixo
            // dela, e trocar de cozinha não podia depender de sair da sessão.
            FaixaDeUnidade(nome: sessao.nomeDaUnidadeAtual) { sessao.trocarDeUnidade() }
            Button("Sair da conta") {
                let credencial = Cofre().ler()
                Cofre().limpar()
                sessao.sair()
                try? banco.fecharSessao()
                if let credencial { Task { await ApiSaniflow().sair(credencial) } }
            }
            .font(Tipografia.miudo)
            .padding(.horizontal, Medidas.margem)

            CabecalhoDeTela(
                titulo: sessao.nomeDaUnidadeAtual.isEmpty ? "Saniflow" : sessao.nomeDaUnidadeAtual,
                subtitulo: resumo?.situacao.rotulo
            ) {
                if let resumo {
                    Selo(texto: resumo.situacao.selo, tom: tomDe(resumo.situacao))
                }
            }

            if let estadoDaFila, !estadoDaFila.emDia {
                FaixaDeSincronizacao(texto: estadoDaFila.rotulo(agora: .now))
            }
            Button("Ver pendências de sincronização") { mostrandoPendencias = true }
                .font(Tipografia.miudo)

            if let resumo {
                conteudo(resumo)
            } else {
                EstadoVazio(
                    titulo: "Carregando",
                    detalhe: "Lendo os registros gravados no aparelho."
                )
                Spacer()
            }
        }
        .background(cores.papel)
        .navigationBarHidden(true)
        .task { await recarregar() }
        .refreshable { await recarregar() }
        .sheet(isPresented: $mostrandoPendencias) { TelaPendenciasDeSincronizacao() }
    }

    @ViewBuilder
    private func conteudo(_ resumo: ResumoDaUnidade) -> some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                // Os quatro números em faixa única, no lugar de dois pares de
                // cartões: 96pt a menos antes da primeira linha de trabalho, e a
                // tela existe para mostrar trabalho, não indicador.
                FaixaDeContadores(contadores: [
                    .init(rotulo: "Lotes", valor: "\(resumo.lotesAtivos)") { rota.aba = .validades },
                    .init(
                        rotulo: "Críticas", valor: "\(resumo.criticas)",
                        cor: resumo.criticas > 0 ? cores.critico : nil
                    ) { rota.aba = .validades },
                    .init(
                        rotulo: "Checklist",
                        valor: resumo.conformidade.map { "\($0)%" } ?? "—"
                    ) { rota.aba = .visitas },
                    .init(
                        rotulo: "Câmaras", valor: "\(resumo.equipamentosAtivos)"
                    ) { rota.aba = .temperaturas }
                ])

                Regua(forte: true)

                if resumo.acoes.isEmpty {
                    HStack {
                        RotuloMono("Próximas ações")
                        Spacer()
                    }
                    .padding(.horizontal, Medidas.margem)
                    .padding(.vertical, Medidas.espaco)

                    EstadoVazio(
                        titulo: "Nada pendente agora",
                        detalhe: "Nenhum produto vencendo, nenhuma medição em atraso e nenhum plano de ação vencido."
                    ) {
                        BotaoPrimario(texto: "Registrar produção") { rota.aba = .producao }
                            .padding(.top, Medidas.espacoCurto)
                    }
                } else {
                    // A fila é cortada por horizonte: quem abre o aplicativo
                    // precisa saber na primeira linha se algo exige levantar
                    // agora, sem ler as dez pendências até o fim.
                    ForEach(HorizonteDaAcao.allCases, id: \.self) { horizonte in
                        let doGrupo = resumo.acoes.filter { $0.horizonte == horizonte }
                        if !doGrupo.isEmpty {
                            HStack {
                                RotuloMono(horizonte.rotulo)
                                Spacer()
                                RotuloMono("\(doGrupo.count)")
                            }
                            .padding(.horizontal, Medidas.margem)
                            .padding(.vertical, Medidas.espaco)

                            ForEach(doGrupo) { acao in
                                Button { abrir(acao) } label: {
                                    LinhaDeLista(
                                        titulo: acao.titulo,
                                        detalhe: acao.detalhe,
                                        marcador: acao.urgente ? cores.critico : cores.atencao
                                    ) {
                                        // O prazo em mono no lugar do selo do
                                        // tipo: é o número que decide se a
                                        // pessoa levanta agora. O tipo continua
                                        // legível pela cor do marcador.
                                        if let prazo = acao.prazo {
                                            Text(prazo)
                                                .font(Tipografia.mono)
                                                .foregroundStyle(
                                                    acao.urgente ? cores.critico : cores.tinta2
                                                )
                                                .lineLimit(1)
                                        }
                                    }
                                }
                                .buttonStyle(.plain)
                                Regua()
                            }
                        }
                    }
                }

                secaoDeModulos

                if let estadoDaFila {
                    Text("Sincronização: \(estadoDaFila.rotulo(agora: .now))")
                        .font(Tipografia.monoMiudo)
                        .foregroundStyle(cores.tinta3)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, Medidas.margem)
                        .padding(.top, Medidas.espacoLongo)
                }

                Spacer(minLength: Medidas.espacoLongo)
            }
        }
    }

    /// Produção e a lista de módulos.
    ///
    /// Separado do corpo da tela porque é a segunda dobra: quem abre o
    /// aplicativo às sete da manhã lê os números e a fila de ações; os módulos
    /// são o que se procura depois, quando já se sabe que a produção pode
    /// começar.
    @ViewBuilder
    private var secaoDeModulos: some View {
        BotaoPrimario(texto: "Novo lote de produção") { rota.aba = .producao }
            .padding(.horizontal, Medidas.margem)
            .padding(.vertical, Medidas.espacoLongo)

        Regua(forte: true)

        HStack {
            RotuloMono("Módulos")
            Spacer()
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.vertical, Medidas.espaco)

        /*
         * Lista e não fileira de botões: são seis destinos, e o site anuncia
         * nove módulos. Botões lado a lado só cabem em pares — no sétimo a
         * coluna vira uma escada de blocos verdes, e no aparelho estreito o
         * rótulo mais longo é cortado no meio da palavra.
         */
        ForEach(LinhaDeModulo.todos) { modulo in
            LinkDeModulo(modulo: modulo)
            Regua()
        }
    }

    private func abrir(_ acao: AcaoPendente) {
        switch acao.tipo {
        case .descartar:
            rota.aba = .validades
            rota.pilha = [.rastreio(acao.referencia)]
        case .medir, .acaoCorretiva:
            rota.aba = .temperaturas
        case .imprimir:
            rota.aba = .validades
        case .planoDeAcao, .visita:
            rota.aba = .visitas
        case .documento:
            rota.pilha = [.documentos]
        }
    }

    private func recarregar() async {
        guard let unidade = sessao.unidadeAtual else { return }
        let repositorio = self.repositorio

        resumo = repositorio.resumo(daUnidade: unidade, nome: sessao.nomeDaUnidadeAtual)
        estadoDaFila = FilaDeSaida.estado(
            repositorio.alteracoesPendentes(),
            ultimaSincronizacao: sessao.ultimaSincronizacao
        )
    }

    private func tomDe(_ situacao: SituacaoDaUnidade) -> TomDeSelo {
        switch situacao {
        case .noPrazo: .ok
        case .atencao: .atencao
        case .atencaoImediata: .critico
        }
    }
}

/// Um módulo que não tem aba própria.
///
/// A ordem é a de uso na rotina da consultoria, não a do site: agenda e fichas
/// abrem todo dia; equipe, quase nunca.
struct LinhaDeModulo: Identifiable {
    let rotulo: String
    let detalhe: String
    let destino: Destino

    var id: String { rotulo }

    enum Destino { case agenda, fichas, produtos, documentos, perdas, equipe }

    static let todos: [LinhaDeModulo] = [
        LinhaDeModulo(
            rotulo: "Agenda e roteiro",
            detalhe: "Visitas contratuais e reinspeções",
            destino: .agenda
        ),
        LinhaDeModulo(
            rotulo: "Fichas técnicas",
            detalhe: "Custo por porção, rótulo e folha de produção",
            destino: .fichas
        ),
        LinhaDeModulo(
            rotulo: "Produtos",
            detalhe: "Catálogo e regras de validade da unidade",
            destino: .produtos
        ),
        LinhaDeModulo(
            rotulo: "Documentos",
            detalhe: "POP, laudos e alvará, com dossiê de inspeção",
            destino: .documentos
        ),
        LinhaDeModulo(
            rotulo: "Relatório de perdas",
            detalhe: "Descarte do período, com custo estimado",
            destino: .perdas
        ),
        LinhaDeModulo(
            rotulo: "Equipe e carteira",
            detalhe: "Perfis, permissões e portal do cliente",
            destino: .equipe
        )
    ]
}

private struct LinkDeModulo: View {
    let modulo: LinhaDeModulo

    var body: some View {
        switch modulo.destino {
        case .agenda:
            NavigationLink(value: Rota.Destino.agenda) { linha }.buttonStyle(.plain)
        case .documentos:
            NavigationLink(value: Rota.Destino.documentos) { linha }.buttonStyle(.plain)
        case .fichas:
            NavigationLink { TelaFichas() } label: { linha }.buttonStyle(.plain)
        case .produtos:
            NavigationLink { TelaProdutos() } label: { linha }.buttonStyle(.plain)
        case .perdas:
            NavigationLink { TelaPerdas() } label: { linha }.buttonStyle(.plain)
        case .equipe:
            NavigationLink { TelaEquipe() } label: { linha }.buttonStyle(.plain)
        }
    }

    private var linha: some View {
        LinhaDeLista(titulo: modulo.rotulo, detalhe: modulo.detalhe)
    }
}
