#!/usr/bin/env python3
"""
Nenhuma sobra do modo de demonstração no portal publicado.

O portal só abre com uma conta (decisão de 05/11/2026): não há demonstração
pública, nem prévia sem conta, nem organização ou pessoa fictícia. O código
publicado em site/portal é lido por qualquer um no navegador, e ramo morto com
"Na prévia nada é gravado", "Consultoria Nutri+ (prévia)" ou `demoName` mostra
o produto a quem não tem conta e parece amador. A limpeza de 05/11/2026 tirou
esses ramos; esta conferência impede que voltem.

Falha quando um arquivo .js, .html ou .css de site/portal (fora das pastas de
dados e vídeos) tem:

- `demo` no começo de palavra (demo, demoName, demonstração, demonstrativo,
  demostración), "ilustrativo" ou "fictício";
- "sem conta", "dados de exemplo", "registros de exemplo";
- uma das pessoas ou organizações fictícias da antiga demonstração;
- "prévia" fora das prévias que são do produto (PERMITIDAS abaixo: a prévia
  flutuante de lote, leitura e NC, a do resumo semanal, a da etiqueta, a do
  cabeçalho do PDF e a do documento do manual).

Prévia de verdade nova entra em PERMITIDAS com o nome do que ela mostra.

    python3 ferramentas/conferir-sem-demonstracao.py
"""
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PORTAL = RAIZ / "site/portal"

PROIBIDAS = [
    (re.compile(r"(?<![a-z])demo", re.I), "demonstração"),
    (re.compile(r"demostraci", re.I), "demonstração em espanhol"),
    (re.compile(r"ilustrativ", re.I), "dado ilustrativo"),
    (re.compile(r"fict[ií]ci", re.I), "dado fictício"),
    (re.compile(r"\bsem conta\b", re.I), "ramo sem conta"),
    (re.compile(r"\b(dados|registros|números|pessoas) de exemplo\b", re.I), "dado de exemplo"),
    (re.compile(r"Nutri\+|Ana Nogueira|Restaurante Sabor|Rede Sabor Bom|Júlia Ramos|Serra Azul|Vale Verde", re.I), "pessoa ou organização fictícia"),
    (re.compile(r"vista previa interactiva|pr[ée]via interativa|pr[ée]via comercial", re.I), "prévia comercial"),
]

# "prévia" (com acento) só nas prévias do produto. O nome sem acento é código
# (previa.js, previaManager, data-previa, /resumo-semanal/previa) e o espanhol
# "vista previa" do botão que fecha a prévia flutuante.
PREVIA = re.compile(r"pr[ée]via", re.I)
PERMITIDAS = re.compile(
    r"pr[ée]via flutuante"
    r"|pr[ée]via do (próximo resumo|resumo semanal|cabeçalho do PDF)"
    r"|pr[ée]via da etiqueta|pr[ée]via: \$\{|\(pr[ée]via e impressão\)"
    r"|pr[ée]via ao vivo|fechar pr[ée]via|fecha a pr[ée]via|abre a pr[ée]via|abre uma pr[ée]via"
    r"|primeira pr[ée]via depois|equipamento da pr[ée]via|vista previa"
    r"|gestão vê a pr[ée]via do"
    r"|[\w$.-]previa|previa[\w$-]|\bprevia\b",
    re.I,
)

# A limpeza das chaves que versões antigas do portal guardavam no navegador.
LINHAS_PERMITIDAS = [
    "sessionStorage.removeItem('saniflow-demo-access');sessionStorage.removeItem('saniflow-demo-person');",
]


def arquivos():
    for extensao in ("*.js", "*.html", "*.css"):
        yield from sorted(PORTAL.glob(extensao))


def conferir():
    achados = []
    for arquivo in arquivos():
        for numero, linha in enumerate(arquivo.read_text(encoding="utf-8").splitlines(), 1):
            if any(permitida in linha for permitida in LINHAS_PERMITIDAS):
                continue
            nome = arquivo.relative_to(RAIZ)
            for padrao, motivo in PROIBIDAS:
                for m in padrao.finditer(linha):
                    achados.append(f"{nome}:{numero}: {motivo}: …{linha[max(0, m.start() - 40):m.end() + 40].strip()}…")
            sem_permitidas = PERMITIDAS.sub("", linha)
            for m in PREVIA.finditer(sem_permitidas):
                achados.append(f"{nome}:{numero}: prévia que não é do produto: …{sem_permitidas[max(0, m.start() - 40):m.end() + 40].strip()}…")
    return achados


def main():
    achados = conferir()
    if achados:
        print("Sobra do modo de demonstração no portal publicado:\n")
        print("\n".join(achados))
        print("\nO portal só abre com conta: tire o ramo ou o texto. Prévia que é do produto entra em PERMITIDAS.")
        return 1
    print(f"Portal sem sobra de demonstração ({sum(1 for _ in arquivos())} arquivos).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
