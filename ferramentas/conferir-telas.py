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
ANDROID = RAIZ / "android/app/src/main/kotlin/br/com/saniflow/telas"
IOS = RAIZ / "ios/Saniflow/Telas"

# Tela publicada → screenshot, código Android, código iOS, componentes-chave.
TELAS = {
    "home": ("android-home.png", "TelaInicio.kt", "TelaInicio.swift", "FaixaDeContadores"),
    "visits": ("ios-visits.png", "TelaVisitas.kt", "TelaVisitas.swift", "LinhaDeLista"),
    "checklist": ("android-checklist.png", "TelaChecklist.kt", "TelaVisitas.swift", "TelaChecklist"),
    "label": ("ios-label.png", "TelaNovaEtiqueta.kt", "TelaNovaEtiqueta.swift", "BotaoPrimario"),
}


def main() -> int:
    site = SITE.read_text(encoding="utf-8")
    previa = PREVIA.read_text(encoding="utf-8")
    erros = []
    if "Dados demonstrativos" not in site and "DADOS DEMONSTRATIVOS" not in site:
        erros.append("o site precisa identificar os dados de demonstração")

    for tela, (imagem, kt, sw, componente) in TELAS.items():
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
            elif componente not in arquivo.read_text(encoding="utf-8"):
                erros.append(f"{tela}: {plataforma} não usa {componente}")

    if erros:
        for erro in erros:
            print(f"✗ {erro}")
        return 1
    print("✓ Quatro prévias móveis publicadas, navegáveis e ligadas às telas Android e iOS.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
