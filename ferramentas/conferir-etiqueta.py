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

    print("Domínio histórico de etiqueta · campos desenhados")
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

    # Etapa 2 da impressão de etiquetas (04/11/2026): o Android imprime direto
    # na térmica, por Bluetooth já pareado ou Wi-Fi, sem varrer o ambiente (sem
    # BLUETOOTH_SCAN nem localização para imprimir). O iOS segue com a impressão
    # fora do target até ser compilada e testada num Mac.
    print("\nImpressão direta: Android e iOS")
    grafo_android = texto(RAIZ / 'android/app/src/main/kotlin/br/com/saniflow/navegacao/NavegacaoSaniflow.kt')
    grafo_ios = texto(RAIZ / 'ios/Saniflow/Telas/TelaRaiz.swift')
    etiquetar_ios = texto(RAIZ / 'ios/Saniflow/Telas/TelaEtiquetar.swift')
    validades_ios = texto(RAIZ / 'ios/Saniflow/Telas/TelaValidades.swift')
    manifesto = texto(RAIZ / 'android/app/src/main/AndroidManifest.xml')
    projeto = texto(RAIZ / 'ios/project.yml')
    conferidos += 2
    if not grafo_android or 'TelaImpressoras(' not in grafo_android or 'TelaNovoLote(' not in grafo_android:
        achados.append('Android: navegação sem a tela de impressoras ou sem a produção')
    else:
        print('  ✓ Android: produção e tela de impressoras na navegação')
    if not grafo_ios or 'TelaEtiquetar(' not in grafo_ios or 'TelaNovoLote(' not in etiquetar_ios:
        achados.append('iOS: a aba Produção deve abrir o Etiquetar, com o registro passo a passo a um toque')
    elif 'TelaImpressoras(' not in etiquetar_ios or 'TelaFilaDeImpressao(' not in etiquetar_ios or 'TelaFilaDeImpressao(' not in validades_ios:
        achados.append('iOS: Etiquetar e Validades precisam chegar às impressoras e à fila de impressão')
    else:
        print('  ✓ iOS: Etiquetar imprime na térmica (ou em PDF) e Validades reimprime pela fila')
    conferidos += 1
    if (not manifesto or 'br.com.saniflow.impressao.ServicoDeImpressao' not in manifesto
            or 'android.permission.BLUETOOTH_CONNECT' not in manifesto
            or 'BLUETOOTH_SCAN' in manifesto or 'BLUETOOTH_ADMIN' in manifesto):
        achados.append('Android: impressão direta precisa do serviço e só da permissão de conexão Bluetooth')
    else:
        print('  ✓ Android: serviço de impressão e só a permissão de conexão Bluetooth')
    conferidos += 1
    if 'Impressao/**' in projeto or 'TelaImpressaoEImpressoras.swift' in projeto or 'NSBluetoothAlwaysUsageDescription' not in projeto:
        achados.append('iOS: a impressão precisa estar no target, com o texto de permissão do Bluetooth')
    else:
        print('  ✓ iOS: impressão no target, com o texto de permissão do Bluetooth')

    print("\nRótulos históricos compartilhados")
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
