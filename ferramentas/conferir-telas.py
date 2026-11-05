#!/usr/bin/env python3
"""Confere a captura Android e as prévias HTML contra telas nativas reais.

É uma conferência de existência e composição, não uma captura de emulador.
Verificação visual em dispositivos continua em docs/como-testar.md.
"""
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

RAIZ = Path(__file__).resolve().parent.parent
SITE = RAIZ / "site/index.html"
PREVIA = RAIZ / "site/mobile-preview.js"
PREVIA_HTML = RAIZ / "site/mobile-preview.html"
ANDROID = RAIZ / "android/app/src/main/kotlin/br/com/saniflow/telas"
IOS = RAIZ / "ios/Saniflow/Telas"
ROTAS_ANDROID = RAIZ / "android/app/src/main/kotlin/br/com/saniflow/navegacao/Rotas.kt"
ROTAS_IOS = RAIZ / "ios/Saniflow/Telas/TelaRaiz.swift"

# Tela publicada → screenshot, código Android, código iOS, componentes por plataforma.
# A composição nativa pode evoluir sem exigir o mesmo helper nos dois sistemas.
TELAS = {
    "home": (None, "TelaInicio.kt", "TelaInicio.swift",
             {"Android": ("InicioCompacto", "InicioAmplo", "ResumoDaUnidade"),
              "iOS": ("CartaoDeMetrica", "LinhaDePendencia")}),
    "visits": (None, "TelaVisitas.kt", "TelaVisitas.swift",
               {"Android": ("IndicadoresDaArea", "CartaoDeRegistro"),
                "iOS": ("LinhaDeLista",)}),
    "checklist": (None, "TelaChecklist.kt", "TelaVisitas.swift",
                  {"Android": ("TelaChecklist",), "iOS": ("TelaChecklist",)}),
    "production": (None, "TelaNovoLote.kt", "TelaNovoLote.swift",
                   {"Android": ("BotaoPrimario",), "iOS": ("BotaoPrimario",)}),
}


class Elementos(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.tags = []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))


def previa_url(value, plataforma, tela):
    parts = urlsplit(value or '')
    query = parse_qs(parts.query)
    if query.get('embed') == ['1']:
        query.pop('embed')
    return (not parts.scheme and not parts.netloc and not parts.fragment
            and parts.path == 'mobile-preview.html'
            and query == {'platform': [plataforma], 'screen': [tela]})


def bloco(texto: str, inicio: str) -> str:
    """O trecho de uma lista declarada, de `inicio` até o colchete ou parêntese que a fecha."""
    posicao = texto.find(inicio)
    if posicao < 0:
        return ""
    # Depois do `=`: o tipo declarado (`[ItemDeAba]`) não é a lista.
    posicao = texto.find("=", posicao)
    if posicao < 0:
        return ""
    abre = min((i for i in (texto.find("[", posicao), texto.find("(", posicao)) if i >= 0), default=-1)
    if abre < 0:
        return ""
    profundidade = 0
    for i in range(abre, len(texto)):
        if texto[i] in "[(":
            profundidade += 1
        elif texto[i] in "])":
            profundidade -= 1
            if profundidade == 0:
                return texto[abre:i + 1]
    return ""


def main() -> int:
    site = SITE.read_text(encoding="utf-8")
    previa = PREVIA.read_text(encoding="utf-8")
    html_previa = PREVIA_HTML.read_text(encoding="utf-8")
    erros = []
    elementos = Elementos(site).tags
    if "Dados demonstrativos" not in site and "DADOS DEMONSTRATIVOS" not in site:
        erros.append("o site precisa identificar os dados de demonstração")
    abas = re.findall(
        r'<button\b(?=[^>]*\bdata-screen="([^"]+)")(?=[^>]*\baria-label="([^"]+)")[^>]*>',
        html_previa,
    )
    esperadas = [("home", "Início"), ("production", "Produção"),
                 ("validity", "Validades"), ("temperature", "Temperaturas"),
                 ("visits", "Visitas")]
    if abas != esperadas:
        erros.append("a navegação da prévia deve refletir as cinco abas nativas, na mesma ordem")
    ordem = [nome for _, nome in esperadas]
    rotas_android = ROTAS_ANDROID.read_text(encoding="utf-8")
    rotas_ios = ROTAS_IOS.read_text(encoding="utf-8")
    android_abas = re.findall(r'Aba\([^,]+, "([^"]+)"\)', rotas_android)
    ios_abas = re.findall(r'ItemDeAba\(\.\w+, "([^"]+)"', bloco(rotas_ios, "static let abasDaPrevia"))
    if android_abas != ordem or ios_abas != ordem:
        erros.append("Android e iOS precisam manter a mesma ordem de abas da prévia")
    # As abas por perfil (abasDe no Android, Rota.abas(de:) no iOS) também batem.
    android_campo = re.findall(r'titulo = "([^"]+)"', bloco(rotas_android, "val abasDeCampo"))
    ios_campo = re.findall(r'ItemDeAba\(\.\w+, "([^"]+)"|(abaMais)', bloco(rotas_ios, "static let abasDeCampo"))
    ios_campo = [titulo or "Mais" for titulo, mais in ios_campo]
    if not android_campo or android_campo != ios_campo:
        erros.append("as abas da responsável técnica precisam ser as mesmas no Android e no iOS")
    if ('abas.filter { it.rota != VISITAS } + Aba(rota = MAIS, titulo = "Mais")' not in rotas_android
            or 'abasDaPrevia.filter { $0.aba != .visitas } + [abaMais]' not in rotas_ios
            or 'ItemDeAba(.mais, "Mais"' not in rotas_ios):
        erros.append("as abas da cozinha precisam ser as da prévia sem Visitas e com Mais, nas duas plataformas")
    if "name==='checklist'" not in previa:
        erros.append("o checklist deve abrir em pilha, sem a barra de abas")
    ios_frames = [attrs for tag, attrs in elementos if tag == 'iframe'
                  and previa_url(attrs.get('src'), 'ios', 'visits')]
    if len(ios_frames) != 1 or not all(word in ios_frames[0].get('title', '').lower()
                                     for word in ('prévia', 'ios', 'bopra', 'fictícios')):
        erros.append('visits: o site precisa incorporar uma prévia iOS real por iframe com título acessível')
    # O início Android é a prévia HTML (a captura nativa antiga ficou de fora do
    # design system e precisaria de emulador para ser refeita).
    android_frames = [attrs for tag, attrs in elementos if tag == 'iframe'
                      and previa_url(attrs.get('src'), 'android', 'home')]
    if len(android_frames) != 1 or not all(word in android_frames[0].get('title', '').lower()
                                         for word in ('prévia', 'android', 'bopra', 'fictícios')):
        erros.append('home: o site precisa incorporar a prévia Android do início por iframe com título acessível')
    if not any(tag == 'a' and previa_url(attrs.get('href'), 'android', 'checklist')
               for tag, attrs in elementos):
        erros.append('checklist: link navegável da prévia Android ausente no site')
    if ('Bopra' not in html_previa or 'ilustrativas' not in html_previa
            or 'não são gravadas' not in html_previa or 'fictícios' not in site):
        erros.append('as prévias precisam informar Bopra, dados fictícios/ilustrativos e ausência de gravação')
    if any(tag == 'img' and attrs.get('src') in ('screens/ios-visits.png', 'screens/android-checklist.png', 'screens/android-home.png')
           for tag, attrs in elementos):
        erros.append('capturas anteriores de iOS/checklist devem ficar no histórico, fora da apresentação atual')

    for tela, (imagem, kt, sw, componentes) in TELAS.items():
        if imagem:
            caminho = RAIZ / "site/screens" / imagem
            if not caminho.exists() or caminho.stat().st_size < 10_000:
                erros.append(f"{tela}: screenshot ausente ou incompleto: {imagem}")
            if imagem not in site:
                erros.append(f"{tela}: screenshot não aparece no site")
            elif not any(tag == 'img' and attrs.get('src') == 'screens/' + imagem
                         and all(word in attrs.get('alt', '').lower()
                                 for word in ('captura', 'android', 'bopra', 'fictícios'))
                         for tag, attrs in elementos):
                erros.append(f'{tela}: captura precisa identificar plataforma, marca e dados fictícios no alt')
        if not re.search(rf"\b{tela}\s*:", previa):
            erros.append(f"{tela}: prévia navegável ausente")
        for plataforma, arquivo in (("Android", ANDROID / kt), ("iOS", IOS / sw)):
            if not arquivo.exists():
                erros.append(f"{tela}: {plataforma} não implementa {arquivo.name}")
            else:
                fonte = arquivo.read_text(encoding="utf-8")
                for componente in componentes[plataforma]:
                    if componente not in fonte:
                        erros.append(f"{tela}: {plataforma} não usa {componente}")

    if erros:
        for erro in erros:
            print(f"✗ {erro}")
        return 1
    print("✓ Prévias Android e iOS incorporadas e quatro fluxos HTML navegáveis ligados às telas nativas.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
