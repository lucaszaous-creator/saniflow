package br.com.saniflow.dados

import br.com.bopra.BuildConfig

/**
 * Onde a entrada de demonstração existe.
 *
 * Só nas compilações de desenvolvimento e teste (debug): os testes
 * instrumentados, os de JVM e as capturas das lojas entram por ela. A versão da
 * loja (release) não a oferece. Decisão do dono de 05/11/2026: uma
 * demonstração pública deixa a concorrência percorrer o produto e parece
 * amadora para quem compra; quem quer ver o Bopra começa a avaliação de 14 dias
 * ou marca uma conversa pelo site. A revisão das lojas entra com uma conta de
 * revisão (`docs/lojas/contas-de-revisao.md`). O APK de debug entregue a quem
 * testa com um servidor de verdade (`apk-cliente.yml`) também sai sem ela
 * (`-Psaniflow.demonstracao=false`).
 *
 * `BuildConfig.DEMONSTRACAO` é constante de compilação, e [disponivel] também
 * (`const`): no release o compilador Kotlin já descarta o ramo da
 * demonstração, e o texto dela nem entra no APK.
 */
object EntradaDeDemonstracao {

    const val disponivel: Boolean = BuildConfig.DEMONSTRACAO

    /**
     * Sessão de demonstração aberta por uma versão anterior do app (a que já
     * estava no Google Play oferecia a demonstração). Na versão sem
     * demonstração ela é encerrada na abertura, e a pessoa volta à entrada.
     */
    fun encerrarSessaoAntiga(emDemonstracao: Boolean, disponivel: Boolean = this.disponivel): Boolean =
        emDemonstracao && !disponivel
}
