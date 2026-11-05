import SwiftUI
import SaniflowKit

/// Entrada no aplicativo.
///
/// Espelha `TelaEntrada.kt`. Tela simples de propósito: dois campos e um botão.
/// É a primeira coisa que a pessoa vê do produto, muitas vezes na cozinha, com o
/// celular na mão errada — e qualquer coisa a mais aqui é uma coisa a mais entre
/// ela e o trabalho.
///
/// A validação e as frases de erro vêm do núcleo, e não desta tela: são as
/// mesmas do Android, palavra por palavra.
struct TelaEntrada: View {
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(BancoLocal.self) private var banco
    @Environment(\.modelContext) private var contexto
    @Environment(\.openURL) private var abrirURL

    @State private var email = ""
    @State private var senha = ""
    @State private var erros: [ErroDeEntrada] = []
    @State private var enviando = false
    @State private var recuperando = false

    private var acesso: RepositorioDeAcesso {
        RepositorioDeAcesso(
            api: ApiSaniflow(),
            cofre: Cofre(),
            sessao: sessao,
            repositorio: Repositorio(contexto: contexto),
            banco: banco
        )
    }

    private var servidor: ConfiguracaoDeServidor { .atual }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Image("BopraMark")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 56, height: 56)
                    .accessibilityLabel("Marca Bopra")
                    .padding(.bottom, Medidas.espacoCurto)

                Text("Segurança alimentar,\nda cozinha ao laudo.")
                    .font(Tipografia.display)
                    .tracking(Tipografia.apertado(34))
                    .foregroundStyle(cores.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.bottom, Medidas.espaco)

                Text(
                    "Entre uma vez com sinal. Depois disso o aplicativo trabalha offline, "
                        + "e sobe o que registrou quando a rede voltar."
                )
                .font(Tipografia.corpo)
                .foregroundStyle(cores.tinta2)
                .padding(.bottom, Medidas.espacoLongo)

                Cartao {
                    CampoDeFormulario(
                        rotulo: "E-mail",
                        valor: $email,
                        dica: "voce@empresa.com.br",
                        erro: mensagem(de: .email),
                        teclado: .emailAddress,
                        capitalizacao: .never,
                        habilitado: !enviando,
                        identificador: "login.email"
                    )
                    .padding(.bottom, Medidas.espaco)
                    .onChange(of: email) { erros = [] }

                    CampoDeFormulario(
                        rotulo: "Senha",
                        valor: $senha,
                        erro: mensagem(de: .senha),
                        segredo: true,
                        habilitado: !enviando,
                        identificador: "login.password"
                    )
                    .onChange(of: senha) { erros = [] }

                    Button("Esqueci minha senha") { recuperando = true }
                        .font(FonteRelativa.botao)
                        .foregroundStyle(cores.acento)
                        .frame(minHeight: 44)
                        .disabled(enviando || servidor.url == nil)
                        .accessibilityIdentifier("login.recuperar")

                    Text("Servidor: \(servidor.valor)")
                        .font(Tipografia.monoMiudo)
                        .foregroundStyle(cores.tinta3)
                        .padding(.top, Medidas.espaco)
                    if servidor.url == nil {
                        Text("Endereço de API inválido. Confira SANIFLOW_API_URL na configuração do aplicativo.")
                            .font(Tipografia.corpoMenor).foregroundStyle(cores.critico)
                    }

                    if let geral = mensagem(de: .nenhum) {
                        Text(geral)
                            .font(Tipografia.corpoMenor)
                            .foregroundStyle(cores.critico)
                            .padding(.top, Medidas.espaco)
                    }

                    BotaoPrimario(texto: enviando ? "Entrando…" : "Entrar", habilitado: !enviando && servidor.url != nil) {
                        Task { await entrar() }
                    }
                    .accessibilityIdentifier("login.submit")
                    .padding(.top, Medidas.espacoLongo)
                }
                .padding(.bottom, Medidas.espaco + 4)

                /*
                 Na versão da App Store, quem chegou sem conta é levado ao site:
                 a avaliação de 14 dias e a conversa são pedidas no formulário,
                 e a equipe Bopra cria o espaço da empresa. A demonstração existe
                 só em Debug, para os testes de interface e as capturas
                 (`EntradaDeDemonstracao`).
                 */
                Cartao {
                    if EntradaDeDemonstracao.disponivel {
                        TituloDeSecao(titulo: "Explorar o aplicativo")
                            .padding(.bottom, 6)

                        Text(
                            "Só em Debug: a demonstração usa uma unidade com dados de exemplo guardados neste aparelho. "
                                + "Para trabalhar com sua conta, entre com e-mail e senha acima."
                        )
                        .font(Tipografia.miudo)
                        .foregroundStyle(cores.tinta3)
                        .padding(.bottom, Medidas.espaco)

                        BotaoSecundario(texto: "Entrar em demonstração", habilitado: !enviando) {
                            enviando = true
                            erros = []
                            tratar(acesso.entrarEmDemonstracao())
                        }
                        .accessibilityIdentifier("login.demo")
                    } else {
                        TituloDeSecao(titulo: "Ainda não tem conta?")
                            .padding(.bottom, 6)

                        Text(
                            "Comece a avaliação de 14 dias ou agende uma conversa com a equipe Bopra. "
                                + "Se a sua empresa já usa o Bopra, peça o convite a quem cuida da conta."
                        )
                        .font(Tipografia.miudo)
                        .foregroundStyle(cores.tinta3)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.bottom, Medidas.espaco)

                        BotaoSecundario(texto: "Pedir avaliação ou conversa", habilitado: !enviando) {
                            abrirURL(PaginasDoSite.pedidoDeConta)
                        }
                        .accessibilityHint("Abre o formulário em \(PaginasDoSite.siteParaLer)")
                        .accessibilityIdentifier("login.pedidoDeConta")
                    }
                    LinksLegais()
                        .frame(maxWidth: .infinity)
                        .padding(.top, Medidas.espaco)
                    #if DEBUG
                    if servidor.url?.host == "localhost" {
                        Text("Teste local: teste@example.invalid · LocalTeste123!")
                            .font(Tipografia.miudo).foregroundStyle(cores.tinta3)
                            .textSelection(.enabled)
                            .padding(.top, Medidas.espaco)
                    }
                    #endif
                }
            }
            .padding(Medidas.margem)
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .scrollDismissesKeyboard(.interactively)
        .sheet(isPresented: $recuperando) { TelaRecuperacao(emailInicial: email) }
    }

    private func mensagem(de campo: CampoDeEntrada) -> String? {
        erros.first { $0.campo == campo }?.mensagem
    }

    private func entrar() async {
        guard !enviando, servidor.url != nil else { return }
        enviando = true
        erros = []
        tratar(await acesso.entrar(PedidoDeEntrada(email: email, senha: senha)))
    }

    private func tratar(_ resultado: RepositorioDeAcesso.Resultado) {
        enviando = false
        // Entrar não navega: a sessão muda, e o portão troca a tela sozinho.
        if case let .recusado(motivos) = resultado { erros = motivos }
    }
}
