#!/usr/bin/env python3
"""
A etiqueta desenhada na tela tem os campos que a norma exige?

`ConferenciaDeEtiqueta` já garante que etiqueta incompleta não imprime. Esta
verificação responde a pergunta de cima: a tela que a pessoa confere **desenha**
os seis campos, nas duas plataformas, com os rótulos do site.

Nasceu da rodada em que a pré-visualização entrou: o desenho da etiqueta é
composto rótulo por rótulo em dois arquivos diferentes, e nada impediria alguém
de mexer no Swift, esquecer o Kotlin, e a mesma cozinha imprimir duas etiquetas
diferentes conforme o aparelho — exatamente o risco que o repositório existe
para não repetir.

Prova composição, não renderização: que o rótulo está no arquivo é fato
verificável aqui; que ele cabe na largura de 310dp com a letra aumentada é o
roteiro de docs/como-testar.md.

    python3 ferramentas/conferir-etiqueta.py
"""
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
KOTLIN_TEXTOS = RAIZ / "core/src/main/kotlin/br/com/saniflow/core/etiqueta/TextosDaEtiqueta.kt"
SWIFT_TEXTOS = RAIZ / "ios/SaniflowKit/Sources/SaniflowKit/Etiqueta/TextosDaEtiqueta.swift"

DESENHO = {
    "Android": RAIZ / "android/app/src/main/kotlin/br/com/saniflow/design/EtiquetaDesenhada.kt",
    "iOS": RAIZ / "ios/Saniflow/Design/Etiqueta+Desenho.swift",
}
TELA = {
    "Android": RAIZ / "android/app/src/main/kotlin/br/com/saniflow/telas/TelaPreviaDaEtiqueta.kt",
    "iOS": RAIZ / "ios/Saniflow/Telas/TelaPreviaDaEtiqueta.swift",
}

# ── O que a etiqueta precisa desenhar ─────────────────────────────────────
#
# Os nomes são os das constantes, e não as frases: frase igual nos dois lados é
# o que conferir-espelho.py cobra. Aqui o que se cobra é o uso.
CAMPOS = [
    ("ROTULO_MANIPULACAO", "rotuloManipulacao"),
    ("ROTULO_VALIDADE", "rotuloValidade"),
    ("ROTULO_CONSERVACAO", "rotuloConservacao"),
    ("ROTULO_LOTE", "rotuloLote"),
    ("ROTULO_RESPONSAVEL", "rotuloResponsavel"),
    ("CABECALHO", "cabecalho"),
]

# A tela de conferência precisa ler o núcleo, e não decidir por conta.
DO_NUCLEO = ["ConferenciaDeEtiqueta"]

# Frases que o site promete na etiqueta impressa.
DO_SITE = ["MANIPULAÇÃO", "VALIDADE", "CONSERVAÇÃO", "LOTE", "RESPONSÁVEL"]

# ── Espelho das constantes ────────────────────────────────────────────────
#
# `\s*` em volta do `=` de propósito: a declaração pode quebrar a linha antes do
# literal, e um padrão preso à mesma linha deixaria a frase longa fora da
# comparação **em silêncio** — que é pior que divergir com alarme.
CONSTANTE_KT = re.compile(r'const val \w+\s*=\s*"((?:[^"\\]|\\.)*)"')
CONSTANTE_SW = re.compile(r'static let \w+\s*=\s*"((?:[^"\\]|\\.)*)"')


def texto(caminho: Path) -> str:
    return caminho.read_text(encoding="utf-8") if caminho.exists() else ""


def main() -> int:
    achados = []
    conferidos = 0

    print("Etiqueta · campos desenhados")
    print("─" * 28)

    for plataforma, caminho in DESENHO.items():
        corpo = texto(caminho)
        if not corpo:
            achados.append(f"{plataforma}: não achei {caminho.relative_to(RAIZ)}")
            print(f"  ✗ {plataforma} — arquivo ausente")
            continue

        faltando = []
        for constanteKt, constanteSw in CAMPOS:
            conferidos += 1
            alvo = constanteKt if plataforma == "Android" else constanteSw
            if alvo not in corpo:
                faltando.append(alvo)

        if faltando:
            print(f"  ✗ {plataforma} — falta desenhar: {', '.join(faltando)}")
            achados.append(f"{plataforma} não desenha {', '.join(faltando)}")
        else:
            print(f"  ✓ {plataforma}")

    print("\nTela de conferência")
    print("─" * 19)
    for plataforma, caminho in TELA.items():
        corpo = texto(caminho)
        ausentes = [a for a in DO_NUCLEO if a not in corpo]
        conferidos += len(DO_NUCLEO)
        if not corpo:
            print(f"  ✗ {plataforma} — arquivo ausente")
            achados.append(f"{plataforma}: tela de prévia ausente")
        elif ausentes:
            print(f"  ✗ {plataforma} — decide sozinha, sem {', '.join(ausentes)}")
            achados.append(f"{plataforma}: prévia sem {', '.join(ausentes)}")
        else:
            print(f"  ✓ {plataforma}")

    print("\nRótulos do site")
    print("─" * 15)
    kotlin, swift = texto(KOTLIN_TEXTOS), texto(SWIFT_TEXTOS)
    for frase in DO_SITE:
        conferidos += 2
        nos_dois = frase in kotlin and frase in swift
        print(f"  {'✓' if nos_dois else '✗'} {frase}")
        if not nos_dois:
            achados.append(f"rótulo «{frase}» não está nos dois núcleos")

    # ── Espelho das constantes ────────────────────────────────────────────
    #
    # Toda constante do Kotlin precisa ter par no Swift com a mesma frase. O
    # conferidor de espelho compara arquivos declarados em pares; este confere
    # dentro do par, valor por valor, porque a etiqueta é onde uma frase
    # divergente vira duas etiquetas contraditórias para o mesmo lote.
    print("\nEspelho das frases")
    print("─" * 18)
    frasesKt = set(CONSTANTE_KT.findall(kotlin))
    frasesSw = set(CONSTANTE_SW.findall(swift))
    conferidos += len(frasesKt)

    # Nenhuma frase encontrada é falha, e não sucesso vazio: quer dizer que o
    # formato do arquivo mudou e este conferidor parou de olhar para alguma
    # coisa sem ninguém notar.
    if not frasesKt or not frasesSw:
        print("  ✗ nenhuma constante lida — o formato dos arquivos de texto mudou")
        achados.append("as constantes da etiqueta não foram encontradas em um dos lados")
    else:
        soKotlin = sorted(frasesKt - frasesSw)
        soSwift = sorted(frasesSw - frasesKt)
        if soKotlin or soSwift:
            for frase in soKotlin:
                print(f"  ✗ só no Kotlin: «{frase}»")
            for frase in soSwift:
                print(f"  ✗ só no Swift: «{frase}»")
            achados.append(
                f"{len(soKotlin) + len(soSwift)} frase(s) da etiqueta fora do espelho"
            )
        else:
            print(f"  ✓ {len(frasesKt)} frases idênticas nos dois lados")

    print()
    if achados:
        print(f"✗ {len(achados)} divergência(s) na etiqueta.")
        print("Etiqueta incompleta parece registro e não sustenta autuação.")
        return 1

    print(f"✓ {conferidos} conferências: a etiqueta desenha o que a norma exige,")
    print("  nas duas plataformas, com os rótulos do site.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
