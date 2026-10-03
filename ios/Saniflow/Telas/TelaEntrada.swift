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

    @State private var email = ""
    @State private var senha = ""
    @State private var erros: [ErroDeEntrada] = []
    @State private var enviando = false

    private var acesso: RepositorioDeAcesso {
        RepositorioDeAcesso(
            api: ApiSaniflow(),
            cofre: Cofre(),
            sessao: sessao,
            repositorio: Repositorio(contexto: contexto),
            banco: banco
        )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Image("SaniflowMark")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 56, height: 56)
                    .accessibilityLabel("Marca Saniflow")
                    .padding(.bottom, Medidas.espacoCurto)

                Text("Segurança alimentar,\nda cozinha ao laudo.")
                    .font(Tipografia.titulo)
                    .foregroundStyle(cores.tinta)
                    .padding(.bottom, Medidas.espacoCurto)

                Text(
                    "Entre uma vez com sinal. Depois disso o aplicativo trabalha offline, "
                        + "e sobe o que registrou quando a rede voltar."
                )
                .font(Tipografia.corpoMenor)
                .foregroundStyle(cores.tinta3)
                .padding(.bottom, Medidas.espacoLongo * 2)

                CampoDeFormulario(
                    rotulo: "E-mail",
                    valor: $email,
                    dica: "voce@empresa.com.br",
                    erro: mensagem(de: .email),
                    teclado: .emailAddress,
                    capitalizacao: .never,
                    habilitado: !enviando
                )
                .padding(.bottom, Medidas.espaco)
                .onChange(of: email) { erros = [] }

                CampoDeFormulario(
                    rotulo: "Senha",
                    valor: $senha,
                    erro: mensagem(de: .senha),
                    segredo: true,
                    habilitado: !enviando
                )
                .onChange(of: senha) { erros = [] }

                if let geral = mensagem(de: .nenhum) {
                    Text(geral)
                        .font(Tipografia.corpoMenor)
                        .foregroundStyle(cores.critico)
                        .padding(.top, Medidas.espaco)
                }

                BotaoPrimario(texto: enviando ? "Entrando…" : "Entrar", habilitado: !enviando) {
                    Task { await entrar() }
                }
                .padding(.top, Medidas.espacoLongo)

                Regua()
                    .padding(.vertical, Medidas.espacoLongo * 2)

                /*
                 A entrada de demonstração é um caminho separado e rotulado, e não
                 um atalho escondido. O servidor de produção ainda não existe; sem
                 isto não há como percorrer o aplicativo. Sai quando a autenticação
                 entrar — está na lista de pendências do README.
                 */
                Text("Sem conta ainda?")
                    .font(Tipografia.cabecalhoDeLinha)
                    .foregroundStyle(cores.tinta)
                    .padding(.bottom, 6)

                Text(
                    "A autenticação de produção ainda não está no ar. A entrada de "
                        + "demonstração abre o aplicativo com a unidade e os lotes de exemplo, "
                        + "sem nada subir para servidor nenhum."
                )
                .font(Tipografia.miudo)
                .foregroundStyle(cores.tinta3)
                .padding(.bottom, Medidas.espaco)

                BotaoSecundario(texto: "Entrar em demonstração", habilitado: !enviando) {
                    enviando = true
                    erros = []
                    tratar(acesso.entrarEmDemonstracao())
                }
            }
            .padding(Medidas.margem)
        }
        .background(cores.papel)
        .scrollDismissesKeyboard(.interactively)
    }

    private func mensagem(de campo: CampoDeEntrada) -> String? {
        erros.first { $0.campo == campo }?.mensagem
    }

    private func entrar() async {
        guard !enviando else { return }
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
