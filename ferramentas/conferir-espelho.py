#!/usr/bin/env python3
"""
Confere que o Kotlin e o Swift dizem a mesma coisa.

O risco central deste repositório é o domínio divergir entre as duas
implementações. Os testes dos dois lados cobrem as fórmulas; esta ferramenta
cobre o que teste não pega bem: o texto voltado à pessoa. Mensagem de erro de
entrada, explicação de permissão e frase de validação de produto aparecem nas
duas linguagens, e uma revisão que altera só um lado passa despercebida — até a
mesma cozinha ler duas frases diferentes conforme o aparelho.

Compara conjuntos de literais, e não a ordem nem a sintaxe: o que precisa bater
é o que a pessoa lê.

    python3 ferramentas/conferir-espelho.py
"""
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent

# (rótulo, arquivo Kotlin, arquivo Swift)
PARES = [
    ("Entrada e credencial",
     "core/src/main/kotlin/br/com/saniflow/core/acesso/Entrada.kt",
     "ios/SaniflowKit/Sources/SaniflowKit/Acesso/Entrada.swift"),
    ("Permissões",
     "core/src/main/kotlin/br/com/saniflow/core/acesso/Permissao.kt",
     "ios/SaniflowKit/Sources/SaniflowKit/Acesso/Permissao.swift"),
    ("Cadastro de produto",
     "core/src/main/kotlin/br/com/saniflow/core/cadastro/RascunhoDeProduto.kt",
     "ios/SaniflowKit/Sources/SaniflowKit/Cadastro/RascunhoDeProduto.swift"),
    ("Textos da etiqueta",
     "core/src/main/kotlin/br/com/saniflow/core/etiqueta/TextosDaEtiqueta.kt",
     "ios/SaniflowKit/Sources/SaniflowKit/Etiqueta/TextosDaEtiqueta.swift"),
    ("Modelo de visita",
     "core/src/main/kotlin/br/com/saniflow/core/cadastro/RascunhoDeRoteiro.kt",
     "ios/SaniflowKit/Sources/SaniflowKit/Cadastro/RascunhoDeRoteiro.swift"),
    ("Resposta tipada",
     "core/src/main/kotlin/br/com/saniflow/core/checklist/RespostaTipada.kt",
     "ios/SaniflowKit/Sources/SaniflowKit/Checklist/RespostaTipada.swift"),
    ("Ocorrências",
     "core/src/main/kotlin/br/com/saniflow/core/ocorrencia/Ocorrencia.kt",
     "ios/SaniflowKit/Sources/SaniflowKit/Ocorrencia/Ocorrencia.swift"),
    ("Recuperação de senha",
     "core/src/main/kotlin/br/com/saniflow/core/acesso/Recuperacao.kt",
     "ios/SaniflowKit/Sources/SaniflowKit/Acesso/Recuperacao.swift"),
    ("Plano de ação em 5W2H",
     "core/src/main/kotlin/br/com/saniflow/core/relatorio/Acao5W2H.kt",
     "ios/SaniflowKit/Sources/SaniflowKit/Relatorio/Acao5W2H.swift"),
    ("Manutenção e calibração",
     "core/src/main/kotlin/br/com/saniflow/core/manutencao/RegraDeManutencao.kt",
     "ios/SaniflowKit/Sources/SaniflowKit/Manutencao/RegraDeManutencao.swift"),
]

# Frase voltada à pessoa: começa com maiúscula e termina em pontuação de frase.
FRASE = re.compile(r'^[A-ZÀ-Ú].*[.?!]$')

# Interpolação: `$teto` e `${...}` no Kotlin, `\(...)` no Swift. Vira um curinga
# para os dois lados poderem ser comparados como texto.
INTERPOLACAO_KT = re.compile(r'\$\{[^}]*\}|\$[A-Za-zÀ-ú_][A-Za-z0-9À-ú_.]*')
INTERPOLACAO_SW = re.compile(r'\\\([^)]*\)')


def literais(caminho: Path, interpolacao: re.Pattern) -> set[str]:
    texto = caminho.read_text(encoding="utf-8")
    # Remove comentários de linha para não capturar exemplo escrito em prosa.
    texto = re.sub(r'^\s*(//|\*|/\*).*$', '', texto, flags=re.MULTILINE)
    achados = set()
    for bruto in re.findall(r'"((?:[^"\\]|\\.)*)"', texto):
        limpo = interpolacao.sub("«»", bruto).strip()
        if FRASE.match(limpo):
            achados.add(limpo)
    return achados


def main() -> int:
    problemas = 0
    for rotulo, kt, sw in PARES:
        caminho_kt, caminho_sw = RAIZ / kt, RAIZ / sw
        for c in (caminho_kt, caminho_sw):
            if not c.exists():
                print(f"✗ {rotulo}: arquivo ausente — {c.relative_to(RAIZ)}")
                return 1

        no_kotlin = literais(caminho_kt, INTERPOLACAO_KT)
        no_swift = literais(caminho_sw, INTERPOLACAO_SW)

        so_kotlin = sorted(no_kotlin - no_swift)
        so_swift = sorted(no_swift - no_kotlin)

        if so_kotlin or so_swift:
            problemas += 1
            print(f"✗ {rotulo}: {len(so_kotlin) + len(so_swift)} frase(s) fora de sincronia")
            for f in so_kotlin:
                print(f"    só no Kotlin: {f}")
            for f in so_swift:
                print(f"    só no Swift:  {f}")
        else:
            print(f"✓ {rotulo}: {len(no_kotlin)} frases idênticas nos dois lados")

    if problemas:
        print()
        print("Mudança de regra altera os dois lados no mesmo commit.")
        print("Ver a seção 'Um domínio, duas implementações' do README.")
        return 1

    print()
    print("Kotlin e Swift dizem a mesma coisa.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
