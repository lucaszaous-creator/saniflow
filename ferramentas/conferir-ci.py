#!/usr/bin/env python3
"""
As regras do CI (CLAUDE.md) conferidas no próprio workflow.

A rodada cabe em 8 minutos, todo job declara `timeout-minutes: 10`, cada job
depende do `mudancas` e roda só quando a sua área mudou, com o filtro no `if:`
e nunca no `paths:`, artefato tem `retention-days` curto e relatório sobe só
em falha, e nenhum teste ganha nova tentativa por `--retries`. Regra em prosa
esquece-se num job novo; aqui ela falha em dois segundos, nas Conferências
rápidas, antes de qualquer máquina cara ligar.

    python3 ferramentas/conferir-ci.py
"""
import os
import re
import sys
from pathlib import Path

try:
    import yaml
except ImportError:  # pragma: no cover - o runner do GitHub traz o PyYAML
    sys.exit('conferir-ci: falta o PyYAML (python3 -m pip install pyyaml)')

RAIZ = Path(__file__).resolve().parent.parent
WORKFLOWS = RAIZ / '.github' / 'workflows'
VERIFICACAO = WORKFLOWS / 'verificacao.yml'
MUDANCAS = RAIZ / 'ferramentas' / 'mudancas-ci.sh'

# Jobs da verificação que não dependem do `mudancas`: ele mesmo e as
# conferências de segundos, que rodam sempre.
SEM_MUDANCAS = {'mudancas', 'espelho'}
# Artefato que sobe sem falha: só as capturas pedidas no disparo manual.
UPLOAD_SEM_FALHA = re.compile(r'capturas_(ios|android)')
RETENCAO_MAXIMA = 7
AREA_NO_IF = re.compile(r"needs\.mudancas\.outputs\.(\w+)\s*==\s*'true'")
RETRIES = re.compile(r'--retries[ =](?!0\b)\S+')


def gatilhos(wf):
    # O PyYAML lê a chave `on` como o booleano True.
    return wf.get('on', wf.get(True)) or {}


def areas_do_script():
    texto = MUDANCAS.read_text(encoding='utf-8')
    bloco = re.search(r'declare -A AREAS=\((.*?)\n\)', texto, re.S)
    if not bloco:
        return set()
    return set(re.findall(r'^\s*\[(\w+)\]=', bloco.group(1), re.M))


def conferir():
    erros = []
    for caminho in sorted(WORKFLOWS.glob('*.yml')):
        nome = caminho.relative_to(RAIZ)
        wf = yaml.safe_load(caminho.read_text(encoding='utf-8'))
        for evento, config in (gatilhos(wf) if isinstance(gatilhos(wf), dict) else {}).items():
            if isinstance(config, dict) and ('paths' in config or 'paths-ignore' in config):
                erros.append(f'{nome}: `{evento}` filtra por paths; o filtro fica no `if:` de cada job')
        for job_id, job in (wf.get('jobs') or {}).items():
            if job.get('timeout-minutes') != 10:
                erros.append(f'{nome}: job `{job_id}` precisa de `timeout-minutes: 10`')
            for passo in job.get('steps') or []:
                rotulo = passo.get('name') or passo.get('uses') or '(sem nome)'
                if RETRIES.search(str(passo.get('run', ''))):
                    erros.append(f'{nome}: `{job_id}` / {rotulo}: nova tentativa de teste por --retries')
                if 'actions/upload-artifact' in str(passo.get('uses', '')):
                    dias = (passo.get('with') or {}).get('retention-days')
                    if not isinstance(dias, int) or dias > RETENCAO_MAXIMA:
                        erros.append(f'{nome}: `{job_id}` / {rotulo}: `retention-days` de até {RETENCAO_MAXIMA}')
                    condicao = str(passo.get('if', ''))
                    manual = 'workflow_dispatch' in str(gatilhos(wf)) and len(gatilhos(wf)) == 1
                    if 'failure()' not in condicao and not UPLOAD_SEM_FALHA.search(condicao) and not manual:
                        erros.append(f'{nome}: `{job_id}` / {rotulo}: relatório sobe só em falha (`if: failure()`)')

    wf = yaml.safe_load(VERIFICACAO.read_text(encoding='utf-8'))
    jobs = wf.get('jobs') or {}
    saidas = set((jobs.get('mudancas') or {}).get('outputs') or {})
    script = areas_do_script()
    if saidas != script:
        erros.append(
            'verificacao.yml: as saídas do job `mudancas` e as áreas de ferramentas/mudancas-ci.sh divergem: '
            f'só no workflow {sorted(saidas - script)}, só no script {sorted(script - saidas)}'
        )
    usadas = set()
    for job_id, job in jobs.items():
        if job_id in SEM_MUDANCAS:
            continue
        needs = job.get('needs') or []
        needs = [needs] if isinstance(needs, str) else needs
        if 'mudancas' not in needs:
            erros.append(f'verificacao.yml: job `{job_id}` precisa de `needs: mudancas`')
        areas = AREA_NO_IF.findall(str(job.get('if', '')))
        if not areas:
            erros.append(f"verificacao.yml: job `{job_id}` precisa filtrar no `if:` por needs.mudancas.outputs.<área> == 'true'")
        for area in areas:
            usadas.add(area)
            if area not in saidas:
                erros.append(f'verificacao.yml: job `{job_id}` usa a área `{area}`, que o `mudancas` não publica')
    for area in sorted(saidas - usadas):
        erros.append(f'verificacao.yml: a área `{area}` não filtra nenhum job')
    return erros


def main():
    erros = conferir()
    for erro in erros:
        print(f'::error::{erro}' if 'GITHUB_ACTIONS' in os.environ else erro)
    if erros:
        sys.exit(1)
    print('CI: limites, filtros por área, artefatos e novas tentativas conferidos.')


if __name__ == '__main__':
    main()
