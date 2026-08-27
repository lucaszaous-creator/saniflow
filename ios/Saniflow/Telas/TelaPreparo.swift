import SwiftUI
import UserNotifications
import SaniflowKit

/// Preparo do aparelho, logo depois da entrada.
///
/// Espelha `TelaPreparo.kt`. Só pede o que é preciso agora — a notificação.
/// Câmera, localização e Bluetooth são pedidos quando a função é usada pela
/// primeira vez, com a tela já explicando por quê. Pedir tudo aqui é a forma
/// mais rápida de perder o acesso à câmera: a pessoa nega em bloco o que não
/// entendeu, e no iOS recuperar exige que ela vá aos Ajustes por conta própria.
///
/// Recusar não tranca a entrada. A pessoa tem uma cozinha para tocar, e o aviso
/// de vencimento continua aparecendo dentro do aplicativo.
struct TelaPreparo: View {
    @Environment(\.cores) private var cores
    @Environment(\.openURL) private var abrirURL

    let aoConcluir: () -> Void

    @State private var situacoes: [PermissaoDoAparelho: SituacaoDaPermissao] = [:]
    @State private var jaPedimos = false

    private var resumo: ResumoDoPreparo { ResumoDoPreparo(situacoes: situacoes) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                RotuloMono("Preparo")
                    .padding(.bottom, Medidas.espacoCurto)

                Text("Uma permissão, e só.")
                    .font(Tipografia.titulo)
                    .foregroundStyle(cores.tinta)
                    .padding(.bottom, Medidas.espacoCurto)

                Text("As outras são pedidas quando a função for usada, com a explicação na tela.")
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.tinta3)
                    .padding(.bottom, Medidas.espacoLongo)

                ForEach(PermissaoDoAparelho.doPreparo) { permissao in
                    CartaoDePermissao(
                        permissao: permissao,
                        situacao: situacoes[permissao] ?? .naoPedida
                    )
                    .padding(.bottom, Medidas.espaco)
                }

                botoes
                    .padding(.top, Medidas.espacoCurto)
            }
            .padding(Medidas.margem)
        }
        .background(cores.papel)
        .task { await recarregar() }
    }

    @ViewBuilder
    private var botoes: some View {
        if resumo.concluido {
            BotaoPrimario(texto: "Começar", aoTocar: aoConcluir)
        } else if situacoes[.notificacao] == .bloqueada {
            BotaoPrimario(texto: "Abrir os Ajustes") { abrirAjustes() }
            BotaoSecundario(texto: "Seguir sem os avisos", aoTocar: aoConcluir)
                .padding(.top, Medidas.espaco)
        } else {
            BotaoPrimario(texto: "Permitir os avisos") { Task { await pedir() } }
            BotaoSecundario(
                texto: jaPedimos ? "Seguir sem os avisos" : "Agora não",
                aoTocar: aoConcluir
            )
            .padding(.top, Medidas.espaco)
        }
    }

    /// Lê a situação real antes de mostrar qualquer botão.
    ///
    /// Quem já concedeu não pode ver "Permitir os avisos" — é o tipo de tela que
    /// faz a pessoa achar que o aplicativo não guardou a resposta dela.
    private func recarregar() async {
        let atual = await UNUserNotificationCenter.current().notificationSettings()
        situacoes[.notificacao] = switch atual.authorizationStatus {
        case .authorized, .provisional, .ephemeral: .concedida
        case .denied: .bloqueada
        case .notDetermined: .naoPedida
        @unknown default: .naoPedida
        }
    }

    /// Pede a permissão.
    ///
    /// No iOS a caixa aparece uma vez só por instalação: negada aqui, a permissão
    /// vira `.denied` e só os Ajustes revertem. Por isso o botão só aparece
    /// depois da explicação — a caixa do sistema não tem espaço para ela.
    private func pedir() async {
        jaPedimos = true
        let concedida = try? await UNUserNotificationCenter.current()
            .requestAuthorization(options: [.alert, .sound, .badge])
        situacoes[.notificacao] = (concedida ?? false) ? .concedida : .bloqueada
    }

    private func abrirAjustes() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        abrirURL(url)
    }
}

private struct CartaoDePermissao: View {
    @Environment(\.cores) private var cores
    let permissao: PermissaoDoAparelho
    let situacao: SituacaoDaPermissao

    var body: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            Text(permissao.titulo)
                .font(Tipografia.cabecalhoDeLinha)
                .foregroundStyle(cores.tinta)

            Text(permissao.porque)
                .font(Tipografia.corpoMenor)
                .foregroundStyle(cores.tinta2)

            if situacao != .naoPedida {
                Selo(texto: situacao.rotulo, tom: tom)
            }

            if situacao == .recusada || situacao == .bloqueada {
                Text(permissao.consequenciaSeRecusada)
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.tinta3)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Medidas.margem)
        .background(cores.papel2)
        .clipShape(RoundedRectangle(cornerRadius: Medidas.raio3))
    }

    private var tom: TomDeSelo {
        switch situacao {
        case .concedida: .ok
        case .bloqueada: .critico
        default: .atencao
        }
    }
}
