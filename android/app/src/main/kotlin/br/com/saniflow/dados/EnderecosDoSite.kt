package br.com.saniflow.dados

import java.net.URI

/**
 * Guias, suporte e páginas legais, a partir do endereço do portal do build.
 *
 * O app de produção fala com `app.<domínio>`; o site institucional (guias,
 * privacidade, termos) fica no domínio sem o `app.`, e o suporte é o mesmo
 * `contato@<domínio>` que o `publicar-site.mjs` põe no rodapé do portal. No
 * debug o portal local serve o site na mesma origem.
 */
class EnderecosDoSite(portalBase: String) {

    val site: String
    val emailDeSuporte: String?

    init {
        val uri = runCatching { URI(portalBase.trim().trimEnd('/')) }.getOrNull()
        val host = uri?.host.orEmpty()
        val dominio = host.removePrefix("app.")
        site = if (uri == null || host.isEmpty()) portalBase.trimEnd('/')
            else "${uri.scheme}://$dominio${if (uri.port > 0) ":${uri.port}" else ""}"
        // Endereço local ou provisório não vira e-mail de suporte que ninguém lê.
        emailDeSuporte = dominio.takeIf { it.contains('.') && !it.endsWith(".example") && it.any(Char::isLetter) }
            ?.let { "contato@$it" }
    }

    val guias get() = "$site/guias/"
    val privacidade get() = "$site/privacidade.html"
    val termos get() = "$site/termos.html"
    /** Formulário do site em que a empresa pede a avaliação de 14 dias ou uma conversa. */
    val pedidoDeConta get() = "$site/#contato"
    /** O site como a pessoa o escreveria: sem esquema e sem barra. */
    val siteParaLer get() = site.substringAfter("://")
    val mailtoDeSuporte get() = emailDeSuporte?.let { "mailto:$it?subject=" + "Suporte Bopra (app Android)".replace(" ", "%20") }
}
