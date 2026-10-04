#!/usr/bin/env python3
"""Confere as quatro prévias móveis publicadas contra telas nativas reais.

É uma conferência de existência e composição, não uma captura de emulador.
Verificação visual em dispositivos continua em docs/como-testar.md.
"""
import re
import sys
from pathlib import Path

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
    "home": ("android-home.png", "TelaInicio.kt", "TelaInicio.swift",
             {"Android": ("InicioCompacto", "InicioAmplo", "ResumoDaUnidade"),
              "iOS": ("FaixaDeContadores",)}),
    "visits": ("ios-visits.png", "TelaVisitas.kt", "TelaVisitas.swift",
               {"Android": ("IndicadoresDaArea", "CartaoDeRegistro"),
                "iOS": ("LinhaDeLista",)}),
    "checklist": ("android-checklist.png", "TelaChecklist.kt", "TelaVisitas.swift",
                  {"Android": ("TelaChecklist",), "iOS": ("TelaChecklist",)}),
    "production": (None, "TelaNovoLote.kt", "TelaNovoLote.swift",
                   {"Android": ("BotaoPrimario",), "iOS": ("BotaoPrimario",)}),
}


def main() -> int:
    site = SITE.read_text(encoding="utf-8")
    previa = PREVIA.read_text(encoding="utf-8")
    html_previa = PREVIA_HTML.read_text(encoding="utf-8")
    erros = []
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
    android_abas = re.findall(r'Aba\([^,]+, "([^"]+)"\)', ROTAS_ANDROID.read_text(encoding="utf-8"))
    ios_abas = re.findall(r'\.tabItem \{ Label\("([^"]+)"', ROTAS_IOS.read_text(encoding="utf-8"))
    if android_abas != ordem or ios_abas != ordem:
        erros.append("Android e iOS precisam manter a mesma ordem de abas da prévia")
    if "name==='checklist'" not in previa:
        erros.append("o checklist deve abrir em pilha, sem a barra de abas")

    for tela, (imagem, kt, sw, componentes) in TELAS.items():
        if imagem:
            caminho = RAIZ / "site/screens" / imagem
            if not caminho.exists() or caminho.stat().st_size < 10_000:
                erros.append(f"{tela}: screenshot ausente ou incompleto: {imagem}")
            if imagem not in site:
                erros.append(f"{tela}: screenshot não aparece no site")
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
    print("✓ Quatro prévias móveis publicadas, navegáveis e ligadas às telas Android e iOS.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
