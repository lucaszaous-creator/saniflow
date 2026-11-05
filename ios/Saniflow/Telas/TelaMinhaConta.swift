import SwiftData
import SwiftUI
import SaniflowKit

/// Identidade, unidade ativa e encerramento seguro da sessão neste aparelho.
/// Espelha `TelaMinhaConta.kt`.
///
/// Na demonstração também troca a pessoa: a mesma unidade de exemplo vista pela
/// responsável técnica e pela equipe da cozinha, cada uma com as suas abas.
struct TelaMinhaConta: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(BancoLocal.self) private var banco

    @State private var confirmarSaida = false
    @State private var pessoasDaDemonstracao: [Profissional] = []
    @State private var aviso: String?
    @State private var sincronizando = false

    private var acesso: RepositorioDeAcesso {
        RepositorioDeAcesso(api: ApiSaniflow(), cofre: Cofre(), sessao: sessao,
                            repositorio: Repositorio(contexto: contexto), banco: banco)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                CabecalhoDeTela(titulo: "Minha conta", subtitulo: "Acesso e dados neste aparelho")
                    .padding(.horizontal, -Medidas.margem)

                CartaoNoite {
                    HStack(spacing: Medidas.espaco) {
                        Image(systemName: "person.crop.circle")
                            .font(.system(size: 26, weight: .regular))
                            .foregroundStyle(cores.menta)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(sessao.nome.isEmpty ? "Usuário Bopra" : sessao.nome)
                                .font(FonteRelativa.secao)
                                .foregroundStyle(Color.white)
                                .accessibilityIdentifier("conta.nome")
                            SeloNoite(texto: sessao.emDemonstracao ? "Demonstração local" : sessao.perfil.rotulo)
                        }
                    }
                }
                // "Ana Paula Ribeiro, Responsável técnica" numa leitura só.
                .accessibilityElement(children: .combine)

                secao("Seu acesso")
                Cartao(preenchimento: 0) {
                    LinhaDeLista(titulo: "Perfil", detalhe: sessao.perfil.rotulo)
                        .accessibilityElement(children: .combine)
                    if let registro = sessao.registroProfissional, !registro.isEmpty {
                        Regua()
                        LinhaDeLista(titulo: "Registro profissional", detalhe: registro)
                            .accessibilityElement(children: .combine)
                    }
                }

                secao("Unidade ativa")
                Cartao {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(sessao.nomeDaUnidadeAtual.isEmpty ? "Nenhuma unidade selecionada" : sessao.nomeDaUnidadeAtual)
                            .font(FonteRelativa.cabecalhoDeLinha)
                            .foregroundStyle(cores.tinta)
                        Text("Os registros e consultas usam esta unidade.")
                            .font(FonteRelativa.miudo)
                            .foregroundStyle(cores.tinta3)
                            .padding(.top, 2)
                    }
                    .accessibilityElement(children: .combine)
                    BotaoSecundario(texto: "Trocar estabelecimento") { sessao.trocarDeUnidade() }
                        .accessibilityIdentifier("conta.trocarUnidade")
                        .padding(.top, Medidas.espaco)
                }

                secao("Dados e sincronização")
                Cartao {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(sessao.emDemonstracao ? "Somente local" : "Estado da conta")
                            .font(FonteRelativa.cabecalhoDeLinha)
                            .foregroundStyle(cores.tinta)
                        Text(textoDaSincronizacao)
                            .font(FonteRelativa.miudo)
                            .foregroundStyle(cores.tinta3)
                            .padding(.top, 2)
                    }
                    .accessibilityElement(children: .combine)
                    if sessao.emDemonstracao {
                        Text("Ao sair, as alterações e registros locais continuam salvos; a demonstração não usa uma conta de produção.")
                            .font(FonteRelativa.miudo)
                            .foregroundStyle(cores.tinta3)
                            .padding(.top, Medidas.espacoCurto)
                    } else {
                        BotaoSecundario(texto: sincronizando ? "Sincronizando…" : "Tentar sincronizar agora", habilitado: !sincronizando) {
                            Task { await sincronizar() }
                        }
                        .padding(.top, Medidas.espaco)
                    }
                    if let aviso {
                        Text(aviso)
                            .font(FonteRelativa.miudo)
                            .foregroundStyle(cores.tinta2)
                            .padding(.top, Medidas.espacoCurto)
                    }
                }

                if sessao.emDemonstracao && pessoasDaDemonstracao.count > 1 {
                    secao("Ver a demonstração como")
                    Text("Cada perfil tem as próprias abas. A escolha da unidade aparece de novo.")
                        .font(FonteRelativa.miudo)
                        .foregroundStyle(cores.tinta3)
                    Cartao(preenchimento: 0) {
                        ForEach(Array(pessoasDaDemonstracao.enumerated()), id: \.element.id) { indice, pessoa in
                            if indice > 0 { Regua() }
                            let atual = pessoa.id == sessao.profissionalId
                            Button { acesso.trocarPessoaDaDemonstracao(para: pessoa) } label: {
                                LinhaDeLista(titulo: pessoa.perfil.rotulo, detalhe: pessoa.nome) {
                                    if atual { Selo(texto: "em uso", tom: .ok) }
                                }
                            }
                            .buttonStyle(.plain)
                            .disabled(atual)
                            .accessibilityHint(atual ? "" : "Troca a demonstração para este perfil")
                            .accessibilityIdentifier("conta.demo.\(pessoa.perfil.rawValue)")
                        }
                    }
                }

                BotaoSecundario(texto: "Sair da conta") { confirmarSaida = true }
                    .accessibilityIdentifier("conta.sair")
                    .padding(.top, Medidas.espacoLongo)
                LinksLegais()
                    .frame(maxWidth: .infinity)
                Spacer(minLength: 96)
            }
            .padding(.horizontal, Medidas.margem)
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .navigationBarTitleDisplayMode(.inline)
        .task { pessoasDaDemonstracao = acesso.pessoasDaDemonstracao() }
        .confirmationDialog("Sair desta conta?", isPresented: $confirmarSaida, titleVisibility: .visible) {
            Button("Sair", role: .destructive) { sair() }
            Button("Continuar usando", role: .cancel) {}
        } message: {
            Text("Os registros locais e as alterações que ainda não sincronizaram permanecem neste aparelho.")
        }
    }

    private var textoDaSincronizacao: String {
        if sessao.emDemonstracao { return "Demonstração: dados ilustrativos ficam neste aparelho e não são enviados." }
        if let ultima = sessao.ultimaSincronizacao {
            return "Última sincronização registrada no aparelho: \(FormatoBr.data(ultima)) às \(FormatoBr.hora(ultima))"
        }
        return "Nenhuma sincronização registrada neste aparelho."
    }

    private func secao(_ titulo: String) -> some View {
        Text(titulo)
            .font(FonteRelativa.secao)
            .foregroundStyle(cores.tinta)
            .accessibilityAddTraits(.isHeader)
            .padding(.top, Medidas.espacoCurto)
    }

    private func sincronizar() async {
        sincronizando = true
        defer { sincronizando = false }
        let sync = Sincronizacao(repositorio: Repositorio(contexto: contexto), sessao: sessao)
        let ok = await sync.enviarPendentes()
        aviso = ok ? sync.estado().rotulo(agora: .now) : "Tentativa feita. O envio aguarda conexão disponível."
    }

    /// Como o «Sair da conta» do Início: revoga no servidor sem prender o botão
    /// e mantém o banco local, com o que ainda não subiu.
    private func sair() {
        let credencial = Cofre().ler()
        Cofre().limpar()
        sessao.sair()
        try? banco.fecharSessao()
        if let credencial { Task { await ApiSaniflow().sair(credencial) } }
    }
}
