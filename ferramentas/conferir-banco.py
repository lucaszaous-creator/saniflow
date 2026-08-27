#!/usr/bin/env python3
"""
Aplica o esquema do servidor num Postgres de verdade e põe as garantias à prova.

Esquema que nunca rodou é desenho, não banco. Esta ferramenta cria um aglomerado
descartável, aplica as migrações na ordem, roda `900_conferencia.sql` e falha
quando qualquer garantia cai — isolamento entre contas, trilha somente inserção,
permissão por perfil, faixa de sequencial sem sobreposição.

Sem `psql` instalado ela **falha**, e não pula: conferidor que fica verde por não
ter olhado é a armadilha registrada no padrão 20 do README.

    python3 ferramentas/conferir-banco.py

Quando já existe um Postgres à mão, aponte para ele e nada é criado:

    SANIFLOW_BANCO='postgresql://usuario:senha@localhost/saniflow' \\
        python3 ferramentas/conferir-banco.py
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ESQUEMA = RAIZ / "servidor" / "esquema"

# A ordem é a do nome do arquivo, e o nome do arquivo é a ordem de dependência:
# `unidade` precisa existir antes de `produto` apontar para ela.
MIGRACOES = sorted(p for p in ESQUEMA.glob("[0-8]*.sql"))
CONFERENCIA = ESQUEMA / "900_conferencia.sql"


def achar(programa: str) -> str | None:
    """`psql` e companhia não entram no PATH em instalação Debian/Ubuntu."""
    caminho = shutil.which(programa)
    if caminho:
        return caminho
    for pasta in sorted(Path("/usr/lib/postgresql").glob("*/bin"), reverse=True):
        candidato = pasta / programa
        if candidato.exists():
            return str(candidato)
    return None


class Aglomerado:
    """Postgres descartável, criado só para esta execução."""

    def __init__(self):
        self.pasta = None
        self.usuario = None

    def __enter__(self):
        externo = os.environ.get("SANIFLOW_BANCO")
        if externo:
            self.conexao = externo
            self.recriar = False
            return self

        initdb, pg_ctl = achar("initdb"), achar("pg_ctl")
        if not initdb or not pg_ctl:
            raise Ferramenta("não achei `initdb`/`pg_ctl`. Instale o PostgreSQL "
                             "ou aponte SANIFLOW_BANCO para um servidor existente.")

        # `initdb` recusa rodar como root. Num contêiner que é root — o caso do
        # ambiente de desenvolvimento deste repositório — o jeito é descer para
        # o usuário `postgres` que o pacote cria.
        self.usuario = "postgres" if os.geteuid() == 0 else None
        base = Path("/var/lib/postgresql") if self.usuario else Path(tempfile.mkdtemp())
        self.pasta = base / "conferencia-saniflow"
        shutil.rmtree(self.pasta, ignore_errors=True)
        self.pasta.mkdir(parents=True, exist_ok=True)
        if self.usuario:
            shutil.chown(self.pasta, self.usuario)

        self._rodar([initdb, "-D", f"{self.pasta}/dados", "-U", "postgres", "--auth=trust"])
        self._rodar([pg_ctl, "-D", f"{self.pasta}/dados",
                     "-o", f"-k {self.pasta} -c listen_addresses=''",
                     "-l", f"{self.pasta}/registro", "-w", "start"])
        self.conexao = f"host={self.pasta} user=postgres dbname=saniflow"
        self.recriar = True
        self._psql_em("postgres", ["-c", "DROP DATABASE IF EXISTS saniflow"])
        self._psql_em("postgres", ["-c", "CREATE DATABASE saniflow"])
        return self

    def __exit__(self, *_):
        if self.pasta:
            pg_ctl = achar("pg_ctl")
            self._rodar([pg_ctl, "-D", f"{self.pasta}/dados", "-m", "immediate", "stop"],
                        tolerar=True)
            shutil.rmtree(self.pasta, ignore_errors=True)

    def _rodar(self, comando: list[str], tolerar: bool = False):
        if self.usuario:
            comando = ["su", self.usuario, "-c", " ".join(_aspas(c) for c in comando)]
        saida = subprocess.run(comando, capture_output=True, text=True)
        if saida.returncode != 0 and not tolerar:
            raise Ferramenta(f"{comando[0]} falhou:\n{saida.stdout}\n{saida.stderr}")

    def _psql_em(self, banco: str, extra: list[str]) -> str:
        psql = achar("psql")
        if self.pasta:
            comando = [psql, "-h", str(self.pasta), "-U", "postgres", "-d", banco] + extra
        else:
            comando = [psql, self.conexao] + extra
        if self.usuario:
            comando = ["su", self.usuario, "-c", " ".join(_aspas(c) for c in comando)]
        saida = subprocess.run(comando, capture_output=True, text=True)
        if saida.returncode != 0:
            raise Ferramenta(f"psql falhou:\n{saida.stdout}\n{saida.stderr}")
        return saida.stdout

    def aplicar(self, arquivo: Path, parar_no_erro: bool = True) -> str:
        # O aglomerado roda como outro usuário e não alcança o repositório: a
        # cópia é o que dá acesso ao arquivo sem abrir a pasta inteira.
        destino = Path(self.pasta or tempfile.gettempdir()) / arquivo.name
        destino.write_text(arquivo.read_text(encoding="utf-8"), encoding="utf-8")
        if self.usuario:
            shutil.chown(destino, self.usuario)
        extra = ["-q", "-f", str(destino)]
        if parar_no_erro:
            extra = ["-v", "ON_ERROR_STOP=1"] + extra
        return self._psql_em("saniflow", ["-A", "-F", "|", "--pset=footer=off"] + extra)


def _aspas(pedaco: str) -> str:
    return "'" + pedaco.replace("'", "'\\''") + "'"


class Ferramenta(Exception):
    pass


LINHA = re.compile(r"^(\d+)\|([tf])\|([^|]*)\|(.*)$")


def main() -> int:
    if not MIGRACOES:
        print("✗ não achei migração nenhuma em servidor/esquema. Reveja este caminho.")
        return 1
    if not CONFERENCIA.exists():
        print(f"✗ falta {CONFERENCIA.relative_to(RAIZ)}")
        return 1

    try:
        with Aglomerado() as banco:
            print("Migrações")
            print("─────────")
            for migracao in MIGRACOES:
                banco.aplicar(migracao)
                print(f"  ✓ {migracao.name}")

            bruto = banco.aplicar(CONFERENCIA, parar_no_erro=False)
    except Ferramenta as falha:
        print(f"✗ {falha}")
        return 1

    print()
    print("Garantias")
    print("─────────")
    passaram = falharam = 0
    for linha in bruto.splitlines():
        achado = LINHA.match(linha.strip())
        if not achado:
            continue
        _, passou, nome, detalhe = achado.groups()
        if passou == "t":
            passaram += 1
            print(f"  ✓ {nome}")
        else:
            falharam += 1
            print(f"  ✗ {nome}")
            if detalhe.strip():
                print(f"      {detalhe.strip()}")

    print()
    if passaram + falharam == 0:
        # Ficar verde por não ter conferido nada é o pior desfecho possível:
        # parece sucesso. Ver o padrão 20 do README.
        print("✗ a conferência não devolveu nenhuma linha. O esquema não foi posto à prova.")
        return 1
    if falharam:
        print(f"{falharam} de {passaram + falharam} garantias do servidor caíram.")
        print("Isolamento entre contas e trilha inviolável são o que o cliente assina.")
        return 1

    print(f"As {passaram} garantias do servidor valem num Postgres de verdade.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
