#!/usr/bin/env python3
"""
O mesmo membro declarado duas vezes.

O aplicativo iOS espalha o repositório por vários arquivos, cada um com uma
`extension Repositorio`. Isso mantém os arquivos legíveis e cria um risco que o
Kotlin não tem: acrescentar um método sem saber que ele já existe noutro arquivo.
O compilador chama isso de `invalid redeclaration`, e descobrir custa uma rodada
inteira no runner de macOS — que é o mais lento e o mais caro do fluxo.

Foi exatamente o que aconteceu com `profissionais()` na rodada 15: já existia em
`RepositorioAcoes.swift`, filtrando só quem está ativo, e a tela de equipe
precisava de quem saiu também. Dois métodos com a mesma assinatura e propósitos
diferentes — o conserto foi nomear o novo pelo que ele faz.

A conferência é por **assinatura**, e não por nome: sobrecarga com parâmetros
diferentes é legítima em Swift e não pode ser acusada.

    python3 ferramentas/conferir-swift.py
"""
import re
import sys
from collections import defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FONTES = ["ios/Saniflow", "ios/SaniflowWidgets", "ios/SaniflowKit/Sources"]

# `extension Alguma` / `struct Alguma` / `final class Alguma` — o dono do membro.
DONO = re.compile(
    r"^(?:public |internal |private |fileprivate )?"
    r"(?:final )?(?:extension|struct|final class|class|enum|actor)\s+(\w+)",
    re.M,
)

# Declaração de método. Captura o nome e a lista crua de parâmetros.
METODO = re.compile(
    r"^\s*(?:@\w+(?:\([^)]*\))?\s+)*"
    r"(?:public |internal |private |fileprivate |open )?"
    r"(?:static |class )?"
    r"func\s+(\w+)\s*(\([^{]*?\))\s*(?:async\s*)?(?:throws\s*)?(?:->[^{]+)?\{",
    re.M | re.S,
)


def semComentarios(texto: str) -> str:
    texto = re.sub(r"/\*.*?\*/", "", texto, flags=re.S)
    return re.sub(r"//[^\n]*", "", texto)


def assinatura(nome: str, parametros: str) -> str:
    """`profissionais()`, `para(_: Dialeto)`.

    Rótulo **e** tipo. Só o rótulo não basta: `para(_ d: Dialeto)` e
    `para(_ i: ModeloDeImpressora)` são sobrecarga legítima e teriam a mesma
    chave — o conferidor acusaria código correto, e conferidor que grita à toa é
    desligado na primeira semana.
    """
    rotulos = []
    profundidade = 0
    atual = ""
    for c in parametros[1:-1]:
        if c in "([<":
            profundidade += 1
        elif c in ")]>":
            profundidade -= 1
        if c == "," and profundidade == 0:
            rotulos.append(atual)
            atual = ""
        else:
            atual += c
    if atual.strip():
        rotulos.append(atual)

    partes = []
    for bruto in rotulos:
        cabeca, _, cauda = bruto.partition(":")
        rotulo = cabeca.strip().split()[0] if cabeca.strip() else "_"
        # O tipo vai sem valor padrão e sem espaço, para `Int = 6` e `Int`
        # produzirem a mesma chave — o padrão não muda a assinatura.
        tipo = re.sub(r"\s+", "", cauda.split("=")[0]).lstrip("@").strip()
        partes.append(f"{rotulo}: {tipo}" if tipo else rotulo)
    return f"{nome}({', '.join(partes)})"


def donoDe(texto: str, posicao: int) -> str:
    """O último `extension`/`struct` aberto antes desta posição."""
    anteriores = [m for m in DONO.finditer(texto) if m.start() < posicao]
    return anteriores[-1].group(1) if anteriores else "<arquivo>"


# ── Delimitadores ────────────────────────────────────────────────────────
#
# Edição em massa que remove um argumento e deixa a chamada aberta produz um
# erro que o compilador chama de "Expecting ')'" e que custa uma rodada inteira.
# Aconteceu duas vezes: uma peguei à mão, a outra chegou ao CI. Contar
# delimitadores é barato e pega a classe toda.
#
# Texto e comentário saem antes da contagem — um parêntese dentro de uma frase
# não é código.
def semTextoNemComentario(codigo: str) -> str:
    codigo = re.sub(r'"""[\s\S]*?"""', '""', codigo)
    codigo = re.sub(r"'(?:[^'\\\n]|\\.)'", "''", codigo)
    codigo = re.sub(r'"(?:[^"\\\n]|\\.)*"', '""', codigo)
    codigo = re.sub(r"//[^\n]*", "", codigo)
    return re.sub(r"/\*[\s\S]*?\*/", "", codigo)


def conferirDelimitadores(caminho: Path, relativo) -> list:
    bruto = semTextoNemComentario(caminho.read_text(encoding="utf-8"))
    problemas = []
    for abre, fecha in ("{", "}"), ("(", ")"), ("[", "]"):
        diferenca = bruto.count(abre) - bruto.count(fecha)
        if diferenca:
            sobra = "aberto" if diferenca > 0 else "fechado"
            problemas.append(
                f"{relativo}: `{abre}{fecha}` desbalanceado — "
                f"{abs(diferenca)} a mais {sobra}"
            )
    return problemas


def main() -> int:
    porDonoEAssinatura: dict[tuple[str, str], list[str]] = defaultdict(list)
    arquivos = [f for base in FONTES for f in (RAIZ / base).rglob("*.swift")]

    desbalanceados = []
    for arquivo in sorted(arquivos):
        desbalanceados += conferirDelimitadores(arquivo, arquivo.relative_to(RAIZ))
        texto = semComentarios(arquivo.read_text(encoding="utf-8"))
        for m in METODO.finditer(texto):
            dono = donoDe(texto, m.start())
            chave = (dono, assinatura(m.group(1), m.group(2)))
            linha = texto[: m.start()].count("\n") + 1
            porDonoEAssinatura[chave].append(f"{arquivo.relative_to(RAIZ)}:{linha}")

    if desbalanceados:
        for d in desbalanceados:
            print(f"✗ {d}")
        print()
        print("Chamada aberta só aparece no compilador, e no iOS isso custa a rodada inteira.")
        return 1

    repetidos = {k: v for k, v in porDonoEAssinatura.items() if len(set(v)) > 1}
    if repetidos:
        for (dono, assin), lugares in sorted(repetidos.items()):
            print(f"✗ `{dono}.{assin}` declarado {len(lugares)} vezes:")
            for lugar in lugares:
                print(f"    {lugar}")
        print()
        print("Redeclaração só aparece no compilador, e no iOS isso custa a rodada inteira.")
        return 1

    print(f"✓ {len(arquivos)} arquivos Swift sem membro declarado duas vezes no mesmo tipo.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
