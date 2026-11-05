#!/usr/bin/env python3
"""Confere as telas reais que a landing mostra contra as telas nativas que elas retratam.

A landing (pt e es) mostra capturas reais do app iOS e do portal, com dados de
exemplo fictícios, em WebP 1x/2x (site/screens/ios e site/screens/portal),
nunca tela desenhada nem prévia HTML em iframe. Não há demonstração pública
nem prévia HTML do app no site (decisão de 05/11/2026): a legenda diz que são
telas reais com dados de exemplo, sem anunciar demonstração.

É uma conferência de existência e composição, não uma captura de emulador.
Verificação visual em dispositivos continua em docs/como-testar.md.
"""
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SITE = RAIZ / "site/index.html"
SITE_ES = RAIZ / "site/es/index.html"
TELAS_REAIS = RAIZ / "site/screens"
# Captura real na landing → tela do app que ela mostra (None: tela do portal).
CAPTURAS = {
    "ios/inicio": "TelaInicio.swift",
    "ios/etiquetar-revisao": "TelaEtiquetar.swift",
    "ios/validades": "TelaValidades.swift",
    # O cartão de Etiquetas dos módulos: várias etiquetas de uma vez e o rastreio que o QR abre.
    "ios/etiquetar-lista": "TelaEtiquetar.swift",
    "ios/rastreio": "TelaValidades.swift",  # struct TelaRastreio mora nesse arquivo
}
CAPTURAS_DO_PORTAL = {SITE: "portal/painel-do-dia", SITE_ES: "portal/panel-del-dia"}
IOS = RAIZ / "ios/Saniflow/Telas"
# Arquivos que saíram com a demonstração pública e não podem voltar.
SEM_DEMONSTRACAO = ("demo.html", "demo.js", "mobile-preview.html", "mobile-preview.js")


class Elementos(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.tags = []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))


def conferir_telas_reais() -> list[str]:
    """As duas landings mostram as capturas reais em 1x/2x, com medida e alt, e nenhuma tela desenhada."""
    erros = []
    for pagina in (SITE, SITE_ES):
        nome = pagina.relative_to(RAIZ)
        prefixo = "../" if pagina == SITE_ES else ""
        elementos = Elementos(pagina.read_text(encoding="utf-8")).tags
        imagens = {attrs.get("src", ""): attrs for tag, attrs in elementos if tag == "img"}
        if any(tag == "iframe" and "mobile-preview.html" in attrs.get("src", "") for tag, attrs in elementos):
            erros.append(f"{nome}: a landing mostra telas reais, não a prévia HTML em iframe")
        if any(tag == "div" and attrs.get("class", "").split()[:1] in (["laptop"], ["ios"], ["pixel"]) for tag, attrs in elementos):
            erros.append(f"{nome}: sobrou aparelho desenhado (laptop, ios ou pixel) no lugar de captura real")
        esperadas = [(c, 390, 846) for c in CAPTURAS] + [(CAPTURAS_DO_PORTAL[pagina], 1000, 625)]
        for captura, largura, altura in esperadas:
            src = f"{prefixo}screens/{captura}-{largura}.webp"
            dobro = f"screens/{captura}-{largura * 2}.webp"
            for arquivo in (f"{captura}-{largura}.webp", f"{captura}-{largura * 2}.webp"):
                caminho = TELAS_REAIS / arquivo
                if not caminho.exists() or not 5_000 < caminho.stat().st_size < 200_000:
                    erros.append(f"{nome}: captura ausente ou fora do tamanho (5 a 200 KB): site/screens/{arquivo}")
            attrs = imagens.get(src)
            if attrs is None:
                erros.append(f"{nome}: a captura {src} não aparece")
                continue
            if f"{prefixo}{dobro} {largura * 2}w" not in attrs.get("srcset", ""):
                erros.append(f"{nome}: {src} sem a versão 2x no srcset")
            if (attrs.get("width"), attrs.get("height")) != (str(largura), str(altura)):
                erros.append(f"{nome}: {src} precisa de width={largura} e height={altura} (sem salto de layout)")
            alt = attrs.get("alt", "").lower()
            if not ("bopra" in alt and ("fictícios" in alt or "ficticios" in alt) and len(alt) > 60):
                erros.append(f"{nome}: {src} precisa de alt que descreva a tela, com Bopra e dados fictícios")
            no_topo = captura == "ios/inicio"
            if no_topo == (attrs.get("loading") == "lazy"):
                erros.append(f"{nome}: {src} {'carrega já (é o topo)' if no_topo else 'precisa de loading=lazy'}")
    for captura, tela in CAPTURAS.items():
        if not (IOS / tela).exists():
            erros.append(f"{captura}: a tela iOS {tela} que a captura mostra não existe mais")
    return erros


def main() -> int:
    erros = []
    for pagina in (SITE, SITE_ES):
        texto = pagina.read_text(encoding="utf-8")
        nome = pagina.relative_to(RAIZ)
        if re.search(r"modo de demonstra|demostraci|demo\.html|mobile-preview|\?demo=", texto, re.I):
            erros.append(f"{nome}: a landing não anuncia nem abre demonstração")
        if "dados de exemplo" not in texto and "datos de ejemplo" not in texto:
            erros.append(f"{nome}: a legenda precisa dizer que as telas reais usam dados de exemplo")
    for arquivo in SEM_DEMONSTRACAO:
        if (RAIZ / "site" / arquivo).exists():
            erros.append(f"site/{arquivo}: a demonstração pública saiu do site e não volta")
    erros += conferir_telas_reais()
    if erros:
        for erro in erros:
            print(f"✗ {erro}")
        return 1
    print(f"✓ Landing pt e es com {len(CAPTURAS) + 1} capturas reais (iOS e portal), ligadas às telas nativas, sem demonstração pública.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
