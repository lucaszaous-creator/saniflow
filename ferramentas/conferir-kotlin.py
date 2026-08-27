#!/usr/bin/env python3
"""
Erros de import que o compilador pega tarde e caro.

Existe porque uma lição escrita em prosa não impediu a repetição. O
`encodeToString` sem import derrubou a compilação na rodada 2, virou uma linha
no diário do README, e mesmo assim voltou na rodada 11 — em outro arquivo, pela
mesma causa. Prosa informa; verificação impede.

São checagens textuais, não análise de tipos. Não substituem o compilador:
antecipam em segundos o que ele diria em minutos, e só para os erros que já
custaram uma rodada.

    python3 ferramentas/conferir-kotlin.py
"""
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FONTES = ["core/src", "android/app/src"]

CHAMADA = re.compile(r'(?:(\w+)\s*\.\s*)?\bencodeToString\s*\(')

# Operador de fluxo antes de `collectAsState` na mesma expressão: constrói um
# Flow novo a cada recomposição, e o `collectAsState` reassina o novo a cada
# vez. O lint do Android chama isso de `FlowOperatorInvokedInComposition`, e
# custa uma rodada inteira descobrir lá.
OPERADOR_NA_COMPOSICAO = re.compile(
    r'\.\s*(map|filter|combine|distinctUntilChanged|flatMapLatest|onEach)\s*[({][\s\S]{0,200}?\.\s*collectAsState'
)

# `Base64.encodeToString(bytes, flags)` é do Android e não tem nada com
# serialização. Distinguir pelo receptor evita o falso positivo que faria
# alguém desligar esta ferramenta na primeira semana.
RECEPTORES_ALHEIOS = {"Base64"}


def argumentos(texto: str, abre: int) -> int:
    """Conta argumentos de nível superior a partir do parêntese em `abre`."""
    profundidade, virgulas, i = 0, 0, abre
    while i < len(texto):
        c = texto[i]
        if c in "([{":
            profundidade += 1
        elif c in ")]}":
            profundidade -= 1
            if profundidade == 0:
                miolo = texto[abre + 1:i].strip()
                return 0 if not miolo else virgulas + 1
        elif c == "," and profundidade == 1:
            virgulas += 1
        elif c == '"':
            i += 1
            while i < len(texto) and texto[i] != '"':
                i += 2 if texto[i] == "\\" else 1
        i += 1
    return -1


def usaExtensaoDeTopo(codigo: str) -> bool:
    """Verdadeiro quando há `algo.encodeToString(umValorSo)` da kotlinx."""
    for m in CHAMADA.finditer(codigo):
        if (m.group(1) or "") in RECEPTORES_ALHEIOS:
            continue
        if argumentos(codigo, m.end() - 1) == 1:
            return True
    return False


def sem_comentarios(texto: str) -> str:
    texto = re.sub(r'/\*[\s\S]*?\*/', '', texto)
    return re.sub(r'//[^\n]*', '', texto)


def conferir(caminho: Path) -> list[str]:
    bruto = caminho.read_text(encoding="utf-8")
    codigo = sem_comentarios(bruto)
    relativo = caminho.relative_to(RAIZ)
    problemas = []

    imports = re.findall(r'^import\s+([\w.]+)', codigo, re.M)

    for repetido in {i for i in imports if imports.count(i) > 1}:
        problemas.append(f"{relativo}: import repetido de `{repetido}`")

    # Dois imports de nomes finais iguais e caminhos diferentes: ambiguidade.
    porNomeFinal: dict[str, set[str]] = {}
    for i in imports:
        porNomeFinal.setdefault(i.rsplit(".", 1)[-1], set()).add(i)
    for nome, caminhos in porNomeFinal.items():
        if len(caminhos) > 1 and nome[0].isupper():
            problemas.append(
                f"{relativo}: `{nome}` importado de {len(caminhos)} lugares — "
                + ", ".join(sorted(caminhos))
            )

    for m in OPERADOR_NA_COMPOSICAO.finditer(codigo):
        linha = codigo[:m.start()].count("\n") + 1
        problemas.append(
            f"{relativo}:{linha}: `.{m.group(1)}` antes de `collectAsState` — o operador "
            "constrói um Flow novo a cada recomposição. Colete o estado inteiro e leia o "
            "campo, ou embrulhe em `remember`."
        )

    if usaExtensaoDeTopo(codigo) and "kotlinx.serialization.encodeToString" not in imports:
        problemas.append(
            f"{relativo}: falta `import kotlinx.serialization.encodeToString` — a forma "
            "com tipo reificado é extensão de topo; sem o import só a sobrecarga "
            "(serializador, valor) fica visível"
        )

    return problemas


def main() -> int:
    arquivos = [f for base in FONTES for f in (RAIZ / base).rglob("*.kt")]
    problemas = [p for f in sorted(arquivos) for p in conferir(f)]

    if problemas:
        for p in problemas:
            print(f"✗ {p}")
        print()
        print(f"{len(problemas)} problema(s) em {len(arquivos)} arquivos Kotlin.")
        return 1

    print(f"✓ {len(arquivos)} arquivos Kotlin sem import ambíguo, repetido ou faltando.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
