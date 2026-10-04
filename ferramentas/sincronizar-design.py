#!/usr/bin/env python3
"""Sincroniza os tokens da fonte única para web, Compose e SwiftUI."""
import json
import re
import shutil
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
TOKENS = RAIZ / "design-system/tokens.json"
WEB = RAIZ / "site/design-tokens.css"
WEB_FONTE = RAIZ / "design-system/web/tokens.css"
WEB_PORTAL = RAIZ / "site/portal/design-tokens.css"
MARCA_SITE = RAIZ / "site/brand/bopra-mark.png"
MARCA_PORTAL = RAIZ / "site/portal/bopra-mark.png"
ANDROID = RAIZ / "android/app/src/main/kotlin/br/com/saniflow/design/Tema.kt"
IOS = RAIZ / "ios/Saniflow/Design/Tema.swift"


def gerar() -> None:
    dados = json.loads(TOKENS.read_text(encoding="utf-8"))
    cores = dados["colors"]
    raios = dados["radii"]
    fontes = dados["fontFamilies"]
    linhas = ["/* Gerado por ferramentas/sincronizar-design.py. Edite design-system/tokens.json. */", ":root {"]
    linhas += [f"  --sf-{nome}: {valor};" for nome, valor in cores.items()]
    linhas += [f"  --sf-{nome}: {valor}px;" for nome, valor in raios.items()]
    linhas += [f"  --sf-font-{nome}: '{valor}';" for nome, valor in fontes.items()]
    linhas += ["}", ""]
    WEB.parent.mkdir(parents=True, exist_ok=True)
    WEB_FONTE.parent.mkdir(parents=True, exist_ok=True)
    WEB_PORTAL.parent.mkdir(parents=True, exist_ok=True)
    css = "\n".join(linhas)
    # Use LF on every host so generated source remains byte-identical.
    WEB_FONTE.write_bytes(css.encode("utf-8"))
    WEB.write_bytes(css.encode("utf-8"))
    WEB_PORTAL.write_bytes(css.encode("utf-8"))
    shutil.copy2(MARCA_SITE, MARCA_PORTAL)

    kt = ANDROID.read_text(encoding="utf-8")
    claro, separador, resto = kt.partition("private val CoresEscuras")
    for nome, valor in cores.items():
        padrao = rf"({nome}\s*=\s*Color\(0xFF)[0-9A-Fa-f]{{6}}(\))"
        claro, n = re.subn(padrao, lambda m: m[1] + valor[1:] + m[2], claro, count=1)
        if n != 1:
            raise ValueError(f"Android: token ausente: {nome}")
    kt = claro + separador + resto
    for nome, valor in raios.items():
        kt = re.sub(rf"(val {nome}\s*=\s*)[\d.]+(\.dp)", rf"\g<1>{valor}\g<2>", kt, count=1)
    ANDROID.write_bytes(kt.encode("utf-8"))

    sw = IOS.read_text(encoding="utf-8")
    claro, separador, resto = sw.partition("static let escuras")
    for nome, valor in cores.items():
        padrao = rf"({nome}:\s*Color\(hex:\s*0x)[0-9A-Fa-f]{{6}}(\))"
        claro, n = re.subn(padrao, lambda m: m[1] + valor[1:] + m[2], claro, count=1)
        if n != 1:
            raise ValueError(f"iOS: token ausente: {nome}")
    sw = claro + separador + resto
    for nome, valor in raios.items():
        sw = re.sub(rf"(static let {nome}: CGFloat = )[\d.]+", rf"\g<1>{valor}", sw, count=1)
    IOS.write_bytes(sw.encode("utf-8"))


if __name__ == "__main__":
    gerar()
    print("Tokens sincronizados para web, Android e iOS.")
