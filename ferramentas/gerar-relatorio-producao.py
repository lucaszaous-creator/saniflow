"""Gera o relatório legível a partir das evidências e das duas revisões Jev."""
import html
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/'docs/auditoria-producao-2026-10-03'
read=lambda path:json.loads(path.read_text(encoding='utf-8'))
esc=lambda value:html.escape(str(value))
initial=read(BASE/'inventario.json')
revision=read(BASE/'revisao-local/inventario.json')
findings={item['id']:item for item in initial['achados']}
findings.update({item['id']:item for item in revision['achados']})
reviews={}
for folder in [BASE/'jev',BASE/'revisao-local/jev']:
    for path in sorted(folder.glob('*-resultado.json')):
        for ident,result in read(path)['answers'].items():
            reviews[ident]={**result,'arquivo':str(path.relative_to(BASE)).replace('\\','/')}
sql=read(BASE/'postgres-local.json')
browser=read(BASE/'navegador-local.json')
ordered=sorted(findings.values(),key=lambda x:(x['prioridade'],x['id']))
rows=[];sections=[]
for item in ordered:
    ident=item['id'];review=reviews[ident];confidence=review['confidence']
    rows.append(f'<tr><td><a href="#{ident}">{ident}</a></td><td>{esc(item["prioridade"])}</td><td>{esc(item["area"])}</td><td><a href="#{ident}">{esc(item["titulo"])}</a></td><td>{esc(item["estado"])}</td><td>{confidence:.0%}</td></tr>')
    evidence=[]
    for record in item['evidencias']:
        evidence.append(f'<details><summary>{esc(record["arquivo"])} · linha {record["linha"]}</summary><pre>{esc(record["trecho"])}</pre></details>')
    sections.append(f'''<article id="{ident}" data-priority="{item['prioridade']}">
<div class="eyebrow">{ident} · {esc(item['prioridade'])} · {esc(item['area'])}</div>
<h3>{esc(item['titulo'])}</h3><p class="status">{esc(item['estado'])}</p>
<p>{esc(item['diagnostico'])}</p>
<dl><dt>Próximo trabalho</dt><dd>{esc(item['acao'])}</dd>
<dt>Como encerrar a pendência</dt><dd>{esc(item['aceite'])}</dd>
<dt>Responsável sugerido</dt><dd>{esc(item['responsavel'])}</dd></dl>
<p class="review">Jev: {esc(review['choice'])}, confiança {confidence:.0%} no diagnóstico delimitado. <a href="{review['arquivo']}">Resposta original</a>.</p>
{''.join(evidence)}</article>''')
sql_rows=''.join(f'<tr><td>{esc(result["teste"])}</td><td class="{"ok" if result["passou"] else "bad"}">{"Passou" if result["passou"] else "Falhou"}</td></tr>' for result in sql['resultados'])
report='''<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Saniflow · Auditoria de produção · 03/10/2026</title><style>
:root{--ink:#152b2d;--muted:#51666a;--line:#d7e3df;--brand:#176348;--bad:#a12525}*{box-sizing:border-box}body{margin:0;background:#f5f8f6;color:var(--ink);font:16px/1.6 system-ui,sans-serif}main{max-width:1120px;margin:auto;padding:52px 28px 90px}header{border-top:5px solid var(--brand);padding:25px 0}.eyebrow{text-transform:uppercase;font-size:12px;letter-spacing:.12em;font-weight:750;color:var(--brand)}h1{font-size:clamp(30px,5vw,52px);line-height:1.1;max-width:850px}h2{font-size:28px;margin-top:48px}h3{font-size:22px;margin:8px 0}a{color:#125b75;text-underline-offset:3px}p{max-width:960px}.lead{font-size:20px}.notice{padding:20px 24px;background:#fff3e4;border-left:4px solid #ae6e24}.critical{border-left-color:var(--bad);background:#fff0ed}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:16px;margin:25px 0}.stats div{border-top:2px solid var(--line);padding-top:12px}.stats b{font-size:28px;display:block}.stats span,.muted{color:var(--muted)}nav{display:flex;gap:18px;flex-wrap:wrap;padding:18px 0}.table-wrap{overflow:auto}table{border-collapse:collapse;width:100%;background:white;font-size:14px}th,td{text-align:left;padding:12px;border-bottom:1px solid var(--line);vertical-align:top}th{background:#eaf1ed}article{padding:28px;background:white;border-top:3px solid var(--line);margin:24px 0;scroll-margin-top:18px}article[data-priority=P0]{border-top-color:var(--bad)}.status{font-weight:650;color:var(--muted)}dt{font-weight:750;margin-top:14px}dd{margin-left:0}details{border-top:1px solid var(--line);padding:12px 0}summary{cursor:pointer;font-size:14px;overflow-wrap:anywhere}pre{font-size:12px;background:#f5f8f6;padding:15px;overflow:auto;max-height:380px}code{background:#eaf1ed;padding:2px 5px}.review{font-size:14px;color:var(--muted)}.ok{color:var(--brand);font-weight:750}.bad{color:var(--bad);font-weight:750}img{max-width:100%;border:1px solid var(--line)}li{margin:10px 0}.phase{border-left:3px solid var(--brand);padding-left:20px;margin:24px 0}footer{font-size:13px;margin-top:50px;border-top:1px solid var(--line);padding-top:20px}@media print{body{background:white}main{padding:0}nav{display:none}article{break-inside:avoid}details{display:none}a{color:inherit}.table-wrap{overflow:visible}}
</style></head><body><main>
<header><div class="eyebrow">Saniflow / preparação para produção / 03 outubro 2026</div>
<h1>O que falta além do banco e da VPS</h1>
<p class="lead">O projeto ainda tem bloqueios para receber contas reais. A auditoria encontrou pendências de segurança, integração, operação, distribuição e validação em campo, além de corrigir defeitos da API durante os testes locais.</p>
<p>Base auditada: <code>75cbb3c</code>, com alterações locais ainda não publicadas. Foram inventariados 359 arquivos versionados e inspecionados os componentes críticos e seus contratos. O inventário não significa revisão linha a linha de todos os arquivos.</p>
<nav><a href="#resultado">Resultado</a><a href="#local">Testes locais</a><a href="#sequencia">Ordem de execução</a><a href="#matriz">32 achados</a><a href="#fontes">Fontes</a></nav></header>
<section id="resultado"><h2>Decisão de lançamento</h2>
<div class="notice critical"><strong>Não liberar contas reais ainda.</strong> Foram reproduzidas três leituras indevidas de custos no PostgreSQL local. No iOS, persistência/sincronização e conversão de perfis ainda bloqueiam o uso real. Não há comprovação de restauração integral nem homologação da stack completa.</div>
<div class="stats"><div><b>32</b><span>achados com evidência e critério de aceite</span></div><div><b>12 / 12</b><span>testes automatizados da API passaram</span></div><div><b>15 / 18</b><span>cenários SQL passaram; 3 falharam</span></div><div><b>8 / 8</b><span>conferências estáticas passaram</span></div></div>
<p><strong>A meta de 90% em tudo não foi demonstrada.</strong> O Jev classificou todos os diagnósticos como sustentados, com confiança individual entre 63% e 90% nas revisões registradas. Esses números não são uma probabilidade calibrada de completude, segurança ou sucesso do lançamento. A reprodução de uma falha é evidência mais forte que uma nota do modelo, mas não prova ausência de outras falhas.</p>
<p>Foram preservadas a revisão inicial e a revisão complementar após os testes locais. Os achados P01, P05 e P16 abaixo usam a atualização local; P32 foi acrescentado após reproduzir o defeito da sessão. Existência de domínio, conta de loja ou política fora do repositório permanece não verificada.</p>
<h3>O que avançou nesta auditoria</h3><ul>
<li>Correção de HTTP 500 no limite de tentativas: agora retorna 429.</li>
<li>Correção de HTTP 500 na restauração de sessão: duração do cookie convertida para segundos inteiros.</li>
<li>Recusa de chave administrativa legada, HTTPS em produção, validação de origens, lista explícita de proxies e respostas sem cache.</li>
<li>Encerramento do Fastify por sinal, contexto Docker sem arquivos de ambiente e job de CI para API.</li>
<li>Correção local da causa do CI vermelho: falso positivo do conferidor em uma string Kotlin aninhada. A compilação Android do commit base já estava verde.</li>
<li>Suíte reproduzível de PostgreSQL isolado e servidor de localhost para conferir o portal com Auth simulado.</li>
</ul>
<p>Recuperação de senha, PDF do acervo e gestão de unidades/acessos já têm código. Suas pendências são configuração e validação real; não devem ser contadas como funcionalidades inteiramente inexistentes. Um piloto pode usar contratação e provisionamento manuais, desde que controlados. Não é necessário acrescentar um gateway de pagamento apenas para lançar esse piloto.</p></section>
<section id="local"><h2>Testes em localhost, antes de qualquer Supabase remoto</h2>
<p><strong>Nenhum deploy ou alteração foi feito no Supabase.</strong> O PostgreSQL já instalado foi usado para criar um cluster separado, com dados fictícios e escuta somente em 127.0.0.1. O serviço PostgreSQL existente não foi alterado e o cluster da auditoria foi encerrado ao final.</p>
<ul><li><strong>SQL real:</strong> quatro migrations aplicadas em PostgreSQL 18.4. Foram 18 cenários de comportamento, mais preparação e encerramento. Interfaces SQL mínimas de Auth/Storage são fixtures. A versão 15 declarada no config e os serviços HTTP do Supabase continuam sem homologação.</li>
<li><strong>API real, dependências simuladas:</strong> 12 testes cobrem configuração, cookies, origem, CSRF, rate limit, corpo excessivo, login, restauração e logout. Não fazem chamada ao provedor.</li>
<li><strong>Navegador real:</strong> portal e API em localhost. Senha incorreta, login, snapshot, recarregamento e logout passaram com a conta fictícia. CRUD persistente, upload e e-mail reais não foram exercitados nesse servidor.</li>
<li><strong>Dependências:</strong> npm audit da API retornou zero vulnerabilidades conhecidas nesta consulta. Não é auditoria de SDKs móveis ou da imagem do servidor.</li></ul>
<div class="notice"><strong>O teste SQL fica vermelho de propósito enquanto o defeito existir.</strong> As três verificações exigem que CLIENTE não receba custos por tabela, histórico e RPC. Todas falharam; a suite não transforma essa exposição em sucesso esperado.</div>
<div class="table-wrap"><table><thead><tr><th>Verificação PostgreSQL local</th><th>Resultado</th></tr></thead><tbody>SQL_ROWS</tbody></table></div>
<h3>Reproduzir</h3><pre>cd api
npm ci --ignore-scripts
npm test
npm run local:simulado

# Em outro terminal, na raiz do projeto:
python ferramentas/testar-postgres-local.py</pre>
<p>Portal: <a href="http://localhost:4173/portal/">http://localhost:4173/portal/</a>. API: <a href="http://localhost:8080/health">localhost:8080/health</a>. Conta de fixture: <code>teste@example.invalid</code>; senha exclusivamente de teste: <code>LocalTeste123!</code>. Pare o servidor manual com Ctrl+C. O script SQL usa o PostgreSQL em <code>C:/Program Files/PostgreSQL/18/bin</code>; outro caminho pode ser passado em <code>--bin</code>.</p>
<figure><img src="localhost-painel.png" alt="Portal em localhost com organização, conta e unidade fictícias"><figcaption>Painel local após login e recarregamento. API real; Auth/REST simulados.</figcaption></figure>
<p>Evidências: <a href="postgres-local.json">SQL</a>, <a href="verificacoes-api.json">API</a>, <a href="navegador-local.json">navegador</a>, <a href="verificacoes-locais.json">conferências estáticas</a>, <a href="ci-base.json">CI do commit base</a>.</p></section>
<section id="sequencia"><h2>Ordem proposta de execução</h2>
<div class="phase"><h3>1. Fechar os bloqueios locais</h3><p>Corrigir a autorização de custos na origem, incluindo histórico e RPCs; fazer os três testes vermelhos passarem sem ocultar composição nutricional legítima. Corrigir contrato de perfis iOS e isolamento local. Se iOS não fizer parte do piloto, registrar formalmente essa limitação. Completar testes de sincronização, recusas, anexos e perda de conexão.</p></div>
<div class="phase"><h3>2. Homologar a integração local completa</h3><p>Executar a stack Supabase local quando Docker estiver disponível, ou serviços equivalentes em ambiente descartável, na versão alvo. Usar duas organizações e quatro perfis. Verificar JWT inválido/expirado/revogado, cookies reais, recuperação de senha, replay e concorrência, downloads, uploads e indisponibilidade de dependências. Uma simulação de Auth não encerra esse gate.</p></div>
<div class="phase"><h3>3. Preparar operação e distribuição</h3><p>Definir DNS/TLS, SMTP, cofre, acessos administrativos, backups de dados e arquivos, RPO/RTO, alertas, responsáveis e rollback. Ensaiar restauração. Produzir releases assinados e testar atualização em aparelhos reais e impressoras suportadas. Aprovar contratos, privacidade e regras sanitárias com os responsáveis.</p></div>
<div class="phase"><h3>4. Piloto controlado e liberação</h3><p>Somente após os testes locais e os bloqueios críticos fechados, levar à homologação no Supabase. Conferir configuração efetiva e repetir os testes de autorização. O piloto precisa de escopo por plataforma, responsáveis, suporte, critérios de sucesso e retorno à versão anterior. CI verde deve corresponder ao SHA publicado.</p></div>
<h3>Critérios de liberação</h3><ul><li>Nenhum bloqueio P0 aberto dentro do escopo entregue; todos os P1 aplicáveis têm aceite comprovado.</li><li>Isolamento por organização/unidade/perfil verificado por API e acesso direto ao provedor; custos e arquivos respeitam as mesmas regras.</li><li>Backup restaurado, alertas exercitados, responsável acionável e rollback ensaiado.</li><li>Versão assinada testada em aparelhos e impressoras reais; funções não homologadas excluídas das promessas do lançamento.</li><li>Responsável técnica e negócio aprovam regras, conteúdo público, atendimento e tratamento de dados.</li></ul></section>
<section id="matriz"><h2>Matriz de pendências</h2><p>P0: bloqueia contas reais no escopo afetado. P1: fechar antes do lançamento aplicável. P2: preparação comercial/manutenção; alguns itens podem ser escalonados no piloto. A prioridade é uma avaliação técnica desta auditoria, não uma certificação externa.</p>
<div class="table-wrap"><table><thead><tr><th>ID</th><th>Prioridade</th><th>Área</th><th>Achado</th><th>Estado</th><th>Jev</th></tr></thead><tbody>FINDING_ROWS</tbody></table></div>
FINDING_SECTIONS</section>
<section id="fontes"><h2>Referências externas consultadas</h2>
<ul><li><a href="https://supabase.com/docs/guides/deployment/going-into-prod">Supabase: checklist de produção</a> — configuração de autenticação, SMTP, RLS e operação.</li>
<li><a href="https://supabase.com/docs/guides/platform/backups">Supabase: backups</a> — backup do banco não contém os objetos do Storage; é preciso tratar os arquivos separadamente.</li>
<li><a href="https://fastify.dev/docs/latest/Reference/Server/">Fastify: servidor</a> — proxy confiável, recebimento de requisições e encerramento.</li>
<li><a href="https://developer.apple.com/app-store/review/">Apple: preparação para revisão</a> e <a href="https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy">informações de privacidade</a> — conferir conta de teste, metadados e práticas reais antes da submissão.</li>
<li><a href="https://developer.apple.com/support/offering-account-deletion-in-your-app">Apple: exclusão de conta</a> e <a href="https://support.google.com/googleplay/android-developer/answer/13327111?hl=en-EN">Google Play: exclusão de conta</a> — requisitos dependem do fluxo de criação de conta oferecido. A ausência de autocadastro foi considerada; não se presume obrigatoriedade de uma nova feature sem analisar o caso.</li>
<li><a href="https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-publica-guia-de-seguranca-para-agentes-de-tratamento-de-pequeno-porte">ANPD: guia de segurança</a> e <a href="https://www.gov.br/anpd/pt-br/canais_atendimento/agente-de-tratamento/comunicado-de-incidente-de-seguranca-cis">incidentes</a> — base para encaminhar responsabilidades e procedimentos à revisão competente. Este relatório não emite parecer jurídico.</li></ul></section>
<footer>Fontes primárias da auditoria: código, migrations, CI e testes locais. Os trechos preservam o estado observado na coleta; documentos e código podem receber correções posteriores. Pedidos e respostas Jev estão em <code>jev/</code> e <code>revisao-local/jev/</code>, com hash SHA-256 do pedido. Chave mantida fora do repositório. Nenhum dado de cliente foi usado. Relatório reproduzível por <code>python ferramentas/gerar-relatorio-producao.py</code>.</footer>
</main></body></html>'''
report=report.replace('SQL_ROWS',sql_rows).replace('FINDING_ROWS',''.join(rows)).replace('FINDING_SECTIONS',''.join(sections))
(BASE/'relatorio.html').write_text(report,encoding='utf-8')
print(f'Relatório gerado: {len(findings)} achados, {len(reviews)} revisões finais.')
