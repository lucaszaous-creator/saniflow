"""Consulta OSV para as coordenadas Maven efetivamente resolvidas no APK."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import urllib.request
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError('Redirecionamento recusado.')


def call(path, payload=None):
    body = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request('https://api.osv.dev/v1/' + path, data=body,
                                 headers={'Content-Type': 'application/json'})
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=45) as response:
        return json.loads(response.read(4000000))


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--xml', type=Path, required=True)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
raw = args.xml.read_bytes()
package = ET.fromstring(raw).find('package')
if package is None:
    raise ValueError('Modelo de dependências de runtime ausente; execute lintVitalRelease.')
resolved = set()
for item in package:
    value = item.attrib.get('name', '').split('@')[0]
    if re.fullmatch(r'[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+:[A-Za-z0-9_.+-]+', value):
        group, artifact, version = value.split(':')
        resolved.add((group + ':' + artifact, version))
if not resolved:
    raise ValueError('Nenhuma coordenada Maven resolvida.')
rows = []
for name, version in sorted(resolved):
    rows.append({'package': {'ecosystem': 'Maven', 'name': name}, 'version': version})
response = call('querybatch', {'queries': rows})
if len(response.get('results', [])) != len(rows):
    raise ValueError('Resposta OSV incompleta.')
results = []
for query, answer in zip(rows, response['results']):
    vulns = {x['id'] for x in answer.get('vulns', [])}
    while answer.get('next_page_token'):
        answer = call('querybatch', {'queries': [{**query, 'page_token': answer['next_page_token']}]})['results'][0]
        vulns.update(x['id'] for x in answer.get('vulns', []))
    results.append({'nome': query['package']['name'], 'versao': query['version'], 'vulnerabilidades': sorted(vulns)})
details = {}
for ident in sorted({v for row in results for v in row['vulnerabilidades']}):
    if not re.fullmatch(r'[A-Za-z0-9_-]+', ident):
        raise ValueError('Identificador OSV inválido.')
    vuln = call('vulns/' + ident)
    details[ident] = {k: vuln[k] for k in ('id', 'summary', 'aliases', 'severity', 'affected', 'references', 'database_specific', 'withdrawn') if k in vuln}
output = {'geradoEm': datetime.now(timezone.utc).isoformat(),
    'fonte': 'https://google.github.io/osv.dev/post-v1-querybatch/',
    'origem': args.xml.relative_to(ROOT).as_posix() if args.xml.is_relative_to(ROOT) else args.xml.name,
    'sha256_modelo': hashlib.sha256(raw).hexdigest(), 'coordenadas': len(results),
    'pacotes_com_achados': sum(bool(x['vulnerabilidades']) for x in results),
    'pacotes': results, 'advisories': details,
    'limites': ['Consulta de vulnerabilidades conhecidas; ausência na base não comprova segurança.',
        'Modelo de dependências gerado pelo Gradle/AGP; conferir novamente no build final.',
        'iOS usa SaniflowKit local e frameworks Apple; atualização do sistema/SDK e análise do código continuam necessárias.']}
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'coordenadas': len(results), 'pacotes_com_achados': output['pacotes_com_achados'], 'ids': sorted(details)}))
raise SystemExit(1 if details else 0)
