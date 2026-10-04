"""Gera o relatório atual sem reescrever as revisões anteriores."""
import html
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'docs/auditoria-producao-2026-10-03'
read = lambda path: json.loads(path.read_text(encoding='utf-8'))
esc = lambda value: html.escape(str(value))
state = read(BASE / 'estado-atual.json')
sql = read(BASE / state['rodada_sql'])
http = read(BASE / state['rodada_http'])
mobile = read(BASE / state['rodada_mobile'])
ci = read(BASE / state['ci'])
supabase = read(BASE / state['supabase_local']) if state.get('supabase_local') else None
initial = {x['id']: x for x in read(BASE / 'inventario.json')['achados']}
initial.update({x['id']: x for x in read(BASE / 'revisao-local/inventario.json')['achados']})


def table(headers, rows):
    return '<div class="scroll"><table><thead><tr>' + ''.join(f'<th>{esc(x)}</th>' for x in headers) + '</tr></thead><tbody>' + ''.join('<tr>' + ''.join(f'<td>{esc(x)}</td>' for x in row) + '</tr>' for row in rows) + '</tbody></table></div>'


reviews = {}
details = []
review_summaries = []
for review_name in state.get('revisoes_jev', [state['revisao_jev']]):
    folder = BASE / review_name
    current = {}
    for path in sorted((folder / 'jev').glob('*-resultado.json')):
        for ident, answer in read(path)['answers'].items():
            current[ident] = {**answer, 'arquivo': path.relative_to(BASE).as_posix()}
            reviews[f'{review_name}/{ident}'] = current[ident]
    confidences = [x['confidence'] for x in current.values()]
    confidence_text = f'{min(confidences):.0%}–{max(confidences):.0%}' if confidences else 'pendente'
    review_summaries.append([review_name, len(current), confidence_text])
    details.append(f'<h3>{esc(review_name)}</h3>')
    for item in read(folder / 'inventario.json')['achados']:
        answer = current.get(item['id'])
        review = (f'Jev: {esc(answer["choice"])}; confiança no diagnóstico {answer["confidence"]:.0%}. '
                  f'<a href="{esc(answer["arquivo"])}">Resposta preservada</a>.' if answer else 'Resposta ainda não confirmada.')
        details.append(f'<article><h3>{esc(item["id"])} · {esc(item["titulo"])}</h3><p>{esc(item["diagnostico"])}</p><p class="muted">{review}</p><details><summary>Critério e evidências do checkpoint revisado</summary><p>{esc(item["aceite"])}</p>' + ''.join(f'<h4>{esc(e["arquivo"])} · linha {e["linha"]}</h4><pre>{esc(e["trecho"])}</pre>' for e in item['evidencias']) + '</details></article>')

load_sql = read(BASE / state['rodada_carga']) if state.get('rodada_carga') else sql
passed_sql = sum(x['passou'] for x in sql['resultados'])
passed_http = sum(x['passou'] for x in http['casos'])
load_rows = [[f'Local {load_sql.get("versao")}, {p["fase"]}', f'{p["sql_ms"]["p95"]:.0f} ms', p['erros'], 'SQL'] for p in load_sql.get('carga', {}).get('fases', [])]
comparison = load_sql.get('carga', {}).get('comparativo_verificacao', {})
load_rows += [[f'Comparação local {p["fase"]}', f'{p["sql_ms"]["p95"]:.0f} ms', p['erros'], 'SQL, medidor legado'] for p in comparison.get('fases_legadas', [])]
if http.get('carga'):
    load_rows.append(['HTTP/API local, Auth/REST fixtures', f'{http["carga"]["p95_ms"]:.0f} ms', http['carga']['erros'], 'HTTP completo'])
# Não apresentar o mesmo artefato CI como duas medições independentes.
load_is_ci = 'runId' in ci and state.get('rodada_carga', state['rodada_sql']).rsplit('/', 1)[0] == state['ci'].rsplit('/', 1)[0]
if load_is_ci:
    load_rows = [[f'CI PG15, {p["fase"]}', f'{p["sql_ms"]["p95"]:.0f} ms', p['erros'], 'SQL'] for p in ci['sql']['fases']]
    load_rows += [[f'CI PG15, {p["fase"]}', f'{p["sql_ms"]["p95"]:.0f} ms', p['erros'], 'SQL, medidor legado'] for p in ci.get('comparativoHarness', {}).get('fasesLegadas', [])]
else:
    load_rows += [[f'CI PG15, {p["fase"]}', f'{p["sql_ms"]["p95"]:.0f} ms', p['erros'], 'SQL'] for p in ci.get('sql_fases', ci.get('sql', {}).get('fases', []))]
    load_rows += [[f'CI PG15, {p["fase"]}', f'{p["sql_ms"]["p95"]:.0f} ms', p['erros'], 'SQL, medidor legado'] for p in ci.get('comparativoHarness', {}).get('fasesLegadas', [])]
ci_http = ci.get('http', {}).get('carga', ci.get('http', {}))
if ci_http.get('p95_ms') is not None:
    load_rows.append(['CI HTTP/API, Auth/REST fixtures', f'{ci_http["p95_ms"]:.0f} ms', ci_http['erros'], 'HTTP completo'])
finding_rows = [[ident, state.get('titulos_adicionais', {}).get(ident, initial.get(ident, {}).get('titulo', ident)), status] for ident, status in state['achados'].items()]
android = mobile.get('android', {})
jvm = android.get('jvm', mobile.get('jvm', {}))
room = android.get('instrumentacao', android.get('instrumentados', mobile.get('instrumentacao', {})))
android_jvm = jvm.get('passaram', jvm.get('testes', jvm.get('tests', 0) - jvm.get('skipped', 0)))
android_room = room.get('passaram', room.get('testes', room.get('tests', 0) - room.get('skipped', 0)))

stripe_update = (f'<section><h2>Stripe: rodada atual</h2><p>{esc(state["stripe_checkpoint"])}</p><p><a href="{esc(state["stripe_rodada_atual"])}">Checkout, Portal, renovação, recusa, recuperação e Jev</a>. As evidências gerais abaixo pertencem ao checkpoint anterior indicado.</p></section>' if state.get('stripe_rodada_atual') else '')

blocks = ''.join(f'<li>{esc(x)}</li>' for x in state['bloqueios'])
report = f'''<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Saniflow · Critérios para produção</title><style>
:root{{--ink:#183134;--muted:#566b6f;--line:#d5e3de;--brand:#166349}}*{{box-sizing:border-box}}body{{margin:0;background:#f5f8f6;color:var(--ink);font:16px/1.6 system-ui,sans-serif}}main{{max-width:1140px;margin:auto;padding:45px 26px 85px}}header{{border-top:5px solid var(--brand);padding:24px 0}}h1{{font-size:clamp(30px,5vw,50px);line-height:1.15;max-width:900px}}h2{{font-size:28px;margin-top:46px}}h3{{font-size:21px}}p{{max-width:980px}}a{{color:#125c78;text-underline-offset:3px}}.muted{{color:var(--muted)}}.notice{{background:#fff0ea;border-left:4px solid #a02b28;padding:22px}}.stats{{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:20px;margin:28px 0}}.stats b{{display:block;font-size:28px}}.stats span{{color:var(--muted)}}nav{{display:flex;gap:20px;flex-wrap:wrap}}.scroll{{overflow:auto}}table{{border-collapse:collapse;width:100%;background:white;font-size:14px}}th,td{{padding:12px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}}th{{background:#e7f0ec}}article{{background:white;border-top:3px solid var(--line);padding:24px;margin:22px 0}}details{{margin-top:14px}}summary{{cursor:pointer}}pre{{white-space:pre-wrap;overflow-wrap:anywhere;background:#f2f6f4;padding:14px;font-size:12px;max-height:360px;overflow:auto}}li{{margin:9px 0}}code{{background:#e7f0ec;padding:2px 4px}}footer{{margin-top:45px;border-top:1px solid var(--line);padding-top:20px;font-size:13px}}@media print{{main{{padding:0}}body{{background:white}}nav,details{{display:none}}.scroll{{overflow:visible}}}}
</style></head><body><main><header><p class="muted">Saniflow · {esc(state['data'])} · checkpoint {esc(state['checkpoint'])}</p>
<h1>O que falta para liberar a produção</h1><p>Decisão atual: <strong>{esc(state['liberacao'])}</strong>. O projeto avançou nos controles de segurança, sincronização e cobrança, mas ainda há critérios sem comprovação. Nenhuma migration, publicação ou cobrança real foi feita no ambiente remoto.</p>
<nav><a href="#bloqueios">Bloqueios</a><a href="#testes">Testes</a><a href="#funcoes">Funções</a><a href="#seguranca">19 controles</a><a href="#pendencias">{len(finding_rows)} achados</a><a href="#jev">Jev</a></nav></header>
{stripe_update}
<section id="bloqueios"><h2>Critérios pendentes</h2><div class="notice"><strong>Não liberar contas reais ainda.</strong><ol>{blocks}</ol></div>
<p>O checkpoint geral histórico teve CI aprovado. A rodada atual Stripe está no suplemento; o CI da versão atual ficou reprovado por desempenho de carga. A liberação ainda exige carga representativa na infraestrutura escolhida, operação recuperável e homologação das plataformas do piloto. DNS, VPS e banco são parte desse trabalho; não encerram os outros critérios.</p></section>
<section id="testes"><h2>Evidências e limites</h2><div class="stats"><div><b>{passed_sql}/{len(sql['resultados'])}</b><span>verificações SQL em localhost</span></div><div><b>{passed_http}/{len(http['casos'])}</b><span>HTTP com PostgreSQL real</span></div><div><b>{android_jvm} + {android_room}</b><span>Android JVM + emulador</span></div><div><b>{len(reviews)}</b><span>diagnósticos nas revisões Jev preservadas</span></div></div>
<p><strong>PostgreSQL real local:</strong> migrations completas em cluster descartável no loopback, com fixtures SQL mínimas de Auth/Storage. HTTP dessa rodada usa Auth/PostgREST simulados. Os 25 casos Stripe com PostgreSQL real estão incluídos na suíte HTTP; chamadas à Stripe ainda são fixtures.</p>
<p><strong>API:</strong> {state.get("api_unitarios", "pendente")} testes unitários aprovados no checkpoint indicado pelo estado; não substituem integração real.</p>
<p><strong>Apps:</strong> {esc(state.get("texto_apps", "Testes de domínio, migração, isolamento e transporte TCP. Execução Swift Mac e jornada Supabase completa têm evidências separadas. Aparelhos e distribuição ainda exigem homologação."))}</p>
<p><strong>Supabase completo local:</strong> {sum(x['passou'] for x in supabase['casos']) if supabase else 0}/{len(supabase['casos']) if supabase else 0} cenários aprovados, com GoTrue/PostgREST/Storage reais e jornada Ktor Android obrigatória. A stack rodou em localhost no Linux do CI; o Windows atual não tem Docker. O sucesso Ktor exige um teste e zero skips pelo guard versionado; o artefato de sucesso não preserva JUnit bruto. Evidência separada do benchmark SQL/HTTP; não mede a VPS.</p>
<p><strong>Imagem:</strong> scanner API/Caddy no checkpoint {esc(state.get("scanner_checkpoint", "17692f4"))} passou sem achados altos/críticos. O resultado depende da consulta e o Android passou na consulta OSV de {state.get("osv_coordenadas", 130)} dependências empacotadas. Nenhuma consulta comprova ausência de vulnerabilidades futuras. Confira o SHA final.</p>
<h3>Carga de referência</h3><p>20 empresas, 200 unidades, 100 mil registros, 50 usuários simultâneos; 5 mil registros por empresa. Perfis: 17 nutricionistas, 17 clientes e 16 usuários de cozinha. Alvos: p95 SQL ≤2 s e HTTP ≤5 s, zero erros e vazamentos. Os dados de carga são principalmente insumos; não representam todas as entidades nem escrita/anexos prolongados. A VPS ainda não foi medida.</p>
{table(['Ambiente/fase', 'p95', 'Erros', 'Medição'], load_rows)}
<p>{esc(state.get("resumo_carga", "O checkpoint 17692f4 excedeu os alvos no Linux; resultados históricos permanecem registrados. Nova validação exige medição no código entregue."))}</p>
<p>{esc(comparison.get("alteracao", ""))} {esc(comparison.get("ordem", ""))} A mudança do medidor não é ganho de desempenho do produto.</p>
<p>Evidências: <a href="{esc(state['rodada_sql'])}">SQL</a>, <a href="{esc(state['rodada_http'])}">HTTP/PG</a>, <a href="{esc(state['rodada_mobile'])}">Android local</a>, <a href="{esc(state['ci'])}">CI de carga</a>, <a href="{esc(state['ci_nativo'])}">CI dos apps</a>, <a href="{esc(state['ci_supabase'])}">CI Supabase/VPS</a>, <a href="{esc(state['ci_scanners'])}">Scanners</a>, <a href="{esc(state['pr'])}">PR em rascunho</a>.</p>
<h3>Reproduzir</h3><pre>cd api
npm ci --ignore-scripts
npm test

# Na raiz: cluster próprio; nenhum banco persistente
python ferramentas/testar-postgres-local.py --load-mixed --profile --compare-load-validation --api-hook api/scripts/test-api-postgres.mjs

# Com Docker: Supabase local
supabase start --workdir infra
# Guardar status em tmp privado e executar api/scripts/supabase-local.mjs conforme CI.</pre>
<p>O servidor <code>npm run local:simulado</code> oferece portal localhost:4173 e API localhost:8080 com dados fictícios. Não comprova integração completa. O runner encerra seu cluster e não altera o serviço PostgreSQL existente.</p></section>
<section id="funcoes"><h2>Paridade funcional e homologação</h2><p>Esta matriz registra caminhos presentes e suas provas atuais. Uma tela, endpoint ou teste de domínio não comprova toda a jornada.</p>{table(['Recurso existente', 'Caminhos', 'Prova e trabalho restante'], state['funcoes'])}</section>
<section id="seguranca"><h2>Os 19 controles solicitados</h2><p>Validação no cliente dá retorno ao usuário; a autoridade permanece no servidor/banco. A configuração efetiva e os fluxos integrados exigem aceite.</p>{table(['Nº', 'Risco', 'Controle preparado/verificado', 'Aceite pendente'], state['seguranca'])}</section>
<section id="pendencias"><h2>Situação dos {len(finding_rows)} achados registrados</h2>{table(['ID', 'Achado original', 'Situação atual'], finding_rows)}<p>Diagnósticos, prioridades e evidências originais permanecem no <a href="inventario.json">inventário inicial</a> e na <a href="revisao-local/inventario.json">primeira revisão</a>. O <a href="relatorio-inicial.html">relatório inicial</a> preserva os testes que reproduziram a exposição financeira.</p></section>
<section id="jev"><h2>Revisão independente com o Jev</h2><p>As rodadas abaixo têm escopos e checkpoints próprios. <strong>Não foi demonstrado 90% em tudo.</strong> Essas notas não são uma probabilidade calibrada de segurança, completude ou sucesso da produção. Pedidos/respostas e hashes foram preservados. O Jev revisa evidências; não substitui testes nem aceites externos.</p>{table(['Rodada', 'Diagnósticos', 'Confiança por diagnóstico'], review_summaries)}<p>Diagnósticos abaixo descrevem o checkpoint revisado; correções posteriores exigem atualização própria.</p>{''.join(details)}</section>
<footer>Fontes: código, migrations, testes e CI. Dados fictícios; credenciais fora do Git. Gerado por <code>python ferramentas/gerar-relatorio-producao.py</code>, com estado em <code>estado-atual.json</code>. <a href="../../infra/deploy/README.md">Implantação</a> · <a href="../integracao-stripe.md">Stripe</a> · <a href="../baseline-seguranca-api.md">Segurança</a>.</footer></main></body></html>'''
(BASE / 'relatorio.html').write_text('\n'.join(line.rstrip() for line in report.splitlines()) + '\n', encoding='utf-8')
print(f'Relatório atual: {len(finding_rows)} achados, {len(state["seguranca"])} controles, {len(reviews)} revisões Jev.')
