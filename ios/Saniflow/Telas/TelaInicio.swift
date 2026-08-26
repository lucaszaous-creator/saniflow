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

    @State private var resumo: ResumoDaUnidade?
    @State private var estadoDaFila: EstadoDaSincronizacao?

    private var repositorio: Repositorio { Repositorio(contexto: contexto) }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: sessao.nomeDaUnidadeAtual.isEmpty ? "Saniflow" : sessao.nomeDaUnidadeAtual,
                subtitulo: resumo?.situacao.rotulo
            ) {
                if let resumo {
                    Selo(texto: seloDe(resumo.situacao), tom: tomDe(resumo.situacao))
                }
            }

            if let estadoDaFila, !estadoDaFila.emDia {
                FaixaDeSincronizacao(texto: estadoDaFila.rotulo(agora: .now))
            }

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
    }

    @ViewBuilder
    private func conteudo(_ resumo: ResumoDaUnidade) -> some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                HStack(spacing: Medidas.espacoCurto) {
                    CartaoDeMetrica(rotulo: "Validades", valor: "\(resumo.lotesAtivos)") {
                        rota.aba = .validades
                    }
                    CartaoDeMetrica(
                        rotulo: "Críticas", valor: "\(resumo.criticas)",
                        corDoValor: resumo.criticas > 0 ? cores.critico : nil
                    ) { rota.aba = .validades }
                }
                .padding(.horizontal, Medidas.margem)
                .padding(.vertical, Medidas.espaco)

                HStack(spacing: Medidas.espacoCurto) {
                    CartaoDeMetrica(
                        rotulo: "Checklist",
                        valor: resumo.conformidade.map { "\($0)%" } ?? "—"
                    ) { rota.aba = .visitas }
                    CartaoDeMetrica(
                        rotulo: "Câmaras", valor: "\(resumo.equipamentosAtivos)"
                    ) { rota.aba = .temperaturas }
                }
                .padding(.horizontal, Medidas.margem)
                .padding(.bottom, Medidas.espaco)

                Regua(forte: true)

                HStack {
                    RotuloMono("Próximas ações")
                    Spacer()
                }
                .padding(.horizontal, Medidas.margem)
                .padding(.vertical, Medidas.espaco)

                if resumo.acoes.isEmpty {
                    EstadoVazio(
                        titulo: "Nada pendente agora",
                        detalhe: "Nenhum produto vencendo, nenhuma medição em atraso e nenhum plano de ação vencido."
                    ) {
                        BotaoPrimario(texto: "Etiquetar produção") { rota.aba = .etiquetar }
                            .padding(.top, Medidas.espacoCurto)
                    }
                } else {
                    ForEach(resumo.acoes) { acao in
                        Button { abrir(acao) } label: {
                            LinhaDeLista(
                                titulo: acao.titulo,
                                detalhe: acao.detalhe,
                                marcador: acao.urgente ? cores.critico : cores.atencao
                            ) {
                                Selo(
                                    texto: acao.tipo.rotulo.lowercased(),
                                    tom: acao.urgente ? .critico : .neutro
                                )
                            }
                        }
                        .buttonStyle(.plain)
                        Regua()
                    }
                }

                VStack(spacing: Medidas.espacoCurto) {
                    BotaoPrimario(texto: "Nova etiqueta") { rota.aba = .etiquetar }
                    HStack(spacing: Medidas.espacoCurto) {
                        NavigationLink(value: Rota.Destino.agenda) {
                            Text("Agenda")
                                .font(Tipografia.botao)
                                .foregroundStyle(cores.tinta)
                                .frame(maxWidth: .infinity)
                                .frame(height: Medidas.alvoDeToque)
                                .overlay(
                                    RoundedRectangle(cornerRadius: Medidas.raio2)
                                        .stroke(cores.linha, lineWidth: 1)
                                )
                        }
                        NavigationLink { TelaFichas() } label: {
                            Text("Fichas técnicas")
                                .font(Tipografia.botao)
                                .foregroundStyle(cores.tinta)
                                .frame(maxWidth: .infinity)
                                .frame(height: Medidas.alvoDeToque)
                                .overlay(
                                    RoundedRectangle(cornerRadius: Medidas.raio2)
                                        .stroke(cores.linha, lineWidth: 1)
                                )
                        }
                    }
                }
                .padding(.horizontal, Medidas.margem)
                .padding(.top, Medidas.espacoLongo)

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

    private func abrir(_ acao: AcaoPendente) {
        switch acao.tipo {
        case .descartar:
            rota.aba = .validades
            rota.pilha = [.rastreio(acao.referencia)]
        case .medir, .acaoCorretiva:
            rota.aba = .temperaturas
        case .imprimir:
            rota.aba = .etiquetar
        case .planoDeAcao, .visita:
            rota.aba = .visitas
        case .documento:
            rota.pilha = [.agenda]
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

    private func seloDe(_ situacao: SituacaoDaUnidade) -> String {
        switch situacao {
        case .noPrazo: "ok"
        case .atencao: "atenção"
        case .atencaoImediata: "urgente"
        }
    }

    private func tomDe(_ situacao: SituacaoDaUnidade) -> TomDeSelo {
        switch situacao {
        case .noPrazo: .ok
        case .atencao: .atencao
        case .atencaoImediata: .critico
        }
    }
}
