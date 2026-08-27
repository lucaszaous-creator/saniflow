#!/usr/bin/env python3
"""
Confere que o servidor e os aplicativos falam do mesmo jeito.

O servidor ainda não existe, e é justamente por isso que esta ferramenta importa
agora: o contrato é escrito hoje e implementado daqui a meses, por alguém que vai
ler o `openapi.yaml` e não o `ApiSaniflow.kt`. Um campo renomeado no contrato não
muda o cliente — quebra o cliente, e quebra em produção, na primeira
sincronização de uma cozinha sem sinal.

Confere quatro coisas, todas contra o código que já está no repositório:

  1. todo caminho `v1/...` que os clientes chamam existe no contrato;
  2. todo campo dos corpos JSON dos clientes existe no esquema correspondente;
  3. todo valor de `Entidade` do núcleo aparece no contrato e tem tabela no banco;
  4. os dois clientes chamam os mesmos caminhos.

    python3 ferramentas/conferir-servidor.py
"""
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CONTRATO = RAIZ / "servidor" / "contrato" / "openapi.yaml"
ESQUEMA = RAIZ / "servidor" / "esquema"

CLIENTE_KT = RAIZ / "android/app/src/main/kotlin/br/com/saniflow/dados/rede/ApiSaniflow.kt"
CLIENTE_SW = RAIZ / "ios/Saniflow/Dados/Sincronizacao.swift"
ENTIDADES = RAIZ / "core/src/main/kotlin/br/com/saniflow/core/sync/Outbox.kt"

# `$base/v1/acesso/entrar` no Kotlin, `appending(path: "v1/acesso/entrar")` no
# Swift. O que interessa é o caminho, não a forma de montá-lo.
CAMINHO = re.compile(r'["/](v1/[a-z0-9/_-]+)"')

# Estrutura serializada: `data class X(...)` com `@Serializable` no Kotlin,
# `struct X: Encodable/Decodable {...}` no Swift.
#
# O corpo é delimitado contando parênteses, e não por `[^)]*`: um valor padrão
# como `= emptyList()` fecha o parêntese no meio da lista, e a versão preguiçosa
# lia só o primeiro campo de `RespostaDeEnvio` — ficava verde sem nunca ter
# olhado para `recusados`. É o padrão 20 do README de novo, agora numa
# ferramenta nova.
ABERTURA_KT = re.compile(r'@Serializable\s+data class (\w+)\s*\(')
ABERTURA_SW = re.compile(r'struct (\w+)\s*:\s*(?:Encodable|Decodable|Codable)\s*\{')

CAMPO_KT = re.compile(r'\bval\s+(\w+)\s*:')
CAMPO_SW = re.compile(r'\blet\s+(\w+)\s*:')

# Corpos que o servidor precisa entender exatamente como o cliente os monta.
# Escrito à mão: adivinhar por semelhança de nome daria falso verde no dia em
# que alguém renomeasse uma estrutura.
DTOS_CONFERIDOS = {
    "PedidoDeEntradaJson": "PedidoDeEntrada",
    "RespostaDeEntrada": "RespostaDeEntrada",
    "AlteracaoParaEnvio": "AlteracaoParaEnvio",
    "RespostaDeEnvio": "RespostaDeEnvio",
    "Recusa": "Recusa",
    "EventoParaEnvio": "EventoParaEnvio",
}

# Entidades que sincronizam e a tabela que as recebe. `LOCAL` vira
# `local_armazenamento` porque `local` é palavra reservada em contexto de
# PL/pgSQL, e `ANEXO` não tem coluna de unidade porque a foto nasce antes de a
# vistoria ter unidade resolvida.
TABELA_DA_ENTIDADE = {
    "UNIDADE": "unidade",
    "PROFISSIONAL": "profissional",
    "PRODUTO": "produto",
    "EQUIPAMENTO": "equipamento",
    "LOCAL": "local_armazenamento",
    "FICHA_TECNICA": "ficha_tecnica",
    "LOTE": "lote",
    "MOVIMENTO_DE_LOTE": "movimento_de_lote",
    "MEDICAO": "medicao",
    "RESFRIAMENTO": "resfriamento",
    "VISITA": "visita",
    "RESPOSTA_DE_VISITA": "resposta_de_visita",
    "NAO_CONFORMIDADE": "nao_conformidade",
    "DOCUMENTO": "documento",
    "ANEXO": "anexo",
    "COMPROMISSO": "compromisso",
}


def texto(caminho: Path) -> str:
    return caminho.read_text(encoding="utf-8")


def sem_comentario(bruto: str) -> str:
    return re.sub(r'^\s*(//|\*|/\*).*$', '', bruto, flags=re.MULTILINE)


def caminhos_chamados(arquivo: Path) -> set[str]:
    return set(CAMINHO.findall(sem_comentario(texto(arquivo))))


def caminhos_do_contrato() -> set[str]:
    achados = set()
    for linha in texto(CONTRATO).splitlines():
        casou = re.match(r'^  (/v1/[^:]*):\s*$', linha)
        if casou:
            achados.add(casou.group(1).lstrip("/"))
    return achados


def corpo_equilibrado(bruto: str, inicio: int, abre: str, fecha: str) -> str:
    """Do delimitador aberto até o que o fecha, contando os de dentro."""
    profundidade = 0
    for fim in range(inicio, len(bruto)):
        if bruto[fim] == abre:
            profundidade += 1
        elif bruto[fim] == fecha:
            profundidade -= 1
            if profundidade == 0:
                return bruto[inicio + 1:fim]
    return ""


def dtos(arquivo: Path, abertura: re.Pattern, campo: re.Pattern,
         par: tuple[str, str]) -> dict[str, set[str]]:
    bruto = sem_comentario(texto(arquivo))
    achados: dict[str, set[str]] = {}
    for casou in abertura.finditer(bruto):
        corpo = corpo_equilibrado(bruto, casou.end() - 1, *par)
        achados[casou.group(1)] = set(campo.findall(corpo))
    return achados


def esquemas_do_contrato() -> dict[str, set[str]]:
    """Lê os blocos de `components.schemas` sem depender de biblioteca de YAML."""
    linhas = texto(CONTRATO).splitlines()
    dentro = False
    atual = None
    achados: dict[str, set[str]] = {}
    em_properties = False
    for linha in linhas:
        if linha.rstrip() == "  schemas:":
            dentro = True
            continue
        if not dentro:
            continue
        nome = re.match(r'^    (\w+):\s*$', linha)
        if nome:
            atual = nome.group(1)
            achados[atual] = set()
            em_properties = False
            continue
        if atual is None:
            continue
        if re.match(r'^      properties:\s*$', linha):
            em_properties = True
            continue
        if re.match(r'^      \w', linha):
            em_properties = False
        if em_properties:
            propriedade = re.match(r'^        (\w+):', linha)
            if propriedade:
                achados[atual].add(propriedade.group(1))
    return achados


def valores_de_entidade() -> list[str]:
    bruto = texto(ENTIDADES)
    bloco = re.search(r'enum class Entidade\(val ordemDeEnvio: Int\) \{(.*?)\n\}', bruto, re.S)
    if not bloco:
        return []
    return re.findall(r'^\s*([A-Z_]+)\(\d+\)', bloco.group(1), re.M)


def tabelas_do_esquema() -> set[str]:
    achados = set()
    for arquivo in ESQUEMA.glob("[0-8]*.sql"):
        achados |= set(re.findall(r'CREATE TABLE (?:IF NOT EXISTS )?(\w+)', texto(arquivo)))
    return achados


def secao(titulo: str) -> None:
    print(f"\n{titulo}")
    print("─" * len(titulo))


def main() -> int:
    for necessario in (CONTRATO, CLIENTE_KT, CLIENTE_SW, ENTIDADES):
        if not necessario.exists():
            print(f"✗ falta {necessario.relative_to(RAIZ)}")
            return 1

    problemas = 0

    # ── 1 e 4. Caminhos ──────────────────────────────────────────────────
    secao("Caminhos chamados pelos aplicativos")
    no_contrato = caminhos_do_contrato()
    if not no_contrato:
        print("  ✗ o contrato não declarou nenhum caminho. Reveja este leitor.")
        return 1

    no_android = caminhos_chamados(CLIENTE_KT)
    no_ios = caminhos_chamados(CLIENTE_SW)
    if not no_android or not no_ios:
        print("  ✗ não achei chamada nenhuma num dos clientes. Reveja este leitor.")
        return 1

    for caminho in sorted(no_android | no_ios):
        quem = []
        if caminho in no_android:
            quem.append("Android")
        if caminho in no_ios:
            quem.append("iOS")
        if caminho not in no_contrato:
            problemas += 1
            print(f"  ✗ /{caminho} — chamado por {' e '.join(quem)} e ausente do contrato")
        else:
            print(f"  ✓ /{caminho}  ({' e '.join(quem)})")

    so_num_cliente = no_android ^ no_ios
    if so_num_cliente:
        secao("Caminhos que só um dos aplicativos chama")
        for caminho in sorted(so_num_cliente):
            lado = "Android" if caminho in no_android else "iOS"
            print(f"  ! /{caminho} — só o {lado}")
        print()
        print("  Não é falha de contrato: é divergência entre os dois aplicativos,")
        print("  e está declarada no README. A ferramenta avisa e não reprova.")

    # ── 2. Campos ────────────────────────────────────────────────────────
    secao("Campos dos corpos JSON")
    esquemas = esquemas_do_contrato()
    do_android = dtos(CLIENTE_KT, ABERTURA_KT, CAMPO_KT, ("(", ")"))
    do_ios = dtos(CLIENTE_SW, ABERTURA_SW, CAMPO_SW, ("{", "}"))

    conferidos = 0
    for dto, esquema in sorted(DTOS_CONFERIDOS.items()):
        if esquema not in esquemas:
            problemas += 1
            print(f"  ✗ {dto}: o contrato não tem o esquema «{esquema}»")
            continue
        if dto not in do_android and dto not in do_ios:
            # Estrutura listada aqui e não achada em cliente nenhum: ou foi
            # renomeada, ou o leitor parou de enxergá-la. Nos dois casos a
            # conferência estava passando sem conferir.
            problemas += 1
            print(f"  ✗ {dto}: não achei esta estrutura em nenhum dos dois clientes")
            continue
        for lado, mapa in (("Android", do_android), ("iOS", do_ios)):
            campos = mapa.get(dto)
            if campos is None:
                continue
            if not campos:
                problemas += 1
                print(f"  ✗ {dto} ({lado}): estrutura sem campo nenhum — o leitor falhou")
                continue
            conferidos += 1
            faltando = sorted(campos - esquemas[esquema])
            if faltando:
                problemas += 1
                print(f"  ✗ {dto} ({lado}): o contrato não declara {', '.join(faltando)}")
            else:
                print(f"  ✓ {dto} ({lado}): {len(campos)} campos")

    if conferidos == 0:
        print("  ✗ nenhuma estrutura conferida. O leitor de DTO não achou nada.")
        return 1

    # ── 3. Entidades ─────────────────────────────────────────────────────
    secao("Entidades que sincronizam")
    entidades = valores_de_entidade()
    if not entidades:
        print("  ✗ não achei os valores de `Entidade` no núcleo. Reveja este leitor.")
        return 1

    no_contrato_entidades = esquemas_do_contrato()
    bruto_contrato = texto(CONTRATO)
    tabelas = tabelas_do_esquema()
    if not tabelas:
        print("  ✗ o esquema não declarou nenhuma tabela. Reveja este caminho.")
        return 1

    for entidade in entidades:
        faltas = []
        if not re.search(rf'^\s*- {entidade}\s*$', bruto_contrato, re.M):
            faltas.append("contrato")
        tabela = TABELA_DA_ENTIDADE.get(entidade)
        if tabela is None:
            faltas.append("mapa desta ferramenta")
        elif tabela not in tabelas:
            faltas.append(f"banco (tabela {tabela})")
        if faltas:
            problemas += 1
            print(f"  ✗ {entidade} — falta em: {', '.join(faltas)}")
        else:
            print(f"  ✓ {entidade} → {TABELA_DA_ENTIDADE[entidade]}")

    sobrando = sorted(set(TABELA_DA_ENTIDADE) - set(entidades))
    if sobrando:
        problemas += 1
        print(f"  ✗ esta ferramenta mapeia entidade que o núcleo não tem: {', '.join(sobrando)}")

    print()
    if problemas:
        print(f"{problemas} divergência(s) entre o contrato do servidor e os aplicativos.")
        print("O contrato é escrito hoje e implementado depois. Ver servidor/README.md.")
        return 1

    print(f"O contrato cobre os {len(no_android | no_ios)} caminhos chamados, "
          f"{conferidos} corpos JSON e as {len(entidades)} entidades que sincronizam.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
