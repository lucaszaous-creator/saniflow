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


# Modificadores do Compose que são extensão de topo: cada um precisa do próprio
# import, e usar sem ele é `Unresolved reference` — não aviso.
#
# A lista é curta e escrita à mão de propósito. Varrer todo `.nome(` de um
# arquivo Compose acusaria `linha.width` de um objeto qualquer, e um verificador
# que grita à toa é desligado na primeira semana.
MODIFICADORES = {
    "width": "androidx.compose.foundation.layout.width",
    "height": "androidx.compose.foundation.layout.height",
    "size": "androidx.compose.foundation.layout.size",
    "widthIn": "androidx.compose.foundation.layout.widthIn",
    "heightIn": "androidx.compose.foundation.layout.heightIn",
    "sizeIn": "androidx.compose.foundation.layout.sizeIn",
    "padding": "androidx.compose.foundation.layout.padding",
    "fillMaxWidth": "androidx.compose.foundation.layout.fillMaxWidth",
    "fillMaxHeight": "androidx.compose.foundation.layout.fillMaxHeight",
    "fillMaxSize": "androidx.compose.foundation.layout.fillMaxSize",
    "offset": "androidx.compose.foundation.layout.offset",
    "aspectRatio": "androidx.compose.foundation.layout.aspectRatio",
    "wrapContentWidth": "androidx.compose.foundation.layout.wrapContentWidth",
    "wrapContentHeight": "androidx.compose.foundation.layout.wrapContentHeight",
    "navigationBarsPadding": "androidx.compose.foundation.layout.navigationBarsPadding",
    "windowInsetsPadding": "androidx.compose.foundation.layout.windowInsetsPadding",
    "imePadding": "androidx.compose.foundation.layout.imePadding",
    "statusBarsPadding": "androidx.compose.foundation.layout.statusBarsPadding",
    "background": "androidx.compose.foundation.background",
    "border": "androidx.compose.foundation.border",
    "clickable": "androidx.compose.foundation.clickable",
    "verticalScroll": "androidx.compose.foundation.verticalScroll",
    "horizontalScroll": "androidx.compose.foundation.horizontalScroll",
    "clip": "androidx.compose.ui.draw.clip",
    "alpha": "androidx.compose.ui.draw.alpha",
    "rotate": "androidx.compose.ui.draw.rotate",
    "semantics": "androidx.compose.ui.semantics.semantics",
    "clearAndSetSemantics": "androidx.compose.ui.semantics.clearAndSetSemantics",
    "testTag": "androidx.compose.ui.platform.testTag",
}

# ── Composables de topo que exigem import ────────────────────────────────
#
# Quinta vez que import faltando derruba a compilação: `item` na rodada 2,
# `CampoDeTextoSimples` na 11, `width` na 14, e na 18 um `Box` cujo import saiu
# junto com uma limpeza — o símbolo continuou uma linha abaixo, e a varredura
# acima só olhava para `Modifier.x(`, nunca para o composable em si.
#
# São só os do androidx: peça própria deste repositório mora em
# `br.com.saniflow.design`, e conferi-la aqui exigiria resolver o pacote de cada
# arquivo — trabalho que o compilador já faz melhor. O que se cobra é o que vem
# de fora e não tem como ser encontrado sem `import`.
COMPOSABLES = {
    "Box": "androidx.compose.foundation.layout.Box",
    "Row": "androidx.compose.foundation.layout.Row",
    "Column": "androidx.compose.foundation.layout.Column",
    "Spacer": "androidx.compose.foundation.layout.Spacer",
    "LazyColumn": "androidx.compose.foundation.lazy.LazyColumn",
    "LazyRow": "androidx.compose.foundation.lazy.LazyRow",
    "Canvas": "androidx.compose.foundation.Canvas",
    "Image": "androidx.compose.foundation.Image",
    "Text": "androidx.compose.material3.Text",
    "Icon": "androidx.compose.material3.Icon",
}

# `Box(` no começo de uma expressão. O ponto antes exclui `Foo.Box(` e o uso
# escrito por extenso (`androidx.compose.foundation.layout.Box(`), que dispensa
# import e não pode virar alarme falso.
def composablesUsados(codigo: str) -> set[str]:
    return {
        m.group(1)
        for m in re.finditer(r"(?<![\w.])([A-Z][A-Za-z0-9]*)\s*\(", codigo)
    }

# `Modifier.width(` ou `.width(` logo depois de outro modificador encadeado.
# Ancorar em `Modifier` evita confundir com propriedade de outro objeto.
ENCADEAMENTO = re.compile(
    r"Modifier(?:\s*\n\s*)?(?:\.\w+\([^\n]*\)?(?:\s*\n\s*)?)*\.(\w+)\(",
)


def modificadoresUsados(codigo: str) -> set[str]:
    """Nomes de modificador encadeados a partir de `Modifier` neste arquivo."""
    usados = set()
    for trecho in re.finditer(r"Modifier\b((?:\s*\.\w+\([^;]{0,400}?\))+)", codigo, re.S):
        usados.update(re.findall(r"\.(\w+)\(", trecho.group(1)))
    return usados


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


# ── Símbolo do próprio repositório usado sem import ──────────────────────
#
# Rodada 18: `NormasDaEtiqueta` entrou em `Etiqueta.kt` e foi usado no teste sem
# o import; a compilação do núcleo caiu. Este arquivo já varria `core/src`, então
# não era cobertura que faltava — era regra. As varreduras anteriores conheciam
# uma lista fixa de símbolos do androidx e nada do que o repositório declara.
#
# Só entram declarações de topo: tipo aninhado (`ModeloDeNovaEtiqueta.Estado`),
# constante de enum (`SituacaoDaUnidade.NO_PRAZO`) e membro de companion são
# alcançados pelo nome de fora e não precisam de import próprio.
DECLARACAO_DE_TOPO = re.compile(
    r"^(?:public |internal |private )?"
    r"(?:data |value |sealed |enum |abstract |open |annotation )*"
    r"(?:class|object|interface|fun|val|var)\s+(?:<[^>]*>\s+)?([^\n(={]+)",
    re.M,
)

# Qualquer declaração, em qualquer profundidade: serve para saber o que o próprio
# arquivo já define — tipo aninhado inclusive, que é alcançável sem import de
# dentro dele.
DECLARACAO_AQUI = re.compile(
    r"\b(?:class|object|interface|fun|val|var)\s+(?:<[^>]*>\s+)?(\w+)"
)


def nomeDeclarado(bruto: str) -> str | None:
    """O nome que a declaração cria, sem o receptor da extensão.

    `fun String.paraDominio(` declara `paraDominio`, e não `String`, e
    `fun Map<A, B>.serializar(` declara `serializar` — indexar o receptor faria o
    conferidor exigir `import` de `Map` e de `String` em meio repositório.

    Os genéricos saem antes do corte por ponto, senão `Map<A, B>.serializar`
    seria cortado no `<` e o receptor voltaria a ser tomado pelo nome.
    """
    anterior = None
    while anterior != bruto:                       # `List<Map<A, B>>` aninhado
        anterior = bruto
        bruto = re.sub(r"<[^<>]*>", "", bruto)
    nome = bruto.split(":")[0].strip().rstrip(".").split(".")[-1].strip()
    return nome if re.fullmatch(r"[A-Z]\w*", nome) else None


def declaracoesDoRepositorio(arquivos: list[Path]) -> dict[str, set[str]]:
    """Nome declarado no topo → pacotes que o declaram."""
    indice: dict[str, set[str]] = {}
    for f in arquivos:
        texto = sem_comentarios(f.read_text(encoding="utf-8"))
        pacote = re.search(r"^package\s+([\w.]+)", texto, re.M)
        if not pacote:
            continue
        for bruto in DECLARACAO_DE_TOPO.findall(texto):
            if nome := nomeDeclarado(bruto):
                indice.setdefault(nome, set()).add(pacote.group(1))
    return indice


def usadosSemPonto(codigo: str) -> set[str]:
    """Nomes em maiúscula usados sem qualificador antes.

    O ponto exclui `Rotas.INICIO` e `RepositorioDeTemperaturas.LinhaDeEquipamento`:
    quem qualifica já disse onde o símbolo mora.

    O texto sai antes da varredura: `"Lote impresso"` é frase na tela, não uso do
    tipo `Lote`, e cobrá-lo seria o conferidor gritando à toa.
    """
    corpo = re.sub(r"^import .*$", "", codigo, flags=re.M)
    return {m.group(1) for m in re.finditer(r"(?<![\w.])([A-Z]\w*)", semTextoNemComentario(corpo))}


def conferirSimbolosDoRepositorio(
    codigo: str, relativo, imports: list[str], indice: dict[str, set[str]]
) -> list[str]:
    pacote = re.search(r"^package\s+([\w.]+)", codigo, re.M)
    if not pacote or not indice:
        return []
    meu = pacote.group(1)

    importados = {i.rsplit(".", 1)[-1] for i in imports}
    # `import a.b.C as D` deixa o nome utilizável como D; os dois contam.
    importados |= set(re.findall(r"^import\s+[\w.]+\s+as\s+(\w+)", codigo, re.M))
    aqui = set(DECLARACAO_AQUI.findall(codigo))

    problemas = []
    for nome in sorted(usadosSemPonto(codigo)):
        donos = indice.get(nome)
        if not donos or nome in importados or nome in aqui or meu in donos:
            continue
        onde = ", ".join(f"{d}.{nome}" for d in sorted(donos))
        problemas.append(f"{relativo}: usa `{nome}` sem import — mora em {onde}")
    return problemas


def conferir(caminho: Path, indice: dict[str, set[str]] | None = None) -> list[str]:
    bruto = caminho.read_text(encoding="utf-8")
    codigo = sem_comentarios(bruto)
    relativo = caminho.relative_to(RAIZ)
    problemas = []

    problemas += conferirDelimitadores(caminho, relativo)

    imports = re.findall(r'^import\s+([\w.]+)', codigo, re.M)

    problemas += conferirSimbolosDoRepositorio(codigo, relativo, imports, indice or {})

    for repetido in {i for i in imports if imports.count(i) > 1}:
        problemas.append(f"{relativo}: import repetido de `{repetido}`")

    # Dois imports de nomes finais iguais e caminhos diferentes: ambiguidade.
    porNomeFinal: dict[str, set[str]] = {}
    for i in imports:
        porNomeFinal.setdefault(i.rsplit(".", 1)[-1], set()).add(i)
    for nome, caminhos in porNomeFinal.items():
        if nome and len(caminhos) > 1 and nome[0].isupper():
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

    # Modificador do Compose usado sem o import da extensão.
    #
    # Terceira vez que import faltando derruba a compilação inteira numa rodada:
    # `item` na rodada 2, `CampoDeTextoSimples` na 11, `width` na 14. Prosa
    # informa e não impede.
    if "androidx.compose" in codigo:
        for nome in sorted(modificadoresUsados(codigo) & MODIFICADORES.keys()):
            if MODIFICADORES[nome] not in imports:
                problemas.append(
                    f"{relativo}: usa `Modifier.{nome}(` sem "
                    f"`import {MODIFICADORES[nome]}`"
                )

        # O composable em si, e não só o modificador encadeado nele.
        semTexto = semTextoNemComentario(codigo)
        for nome in sorted(composablesUsados(semTexto) & COMPOSABLES.keys()):
            if COMPOSABLES[nome] not in imports:
                problemas.append(
                    f"{relativo}: desenha `{nome}(` sem `import {COMPOSABLES[nome]}`"
                )

    if usaExtensaoDeTopo(codigo) and "kotlinx.serialization.encodeToString" not in imports:
        problemas.append(
            f"{relativo}: falta `import kotlinx.serialization.encodeToString` — a forma "
            "com tipo reificado é extensão de topo; sem o import só a sobrecarga "
            "(serializador, valor) fica visível"
        )

    return problemas


def main() -> int:
    arquivos = sorted(f for base in FONTES for f in (RAIZ / base).rglob("*.kt"))
    indice = declaracoesDoRepositorio(arquivos)
    problemas = [p for f in arquivos for p in conferir(f, indice)]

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
