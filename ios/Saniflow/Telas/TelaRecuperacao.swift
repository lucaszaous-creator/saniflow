import SwiftUI
import SaniflowKit

/// Recuperação de senha sem sair do aplicativo. Espelha `TelaPedirRecuperacao`
/// do Android (`TelaRecuperacao.kt`) e usa a mesma chamada,
/// `POST /v1/acesso/recuperar`.
///
/// Mesma linha da entrada: fundo limpo, título grande, uma ação por tela. O
/// pedido nunca diz se o e-mail tem conta: a frase de envio é igual nos dois
/// casos, como no portal. A nova senha é criada pelo link do e-mail, no portal.
struct TelaRecuperacao: View {
    let emailInicial: String

    @Environment(\.dismiss) private var dismiss
    @Environment(\.cores) private var cores
    @State private var email = ""
    @State private var erros: [ErroDeRecuperacao] = []
    @State private var enviando = false
    @State private var enviado = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if enviado { confirmacao } else { pedido }
                }
                .padding(Medidas.margem)
                .larguraDeLeitura()
            }
            .background(cores.papel2)
            .scrollDismissesKeyboard(.interactively)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Voltar para entrar") { dismiss() }
                        .disabled(enviando)
                        .accessibilityIdentifier("recuperacao.voltar")
                }
            }
        }
        .onAppear { if email.isEmpty { email = emailInicial } }
    }

    private var pedido: some View {
        VStack(alignment: .leading, spacing: 0) {
            titulo("Recuperar\nsua senha")
            texto("Informe o e-mail da sua conta. Enviaremos um link para criar uma nova senha.")
            Cartao {
                CampoDeFormulario(
                    rotulo: "E-mail",
                    valor: $email,
                    dica: "voce@empresa.com.br",
                    erro: erros.first { $0.campo == .email }?.mensagem,
                    teclado: .emailAddress,
                    capitalizacao: .never,
                    habilitado: !enviando,
                    identificador: "recuperacao.email"
                )
                .onChange(of: email) { erros = [] }
                if let geral = erros.first(where: { $0.campo == .nenhum })?.mensagem {
                    Text(geral)
                        .font(FonteRelativa.corpoMenor)
                        .foregroundStyle(cores.critico)
                        .padding(.top, Medidas.espaco)
                        .accessibilityLabel("Erro: \(geral)")
                }
                BotaoPrimario(texto: enviando ? "Enviando…" : "Enviar link", habilitado: !enviando) {
                    Task { await enviar() }
                }
                .accessibilityIdentifier("recuperacao.enviar")
                .padding(.top, Medidas.espacoLongo)
            }
        }
    }

    private var confirmacao: some View {
        VStack(alignment: .leading, spacing: 0) {
            Image(systemName: "checkmark.circle")
                .font(.system(size: 40, weight: .regular))
                .foregroundStyle(cores.ok)
                .accessibilityHidden(true)
                .padding(.bottom, Medidas.espaco)
            titulo("Confira seu e-mail")
            texto("Se houver uma conta para \(email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()), "
                  + "o link chega em alguns minutos. Abra o link para criar a nova senha.")
            BotaoPrimario(texto: "Voltar para entrar") { dismiss() }
            Button("Não chegou? Enviar de novo") { enviado = false }
                .font(FonteRelativa.botao)
                .foregroundStyle(cores.acento)
                .frame(maxWidth: .infinity, minHeight: 44)
                .padding(.top, Medidas.espaco)
        }
    }

    private func titulo(_ texto: String) -> some View {
        Text(texto)
            .font(FonteRelativa.display)
            .tracking(Tipografia.apertado(34))
            .foregroundStyle(cores.tinta)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
            // A quebra é de layout: o VoiceOver lê "Recuperar sua senha" sem pausa.
            .accessibilityLabel(texto.replacingOccurrences(of: "\n", with: " "))
            .padding(.bottom, Medidas.espaco)
    }

    private func texto(_ texto: String) -> some View {
        Text(texto)
            .font(FonteRelativa.corpo)
            .foregroundStyle(cores.tinta2)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.bottom, Medidas.espacoLongo)
    }

    private func enviar() async {
        guard !enviando else { return }
        enviando = true
        erros = []
        erros = await RecuperacaoDeSenha(api: ApiSaniflow()).pedir(email: email)
        enviando = false
        if erros.isEmpty { enviado = true }
    }
}
