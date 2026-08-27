#!/usr/bin/env python3
"""
Texto que não cabe.

O aplicativo é lido em aparelho estreito, muitas vezes com o corpo de letra
aumentado — cozinha industrial tem gente de cinquenta anos e luz ruim. Um nome de
preparação com quarenta caracteres, um custo de quatro dígitos ou um selo de
módulo com "Rotulagem nutricional" estouram a linha se ninguém disser o que
acontece quando não cabe.

Esta ferramenta procura os dois jeitos concretos de estourar que já apareceram
neste código:

1. **Caixa de largura fixa em volta de texto.** `Text(...).frame(width: 60)` no
   iOS e `Text(..., Modifier.width(60.dp))` no Android. A caixa não cresce com o
   corpo de letra; o texto cresce. Largura mínima resolve, largura fixa não.

2. **Coluna numérica sem limite de linha.** Numa tabela alinhada, um número que
   quebra em duas linhas desalinha a linha inteira das vizinhas. Vale para
   qualquer `Text` com `textAlign = TextAlign.End` / `alignment: .trailing` sem
   `maxLines` / `lineLimit`.

O que ela **não** faz: adivinhar se um texto é longo. Isso daria falso positivo
em toda linha da tela, e um conferidor que grita a cada arquivo é desligado na
primeira semana.

    python3 ferramentas/conferir-layout.py
"""
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent

ANDROID = RAIZ / "android/app/src/main/kotlin"
IOS = [RAIZ / "ios/Saniflow", RAIZ / "ios/SaniflowWidgets"]

# Elementos gráficos legitimamente quadrados: marcador, quadradinho de QR,
# indicador de sincronização. Não têm texto dentro e não estouram.
LARGURA_DE_ENFEITE = 24


def arquivos(raiz: Path, extensao: str):
    if not raiz.exists():
        return
    for f in sorted(raiz.rglob(f"*{extensao}")):
        yield f


def bloco_do_text(linhas: list[str], inicio: int) -> tuple[str, int]:
    """O `Text(...)` que começa em `inicio`, com os modificadores encadeados."""
    profundidade = 0
    pedaco = []
    i = inicio
    while i < len(linhas):
        linha = linhas[i]
        pedaco.append(linha)
        profundidade += linha.count("(") - linha.count(")")
        if profundidade <= 0 and i > inicio - 1:
            # Continua enquanto a linha seguinte for modificador encadeado.
            j = i + 1
            while j < len(linhas) and linhas[j].lstrip().startswith("."):
                pedaco.append(linhas[j])
                j += 1
            return "\n".join(pedaco), j
        i += 1
    return "\n".join(pedaco), i


def conferir_ios() -> list[str]:
    achados = []
    for raiz in IOS:
        for arquivo in arquivos(raiz, ".swift"):
            linhas = arquivo.read_text(encoding="utf-8").split("\n")
            i = 0
            while i < len(linhas):
                if "Text(" not in linhas[i]:
                    i += 1
                    continue
                trecho, proxima = bloco_do_text(linhas, i)
                onde = f"{arquivo.relative_to(RAIZ)}:{i + 1}"

                fixa = re.search(r"\.frame\(width: (\d+)", trecho)
                if fixa and int(fixa.group(1)) > LARGURA_DE_ENFEITE:
                    achados.append(
                        f"{onde}: texto em caixa de largura fixa ({fixa.group(1)}pt). "
                        "Use `minWidth:` — a caixa não cresce com o Dynamic Type, o texto cresce."
                    )

                if "alignment: .trailing" in trecho and "lineLimit" not in trecho:
                    achados.append(
                        f"{onde}: coluna alinhada à direita sem `lineLimit`. "
                        "Um número que quebra em duas linhas desalinha a tabela inteira."
                    )
                i = max(proxima, i + 1)
    return achados


def conferir_android() -> list[str]:
    achados = []
    for arquivo in arquivos(ANDROID, ".kt"):
        linhas = arquivo.read_text(encoding="utf-8").split("\n")
        i = 0
        while i < len(linhas):
            if not re.match(r"\s*Text\(", linhas[i]):
                i += 1
                continue
            trecho, proxima = bloco_do_text(linhas, i)
            onde = f"{arquivo.relative_to(RAIZ)}:{i + 1}"

            fixa = re.search(r"\.width\((\d+)\.dp\)", trecho)
            if fixa and int(fixa.group(1)) > LARGURA_DE_ENFEITE:
                achados.append(
                    f"{onde}: texto em caixa de largura fixa ({fixa.group(1)}dp). "
                    "Use `widthIn(min = …)` — a caixa não cresce com o corpo de letra, o texto cresce."
                )

            if "TextAlign.End" in trecho and "maxLines" not in trecho:
                achados.append(
                    f"{onde}: coluna alinhada à direita sem `maxLines`. "
                    "Um número que quebra em duas linhas desalinha a tabela inteira."
                )
            i = max(proxima, i + 1)
    return achados


def main() -> int:
    achados = conferir_ios() + conferir_android()
    if achados:
        print(f"✗ {len(achados)} lugares onde o texto pode estourar:\n")
        for a in achados:
            print(f"  {a}")
        print("\nTexto cortado numa tela de conformidade é dado perdido na inspeção.")
        return 1

    print("✓ Nenhuma caixa de largura fixa nem coluna numérica sem limite de linha.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
