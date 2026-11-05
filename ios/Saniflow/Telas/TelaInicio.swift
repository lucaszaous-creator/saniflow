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
    @Environment(\.dynamicTypeSize) private var tamanhoDoTexto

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
            .frame(maxWidth: .infinity, alignment: .trailing)

            if let estadoDaFila, !estadoDaFila.emDia {
                FaixaDeSincronizacao(texto: estadoDaFila.rotulo(agora: .now))
            }

            if let resumo {
                conteudo(resumo)
            } else {
                saudacao
                EstadoVazio(
                    titulo: "Carregando",
                    detalhe: "Lendo os registros gravados no aparelho."
                )
                Spacer()
            }
        }
        .background(cores.papel2)
        .navigationBarHidden(true)
        .task { await recarregar() }
        .refreshable { await recarregar() }
        .sheet(isPresented: $mostrandoPendencias) { TelaPendenciasDeSincronizacao() }
    }

    /// `Boa tarde, Ana.` — o nome em `acento` com o sublinhado `ambar`, como o
    /// "sozinho" da landing. O mesmo corte de horário do Android.
    private var saudacao: some View {
        VStack(alignment: .leading, spacing: 10) {
            tituloDaSaudacao
                .font(Tipografia.display)
                .tracking(Tipografia.apertado(36))
                .foregroundStyle(cores.tinta)
                .lineLimit(3)
                .minimumScaleFactor(0.75)
                .accessibilityAddTraits(.isHeader)

            if let resumo {
                LinhaAdaptavel(espaco: Medidas.espacoCurto) {
                    Text(resumo.situacao.rotulo)
                        .font(Tipografia.corpo)
                        .foregroundStyle(cores.tinta2)
                        .fixedSize(horizontal: false, vertical: true)
                } acessorio: {
                    Selo(texto: resumo.situacao.selo, tom: tomDe(resumo.situacao))
                }
                .accessibilityElement(children: .combine)
            }

            Button("Ver pendências de sincronização") { mostrandoPendencias = true }
                .font(Tipografia.rotulo)
                .foregroundStyle(cores.acento)
                .frame(minHeight: 44)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Medidas.margem)
        .padding(.top, Medidas.espaco)
    }

    private var tituloDaSaudacao: Text {
        let hora = Calendar.brasileiro.component(.hour, from: .now)
        let cumprimento: String
        switch hora {
        case 5...11: cumprimento = "Bom dia"
        case 12...17: cumprimento = "Boa tarde"
        default: cumprimento = "Boa noite"
        }
        let primeiroNome = sessao.nome
            .trimmingCharacters(in: .whitespaces)
            .split(separator: " ")
            .first
            .map(String.init) ?? ""
        guard !primeiroNome.isEmpty else { return Text(cumprimento) }
        return Text("\(cumprimento), ")
            + Text(primeiroNome)
                .foregroundStyle(cores.acento)
                .underline(true, color: cores.ambar)
            + Text(".")
    }

    @ViewBuilder
    private func conteudo(_ resumo: ResumoDaUnidade) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                saudacao

                // Indicadores em grade de dois, como pede o design system para
                // o celular: número grande em Bricolage e ícone em quadro. Com
                // letra grande, um por linha, para o rótulo não sair cortado.
                LazyVGrid(
                    columns: Array(
                        repeating: GridItem(.flexible(), spacing: Medidas.espaco),
                        count: tamanhoDoTexto.isAccessibilitySize ? 1 : 2
                    ),
                    spacing: Medidas.espaco
                ) {
                    CartaoDeMetrica(
                        rotulo: "Lotes", valor: "\(resumo.lotesAtivos)",
                        icone: "shippingbox"
                    ) { rota.aba = .validades }
                    CartaoDeMetrica(
                        rotulo: "Críticas", valor: "\(resumo.criticas)",
                        icone: "exclamationmark.triangle",
                        tom: resumo.criticas > 0 ? .critico : .neutro
                    ) { rota.aba = .validades }
                    CartaoDeMetrica(
                        rotulo: "Checklist",
                        valor: resumo.conformidade.map { "\($0)%" } ?? "—",
                        icone: "checklist"
                    ) { rota.aba = .visitas }
                    CartaoDeMetrica(
                        rotulo: "Câmaras", valor: "\(resumo.equipamentosAtivos)",
                        icone: "thermometer.medium"
                    ) { rota.aba = .temperaturas }
                }
                .padding(.horizontal, Medidas.margem)

                // A ação principal fica no alto, em largura total.
                BotaoPrimario(texto: "Novo lote de produção", icone: "plus") { rota.aba = .producao }
                    .padding(.horizontal, Medidas.margem)

                if resumo.acoes.isEmpty {
                    Cartao {
                        TituloDeSecao(titulo: "Próximas ações")
                        EstadoVazio(
                            titulo: "Nada pendente agora",
                            detalhe: "Nenhum produto vencendo, nenhuma medição em atraso e nenhum plano de ação vencido."
                        ) {
                            BotaoPrimario(texto: "Registrar produção") { rota.aba = .producao }
                                .padding(.top, Medidas.espacoCurto)
                        }
                    }
                    .padding(.horizontal, Medidas.margem)
                } else {
                    // A fila é cortada por horizonte: quem abre o aplicativo
                    // precisa saber na primeira linha se algo exige levantar
                    // agora, sem ler as dez pendências até o fim.
                    ForEach(HorizonteDaAcao.allCases, id: \.self) { horizonte in
                        let doGrupo = resumo.acoes.filter { $0.horizonte == horizonte }
                        if !doGrupo.isEmpty {
                            Cartao(preenchimento: 18) {
                                TituloDeSecao(titulo: horizonte.rotulo) {
                                    Selo(
                                        texto: "\(doGrupo.count)",
                                        tom: doGrupo.contains(where: \.urgente) ? .critico : .atencao,
                                        descricao: doGrupo.count == 1 ? "1 pendência" : "\(doGrupo.count) pendências"
                                    )
                                }
                                .padding(.bottom, 14)

                                VStack(spacing: Medidas.espacoCurto) {
                                    ForEach(doGrupo) { acao in
                                        Button { abrir(acao) } label: {
                                            LinhaDePendencia(
                                                titulo: acao.titulo,
                                                detalhe: acao.detalhe,
                                                tom: acao.urgente ? .critico : .atencao,
                                                destacada: acao.urgente
                                            ) {
                                                // O prazo em mono no lugar do selo do
                                                // tipo: é o número que decide se a
                                                // pessoa levanta agora. O tipo continua
                                                // legível pela cor do marcador.
                                                if let prazo = acao.prazo {
                                                    Text(prazo)
                                                        .font(Tipografia.monoForte)
                                                        .foregroundStyle(
                                                            acao.urgente ? cores.critico : cores.tinta2
                                                        )
                                                        .lineLimit(1)
                                                        .fixedSize()
                                                }
                                            }
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                            }
                            .padding(.horizontal, Medidas.margem)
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
                }

                LinksLegais()
                    .frame(maxWidth: .infinity)
                    .padding(.top, Medidas.espaco)

                Spacer(minLength: Medidas.espacoLongo)
            }
            .padding(.bottom, Medidas.espacoLongo)
            .larguraDeLeitura()
        }
    }

    /// A lista de módulos.
    ///
    /// Separado do corpo da tela porque é a segunda dobra: quem abre o
    /// aplicativo às sete da manhã lê os números e a fila de ações; os módulos
    /// são o que se procura depois, quando já se sabe que a produção pode
    /// começar.
    private var secaoDeModulos: some View {
        /*
         * Lista e não fileira de botões: são seis destinos, e o site anuncia
         * nove módulos. Botões lado a lado só cabem em pares — no sétimo a
         * coluna vira uma escada de blocos verdes, e no aparelho estreito o
         * rótulo mais longo é cortado no meio da palavra.
         */
        Cartao(preenchimento: 0) {
            TituloDeSecao(titulo: "Módulos")
                .padding(.horizontal, Medidas.margem)
                .padding(.top, 18)
                .padding(.bottom, Medidas.espacoCurto)

            ForEach(Array(LinhaDeModulo.todos.enumerated()), id: \.element.id) { indice, modulo in
                if indice > 0 { Regua() }
                LinkDeModulo(modulo: modulo)
            }
        }
        .padding(.horizontal, Medidas.margem)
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
    @Environment(\.cores) private var cores
    @Environment(\.dynamicTypeSize) private var tamanhoDoTexto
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
        LinhaDeLista(titulo: modulo.rotulo, detalhe: modulo.detalhe) {
            // Com letra grande a linha empilha, e a seta sozinha embaixo do
            // texto não aponta para nada; o toque continua na linha inteira.
            if !tamanhoDoTexto.isAccessibilitySize {
                Image(systemName: "chevron.right")
                    .font(Tipografia.rotulo.weight(.semibold))
                    .foregroundStyle(cores.tinta4)
                    .accessibilityHidden(true)
            }
        }
    }
}
