import SwiftUI
import SaniflowKit

/// O que aparece antes das abas.
///
/// Espelha `PortaoDeAcesso.kt`. Três portas, nesta ordem: quem está usando, o
/// que o aparelho pode fazer, e em qual cozinha. Nenhuma delas é uma tela da
/// pilha de navegação — se fossem, o gesto de voltar levaria de volta à entrada
/// com a sessão já aberta, que é o tipo de estado que ninguém sabe descrever no
/// suporte.
///
/// O preparo aparece uma vez por instalação. Recusar a permissão não o traz de
/// volta a cada abertura: insistir a cada vez é como um aplicativo ensina a
/// pessoa a tocar em "negar" sem ler.
struct PortaoDeAcesso: View {
    @Environment(Sessao.self) private var sessao

    var body: some View {
        if !sessao.autenticado {
            TelaEntrada()
        } else if !sessao.preparoConcluido {
            TelaPreparo { sessao.concluirPreparo() }
        } else if !sessao.temUnidade {
            TelaEscolhaDeUnidade()
        } else {
            TelaRaiz()
        }
    }
}
