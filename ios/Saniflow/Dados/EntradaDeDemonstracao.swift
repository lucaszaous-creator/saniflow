import Foundation

/// Onde a entrada de demonstração existe.
///
/// Espelha `EntradaDeDemonstracao.kt`. Só na configuração Debug: os testes de
/// interface (`SaniflowUITests`, com `SANIFLOW_UI_PERFIL_DEMO`) e as capturas
/// das lojas (`capturas_ios`) rodam o scheme `Saniflow`, cujo `test` usa Debug
/// (`project.yml`). O arquivo enviado à App Store sai do `archive`, em Release,
/// e não oferece a demonstração.
///
/// Decisão do dono de 05/11/2026: uma demonstração pública deixa a concorrência
/// percorrer o produto e parece amadora para quem compra; quem quer ver o Bopra
/// começa a avaliação de 14 dias ou marca uma conversa pelo site. A revisão da
/// Apple entra com uma conta de revisão (`docs/lojas/contas-de-revisao.md`).
enum EntradaDeDemonstracao {

    static var disponivel: Bool {
        #if DEBUG
        return true
        #else
        return false
        #endif
    }

    /// Sessão de demonstração gravada por uma versão anterior do app. Na versão
    /// sem demonstração ela é encerrada na abertura, e a pessoa volta à entrada.
    static func encerrarSessaoAntiga(emDemonstracao: Bool, demonstracaoDisponivel: Bool) -> Bool {
        emDemonstracao && !demonstracaoDisponivel
    }
}
