#!/usr/bin/env python3
"""
O design system é a fonte única.

`design-system/tokens.json` define a identidade das três plataformas. O CSS
publicado no site e os temas nativos precisam refletir os mesmos valores.

Esta ferramenta compara os três, token a token. Foi escrita depois de os dois
aplicativos passarem catorze rodadas com a fonte do sistema no lugar da
Instrument Sans: as cores batiam, e mesmo assim o produto na mão não era o
produto do site. Cor igual e letra diferente é outro produto.

    python3 ferramentas/conferir-design.py
"""
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SITE = RAIZ / "site/design-tokens.css"
PORTAL = RAIZ / "site/portal/design-tokens.css"
WEB_FONTE = RAIZ / "design-system/web/tokens.css"
FONTE = RAIZ / "design-system/tokens.json"
ANDROID_TEMA = RAIZ / "android/app/src/main/kotlin/br/com/saniflow/design/Tema.kt"
IOS_TEMA = RAIZ / "ios/Saniflow/Design/Tema.swift"
ANDROID_FONTES = RAIZ / "android/app/src/main/res/font"
IOS_FONTES = RAIZ / "ios/Fontes"
PROJETO_IOS = RAIZ / "ios/project.yml"

# ── Token do site → nome no tema dos dois aplicativos ─────────────────────
#
# Escrito à mão: casar por semelhança de nome daria falso verde no dia em que
# alguém renomeasse `--wn` para `--warn` e esquecesse um dos lados.
CORES = {
    "pw": "papel", "p2": "papel2", "p3": "papel3",
    "ink": "tinta", "ink2": "tinta2", "ink3": "tinta3", "ink4": "tinta4",
    "ln": "linha", "ln2": "linha2",
    "ac": "acento", "ac2": "acentoForte", "acbg": "acentoFundo",
    "ok": "ok", "okbg": "okFundo",
    "wn": "atencao", "wnbg": "atencaoFundo",
    "ct": "critico", "ctbg": "criticoFundo",
    "if": "info", "ifbg": "infoFundo",
}

# `--r1: 3px` etc. Os raios têm o mesmo nome nos três lugares.
RAIOS = {"r1": "raio1", "r2": "raio2", "r3": "raio3"}

# `--fd`, `--fb`, `--fm` → o prefixo dos arquivos embarcados e o nome
# PostScript que o iOS usa para pedir a fonte.
FAMILIAS = {
    "fd": ("Bricolage Grotesque", "bricolage_grotesque", "BricolageGrotesque"),
    "fb": ("Figtree", "figtree", "Figtree"),
    "fm": ("JetBrains Mono", "jetbrains_mono", "JetBrainsMono"),
}


def tokensDoSite() -> dict[str, str]:
    dados = json.loads(FONTE.read_text(encoding="utf-8"))
    css = SITE.read_text(encoding="utf-8")
    if css != WEB_FONTE.read_text(encoding="utf-8"):
        raise SystemExit("✗ site/design-tokens.css difere de design-system/web/tokens.css")
    if css != PORTAL.read_text(encoding="utf-8"):
        raise SystemExit("✗ site/portal/design-tokens.css difere dos tokens oficiais da Web")
    tokens = {}
    for abreviado, nome in CORES.items():
        esperado = dados["colors"][nome]
        if not re.search(rf"--sf-{nome}:\s*{re.escape(esperado)}\s*;", css, re.I):
            raise SystemExit(f"✗ Web: --sf-{nome} diverge de design-system/tokens.json")
        tokens[abreviado] = esperado
    for abreviado, nome in RAIOS.items():
        esperado = f'{dados["radii"][nome]}px'
        if not re.search(rf"--sf-{nome}:\s*{re.escape(esperado)}\s*;", css):
            raise SystemExit(f"✗ Web: --sf-{nome} diverge de design-system/tokens.json")
        tokens[abreviado] = esperado
    for abreviado, chave in (("fd", "display"), ("fb", "body"), ("fm", "mono")):
        esperado = dados["fontFamilies"][chave]
        if not re.search(rf"--sf-font-{chave}:\s*'{re.escape(esperado)}'\s*;", css):
            raise SystemExit(f"✗ Web: --sf-font-{chave} diverge de design-system/tokens.json")
        tokens[abreviado] = esperado
    return tokens


def conferirCores(tokens: dict[str, str]) -> list[str]:
    kotlin = ANDROID_TEMA.read_text(encoding="utf-8")
    swift = IOS_TEMA.read_text(encoding="utf-8")

    # Só o tema claro: o escuro é uma decisão própria do produto, e não uma
    # cópia do site — a cozinha à noite e a câmara fria pedem outro papel.
    claroKotlin = kotlin.split("private val CoresEscuras")[0]
    claroSwift = swift.split("static let escuras")[0]

    achados = []
    for token, nome in CORES.items():
        esperado = tokens.get(token, "").upper().lstrip("#")
        if not esperado:
            achados.append(f"o design system não declara mais `{token}` — reveja este mapa")
            continue

        kt = re.search(rf"{nome}\s*=\s*Color\(0xFF([0-9A-Fa-f]{{6}})\)", claroKotlin)
        if not kt:
            achados.append(f"Android: `{nome}` não encontrado no tema claro")
        elif kt.group(1).upper() != esperado:
            achados.append(
                f"Android: `{nome}` é #{kt.group(1).upper()}, tokens.json diz #{esperado} ({token})"
            )

        sw = re.search(rf"{nome}:\s*Color\(hex:\s*0x([0-9A-Fa-f]{{6}})\)", claroSwift)
        if not sw:
            achados.append(f"iOS: `{nome}` não encontrado no tema claro")
        elif sw.group(1).upper() != esperado:
            achados.append(
                f"iOS: `{nome}` é #{sw.group(1).upper()}, tokens.json diz #{esperado} ({token})"
            )
    return achados


def conferirRaios(tokens: dict[str, str]) -> list[str]:
    kotlin = ANDROID_TEMA.read_text(encoding="utf-8")
    swift = IOS_TEMA.read_text(encoding="utf-8")
    achados = []
    for token, nome in RAIOS.items():
        esperado = tokens.get(token, "").replace("px", "").strip()
        kt = re.search(rf"val {nome}\s*=\s*([\d.]+)\.dp", kotlin)
        sw = re.search(rf"let {nome}:\s*CGFloat\s*=\s*([\d.]+)", swift)
        for plataforma, achado in (("Android", kt), ("iOS", sw)):
            if not achado:
                achados.append(f"{plataforma}: `{nome}` não encontrado")
            elif achado.group(1).rstrip("0").rstrip(".") != esperado.rstrip("0").rstrip("."):
                achados.append(
                    f"{plataforma}: `{nome}` é {achado.group(1)}, tokens.json diz {esperado} ({token})"
                )
    return achados


# Arquivos que pedem a fonte pelo nome PostScript escrito à mão, em vez de
# passar pelas constantes de `Tipografia`. Fonte que não carrega **falha em
# silêncio**: o `custom` cai na fonte do sistema, compila e roda errado.
#
# `Tema.swift` não entra: lá os nomes são constantes, e quem os confere é
# `conferirFontes`. Aqui só entra arquivo com literal, e cada um precisa ter
# pelo menos um — arquivo listado que não rende nome nenhum quer dizer que a
# forma de pedir a fonte mudou e esta conferência parou de olhar sem avisar.
ARQUIVOS_COM_FONTE_DIRETA = [
    "ios/Saniflow/Design/Etiqueta+Desenho.swift",
    # A extensão de widget não importa o tema do aplicativo.
    "ios/SaniflowWidgets/AoVivo/VistasAoVivo.swift",
]

# Casa `Font.custom("…"` e a forma abreviada `.font(.custom("…"`.
NOME_POSTSCRIPT = re.compile(r'(?:Font)?\.custom\(\s*"([^"]+)"')


def conferirFonteDireta() -> list[str]:
    """Todo nome pedido por literal precisa existir em `ios/Fontes/`.

    O desenho da etiqueta pede a fonte pelo nome PostScript porque os tamanhos
    dela são fixos por decisão — a etiqueta é documento de largura conhecida. O
    preço disso é que um nome errado não quebra o build: só sai com outra letra,
    que é exatamente o modo de falha que esta ferramenta existe para pegar.
    """
    achados = []
    # `BricolageGrotesque-SemiBold` → prefixo `bricolage_grotesque`, variante `semibold`.
    prefixos = {postscript: prefixo for _, prefixo, postscript in FAMILIAS.values()}

    for relativo in ARQUIVOS_COM_FONTE_DIRETA:
        caminho = RAIZ / relativo
        if not caminho.exists():
            achados.append(f"iOS: `{relativo}` não existe — reveja esta lista")
            continue

        nomes = sorted(set(NOME_POSTSCRIPT.findall(caminho.read_text(encoding="utf-8"))))
        if not nomes:
            achados.append(
                f"iOS: `{relativo}` não pede nenhuma fonte por nome — "
                "ou saiu desta lista, ou esta conferência deixou de enxergá-lo"
            )
            continue

        for nome in nomes:
            familia, _, variante = nome.partition("-")
            prefixo = prefixos.get(familia)
            if not prefixo:
                achados.append(
                    f"iOS: `{relativo}` pede `{nome}`, de uma família ausente do design system"
                )
                continue
            arquivo = f"{prefixo}_{variante.lower()}.ttf"
            if not (IOS_FONTES / arquivo).exists():
                achados.append(
                    f"iOS: `{relativo}` pede `{nome}`, e `ios/Fontes/{arquivo}` não existe — "
                    "o `custom` cai calado na fonte do sistema"
                )
    return achados


def conferirPastaDeFontes() -> list[str]:
    """`res/font/` do Android só aceita fonte.

    O empacotador recusa qualquer outra extensão com um erro que não fala de
    fonte — fala de "resource merger". Um `LICENSE.txt` ali derrubou a rodada 17.
    A licença mora em `docs/licencas-de-fonte.txt`.
    """
    if not ANDROID_FONTES.exists():
        return []
    permitidas = {".ttf", ".otf", ".ttc", ".xml"}
    return [
        f"Android: `res/font/{f.name}` não é fonte — o empacotador recusa a pasta inteira"
        for f in sorted(ANDROID_FONTES.iterdir())
        if f.is_file() and f.suffix.lower() not in permitidas
    ]


def conferirFontes(tokens: dict[str, str]) -> list[str]:
    kotlin = ANDROID_TEMA.read_text(encoding="utf-8")
    swift = IOS_TEMA.read_text(encoding="utf-8")
    projeto = PROJETO_IOS.read_text(encoding="utf-8") if PROJETO_IOS.exists() else ""
    achados = []

    for token, (rotulo, prefixo, postscript) in FAMILIAS.items():
        declarada = tokens.get(token, "")
        if rotulo not in declarada:
            achados.append(
                f"o design system não usa mais `{rotulo}` em `{token}` — reveja este mapa"
            )
            continue

        embarcadas = sorted(ANDROID_FONTES.glob(f"{prefixo}_*.ttf")) if ANDROID_FONTES.exists() else []
        if not embarcadas:
            achados.append(
                f"Android: `{rotulo}` não está em res/font/ — a tela sai com a fonte do sistema"
            )
        elif f"R.font.{prefixo}_" not in kotlin:
            achados.append(f"Android: os arquivos de `{rotulo}` existem mas o tema não os usa")

        noPacote = sorted(IOS_FONTES.glob(f"{prefixo}_*.ttf")) if IOS_FONTES.exists() else []
        if not noPacote:
            achados.append(
                f"iOS: `{rotulo}` não está em ios/Fontes/ — a tela sai com a fonte do sistema"
            )
        else:
            if postscript not in swift:
                achados.append(f"iOS: os arquivos de `{rotulo}` existem mas o tema não os usa")
            # Fonte no pacote sem `UIAppFonts` não é registrada, e o
            # `Font.custom` cai em silêncio na fonte do sistema — o pior modo de
            # falha, porque compila, roda e fica errado.
            #
            # A conferência é por bloco, e não pelo arquivo inteiro: são dois
            # alvos, o aplicativo e a extensão de widget, cada um com o seu
            # `UIAppFonts`. Procurar o nome no texto todo deixaria passar a fonte
            # faltando em um deles — que é justamente o caso do widget saindo com
            # a fonte do sistema ao lado de uma tela com Instrument Sans.
            for alvo, registradas in listasDeUIAppFonts(projeto).items():
                for arquivo in noPacote:
                    if arquivo.name not in registradas:
                        achados.append(
                            f"iOS: `{arquivo.name}` não está em `UIAppFonts` de `{alvo}` — "
                            "o sistema não a registra e o `Font.custom` cai calado no padrão"
                        )
    return achados


def listasDeUIAppFonts(projeto: str) -> dict[str, set[str]]:
    """Cada bloco `UIAppFonts`, nomeado pelo alvo que o contém."""
    blocos: dict[str, set[str]] = {}
    alvo = "?"
    dentro = False
    for linha in projeto.split("\n"):
        cabecalho = re.match(r"^  (\w+):\s*$", linha)
        if cabecalho:
            alvo = cabecalho.group(1)
        if re.match(r"^\s*UIAppFonts:\s*$", linha):
            dentro = True
            blocos.setdefault(alvo, set())
            continue
        if dentro:
            item = re.match(r"^\s*-\s*(\S+\.ttf)\s*$", linha)
            if item:
                blocos[alvo].add(item.group(1))
            else:
                dentro = False
    return blocos


def main() -> int:
    if not SITE.exists():
        print(f"✗ não achei {SITE.relative_to(RAIZ)}")
        return 1

    tokens = tokensDoSite()
    achados = (
        conferirCores(tokens)
        + conferirRaios(tokens)
        + conferirFontes(tokens)
        + conferirFonteDireta()
        + conferirPastaDeFontes()
    )

    if achados:
        print(f"✗ {len(achados)} divergência(s) entre o site e os aplicativos:\n")
        for a in achados:
            print(f"  {a}")
        print("\nCorrija design-system/tokens.json e sincronize as três plataformas.")
        return 1

    print(
        f"✓ {len(CORES)} cores, {len(RAIOS)} raios e {len(FAMILIAS)} famílias "
        "iguais no site, no Android e no iOS."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
