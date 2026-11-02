import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

// Validação, na instalação real (PostgreSQL, API e HTTPS em Docker), dos
// achados da rodada de testes de 28/10/2026 que só o banco de verdade mostra
// (docs/rodada-de-testes-2026-10-28.md, testes 3, 4 e 5). A RT e um membro da
// equipe usam o portal e chamam a API como um navegador alterado chamaria; o
// banco é só lido, como evidência. Cada caso grava em
// .e2e/validacao-rodada-infra.json se o achado foi "confirmado" ou "não
// reproduzido". O teste passa nos dois casos: ele garante a observação, e o
// veredito fica no arquivo e no MD. Faz 2 logins (a RT no portal e o membro
// como o app): rode sozinho, por causa do limite de 5 a cada 15 minutos.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const CONTA = process.env.BOPRA_CONTA_TESTE || 'tmp/teste-local/etc/conta-teste.json';
const MAILPIT = 'http://127.0.0.1:8025/api/v1';
const ARQUIVO = '.e2e/validacao-rodada-infra.json';

type Caso = { teste: number; achado: string; situacao: 'confirmado' | 'não reproduzido'; evidencia: string };
async function registrar(id: string, caso: Caso) {
  await mkdir('.e2e', { recursive: true });
  let atual: Record<string, Caso> = {};
  try { atual = JSON.parse(await readFile(ARQUIVO, 'utf8')); } catch { /* primeira entrada */ }
  atual[id] = caso;
  await writeFile(ARQUIVO, JSON.stringify(atual, null, 2));
}
// Só leitura, como evidência do que a API gravou.
const sql = (consulta: string) =>
  execFileSync('docker', ['exec', 'saniflow-postgres-1', 'psql', '-U', 'postgres', '-d', 'bopra', '-Atc', consulta], { encoding: 'utf8' }).trim();
const caixa = async () => ((await (await fetch(`${MAILPIT}/messages?limit=200`)).json()) as { messages: Array<{ ID: string; Subject: string; To: Array<{ Address: string }> }> }).messages;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Resposta = { status: number; corpo: any };
// Chamadas à API com a sessão do navegador, como o portal faz (cookie + CSRF).
function apiDo(browser: any) {
  const uma = (caminho: string, metodo = 'GET', corpo?: unknown): Promise<Resposta> => browser.evaluate(async ([c, m, b]: [string, string, unknown]) => {
    const { csrfToken } = await (await fetch('/v1/web/acesso/sessao', { credentials: 'include' })).json();
    const r = await fetch(c, { method: m, credentials: 'include', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: b === null ? undefined : JSON.stringify(b) });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  }, [caminho, metodo, corpo ?? null]);
  // Várias chamadas disparadas no mesmo instante, depois de buscar o CSRF uma vez.
  const juntas = (chamadas: Array<[string, string, unknown]>): Promise<Resposta[]> => browser.evaluate(async (lista: Array<[string, string, unknown]>) => {
    const { csrfToken } = await (await fetch('/v1/web/acesso/sessao', { credentials: 'include' })).json();
    return Promise.all(lista.map(async ([c, m, b]) => {
      const r = await fetch(c, { method: m, credentials: 'include', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(b) });
      return { status: r.status, corpo: await r.json().catch(() => null) };
    }));
  }, chamadas);
  return { uma, juntas };
}
const mudanca = (entidade: string, registroId: string, tipo: string, corpo: object, versaoBase: number | null) =>
  ({ id: randomUUID(), entidade, registroId, tipo, corpo: JSON.stringify(corpo), criadaEmMillis: Date.now(), versaoBase });

async function entrar(app: any, screen: any, email: string, senha: string) {
  await app.open('/portal/');
  await screen.getByRole('textbox', 'E-mail').fill(email);
  await screen.getByRole('textbox', 'Senha').fill(senha);
  await screen.getByRole('button', 'Entrar na minha conta').tap();
  await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeVisible();
}

describe('validação da rodada de testes (instalação real)', { tags: ['infra', 'validacao'] }, () => {
  test('regras do servidor, idempotência e corridas no banco de verdade', async ({ app, screen, browser, agent }) => {
    const conta = JSON.parse(await readFile(CONTA, 'utf8')) as { email: string; senha: string };
    const sufixo = Date.now().toString(36).slice(-4).toUpperCase();
    const api = apiDo(browser);
    await entrar(app, screen, conta.email, conta.senha);
    const rt = (await api.uma('/v1/web/acesso/sessao')).corpo.usuario;

    // A avaliação permite 1 unidade: usa a que existe ou cadastra.
    let unidade = (await api.uma('/v1/portal/snapshot')).corpo?.dados?.units?.[0];
    if (!unidade) {
      await app.open('/portal/#units');
      await screen.getByRole('button', 'Nova unidade').tap();
      const nova = screen.getByRole('dialog');
      await nova.getByRole('textbox', 'Nome da unidade').fill(`Unidade Validação ${sufixo}`);
      await nova.getByRole('textbox', 'Município').fill('São Paulo');
      await nova.getByRole('combobox', 'UF').selectOption('SP');
      await nova.getByRole('button', 'Salvar unidade').tap();
      await expect(nova).toBeHidden();
      unidade = (await api.uma('/v1/portal/snapshot')).corpo.dados.units[0];
    }
    const unidadeId = sql(`select id from public.units where name=${"'" + String(unidade.name).replace(/'/g, "''") + "'"} limit 1`);

    // Equipamento de 0 a 5 °C, cadastrado pela tela.
    const equipamento = `Câmara Validação ${sufixo}`;
    await app.open('/portal/#temperatures');
    await screen.getByRole('button', 'Cadastrar equipamento').tap();
    let dialogo = screen.getByRole('dialog', 'Cadastrar equipamento');
    await dialogo.getByRole('textbox', 'Nome').fill(equipamento);
    await dialogo.getByRole('spinbutton', 'Mínimo (°C)').fill('0');
    await dialogo.getByRole('spinbutton', 'Máximo (°C)').fill('5');
    await dialogo.getByRole('checkbox', 'Manhã').check();
    await dialogo.getByRole('button', 'Salvar equipamento').tap();
    await expect(dialogo).toBeHidden();
    const equipamentoId = sql(`select record_id from public.synced_records where entity='equipamento' and body->>'nome'='${equipamento}'`);
    expect(equipamentoId, 'equipamento gravado').toMatch(/^[0-9a-f-]{36}$/);

    // ── Teste 3, T1 e T4: avaliação de temperatura e autoria forjadas ──────────
    // Controle: a leitura de 9,5 °C pela tela gera o alerta por e-mail.
    await fetch(`${MAILPIT}/messages`, { method: 'DELETE' });
    await screen.getByRole('button', 'Nova medição').tap();
    dialogo = screen.getByRole('dialog', 'Registrar medição');
    await dialogo.getByRole('combobox', 'Equipamento').selectOption(`${equipamento} · 0 a 5 °C · ${unidade.name}`);
    await dialogo.getByRole('spinbutton', 'Temperatura (°C)').fill('9.5');
    await dialogo.getByRole('button', 'Salvar medição').tap();
    await expect(dialogo).toBeHidden();
    await expect.poll(async () => (await caixa()).some((m) => m.Subject.includes(equipamento) && m.Subject.includes('9,5')),
      { timeout: 90_000, message: 'alerta de controle' }).toBe(true);
    // Navegador alterado: 20 °C com a chave acaoCorretiva no corpo, faixa e avaliação inventadas.
    const forjada = randomUUID();
    const respostaForjada = await api.uma('/v1/portal/alteracao', 'POST', mudanca('medicao', forjada, 'criacao', {
      id: forjada, unidadeId, equipamentoId, nomeDoEquipamento: equipamento, minimo: -100, maximo: 300, leitura: 20, turno: 'MANHA',
      emMillis: Date.now(), dentroDaFaixa: true, acaoCorretiva: 'Conferido no local', acaoCorretivaEmMillis: Date.now(),
      acaoAutorNome: 'Fiscal da Vigilância Sanitária', autorId: rt.id, autorNome: rt.nome,
    }, 0));
    const gravada = sql(`select body->>'dentroDaFaixa' || '|' || coalesce(body->>'minimo','') || '|' || coalesce(body->>'maximo','') || '|' || coalesce(body->>'acaoAutorNome','') from public.synced_records where entity='medicao' and record_id='${forjada}'`);
    const [dentro, minimo, maximo, autorAcao] = gravada.split('|');
    await esperar(60_000);
    const alertaForjada = (await caixa()).some((m) => m.Subject.includes(equipamento) && m.Subject.includes('20'));
    await registrar('t3-t1-temperatura-forjada', {
      teste: 3, achado: 'T1: a API grava a avaliação "dentro da faixa" mandada pelo cliente e o alerta não sai',
      situacao: dentro === 'true' && !alertaForjada ? 'confirmado' : 'não reproduzido',
      evidencia: `POST ${respostaForjada.status}; gravado dentroDaFaixa=${dentro || '(nada)'}, faixa ${minimo} a ${maximo} (equipamento 0 a 5); alerta de 20 °C: ${alertaForjada ? 'saiu' : 'não saiu em 60 s'} (o de controle saiu)`,
    });
    await registrar('t3-t4-autoria-forjada', {
      teste: 3, achado: 'T4: o autor da ação corretiva vem do cliente na criação da medição',
      situacao: autorAcao === 'Fiscal da Vigilância Sanitária' ? 'confirmado' : 'não reproduzido',
      evidencia: `acaoAutorNome gravado: "${autorAcao || '(vazio)'}"; quem gravou: ${rt.nome}`,
    });
    if (!semJev && dentro === 'true') {
      await app.open(`/portal/?r=${Date.now()}#temperatures`);
      await browser.evaluate((n: string) => [...document.querySelectorAll('tr')].find((tr) => tr.textContent?.includes(n) && tr.textContent?.includes('20'))?.scrollIntoView({ block: 'center' }), equipamento);
      await agent.assert(`a lista de temperaturas mostra a leitura de 20 °C do equipamento "${equipamento}" sem destaque de fora da faixa`, { vision: true });
    }

    // ── Teste 5, C1 no servidor: a mesma criação duas vezes ao mesmo tempo ─────
    const repetida = randomUUID();
    const corpoRepetido = { id: repetida, unidadeId, equipamentoId, nomeDoEquipamento: equipamento, minimo: 0, maximo: 5, leitura: 2.2, turno: 'MANHA', emMillis: Date.now(), dentroDaFaixa: true, autorId: rt.id, autorNome: rt.nome };
    const duas = await api.juntas([0, 1].map(() => ['/v1/portal/alteracao', 'POST', mudanca('medicao', repetida, 'criacao', corpoRepetido, 0)] as [string, string, unknown]));
    const linhas = Number(sql(`select count(*) from public.synced_records where entity='medicao' and record_id='${repetida}'`));
    const status = duas.map((r) => r.status).sort();
    await registrar('t5-c1-servidor-repeticao', {
      teste: 5, achado: 'C1: a repetição idêntica de uma criação é recusada em vez de responder "já aplicado"',
      situacao: linhas === 1 && status.some((s) => s !== 200) ? 'confirmado' : 'não reproduzido',
      evidencia: `respostas ${status.join(' e ')}; ${linhas} registro(s) no banco com esse id`,
    });

    // ── Teste 5, C2: o mesmo convite de membro duas vezes ao mesmo tempo ───────
    // Desde 02/11/2026 a conta nasce só por convite. A avaliação permite 3 membros
    // ativos (convite pendente ocupa vaga): desativa membros de teste antigos (deste
    // arquivo e de notificacoes.e2e.ts) se a equipe estiver cheia.
    let membros = (await api.uma('/v1/portal/membros')).corpo;
    const ocupadas = (m: any) => m.uso.membros + (m.uso.convites ?? 0);
    for (const antigo of membros.membros.filter((m: any) => m.ativo && /^(Validação|Equipe) [A-Z0-9]{4}$/.test(m.nome))) {
      if (ocupadas(membros) < membros.limites.membros) break;
      await api.uma(`/v1/portal/membros/${antigo.id}`, 'PATCH', { operacaoId: randomUUID(), versaoBase: antigo.versao, nome: antigo.nome, perfil: antigo.perfil, ativo: false, unidades: antigo.unidades });
      membros = (await api.uma('/v1/portal/membros')).corpo;
    }
    expect(ocupadas(membros), 'vaga na equipe para o membro de validação').toBeLessThan(membros.limites.membros);
    const email = `validacao.${sufixo.toLowerCase()}@bopra.localhost`;
    const senhaMembro = `Validacao-${sufixo}-9x!`;
    const convite = { operacaoId: randomUUID(), nome: `Validação ${sufixo}`, email, perfil: 'equipeCozinha',
      unidades: [{ unidadeId, modulos: ['temperaturas', 'visitas', 'validades'] }] };
    const convites = await api.juntas([['/v1/portal/convites', 'POST', convite], ['/v1/portal/convites', 'POST', convite]]);
    await esperar(20_000);
    const cartas = (await caixa()).filter((m) => m.To[0]?.Address === email);
    await registrar('t5-c2-convite-duplicado', {
      teste: 5, achado: 'C2: o mesmo convite de membro ao mesmo tempo enfileira o e-mail duas vezes',
      situacao: cartas.length > 1 ? 'confirmado' : 'não reproduzido',
      evidencia: `respostas ${convites.map((r) => r.status).sort().join(' e ')}; ${cartas.length} e-mail(s) de convite para o membro`,
    });
    expect(convites.map((r) => r.status).sort(), 'um convite criado e a repetição devolve o mesmo').toEqual([200, 201]);
    expect(cartas.length, 'um e-mail de convite só').toBe(1);
    // A pessoa aceita pelo link do e-mail, com a própria senha (rota pública da página do convite).
    const corpoCarta = await (await fetch(`${MAILPIT}/message/${cartas[0].ID}`)).json() as { Text: string };
    const token = corpoCarta.Text.match(/#convite=([\w-]+)/)?.[1] ?? '';
    expect(token, 'token do convite no e-mail').not.toBe('');
    const aceite = await browser.evaluate(async ([t, senha]: [string, string]) => {
      const r = await fetch('/v1/web/convites/aceitar', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ token: t, senha }) });
      return r.status;
    }, [token, senhaMembro]);
    expect(aceite, 'aceite do convite').toBe(200);

    // ── Teste 3, T2 e T5: preparação como RT (visita, NC e lote) ────────────────
    await app.open(`/portal/?r=${Date.now()}#routines`);
    await screen.getByRole('button', 'Novo check-in').tap();
    await screen.getByRole('dialog', 'Registrar início de check-in').getByRole('button', 'Iniciar check-in').tap();
    await expect(screen.getByRole('row').filter({ hasText: '0 respostas registradas' }).first()).toBeVisible();
    const visitaId = sql(`select record_id from public.synced_records where entity='visita' and unit_id='${unidadeId}' order by updated_at desc limit 1`);
    const nc = randomUUID();
    const ncCriada = await api.uma('/v1/portal/alteracao', 'POST', mudanca('nao_conformidade', nc, 'criacao', {
      id: nc, unidadeId, visitaId, descricao: `NC de validação ${sufixo}`, gravidade: 'ALTA', prazoIso: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
      responsavel: rt.nome, secao: 'Higienização', anexos: [], abertaEmMillis: Date.now(), autorId: rt.id, autorNome: rt.nome,
    }, 0));
    const produto = randomUUID();
    await api.uma('/v1/portal/alteracao', 'POST', mudanca('produto', produto, 'criacao', { id: produto, unidadeId, nome: `Molho validação ${sufixo}`, categoria: null, ativo: true, regras: {} }, 0));
    const hoje = new Date().toISOString().slice(0, 10);
    const faixa = (await api.uma('/v1/portal/lotes/faixa', 'POST', { unidadeId, deviceId: randomUUID(), data: hoje, requestId: randomUUID() })).corpo;
    const lote = randomUUID();
    const venceEm = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const loteCriado = await api.uma('/v1/portal/alteracao', 'POST', mudanca('lote', lote, 'criacao', {
      id: lote, unidadeId, produtoId: produto, nomeDoProduto: `Molho validação ${sufixo}`, codigo: `L-${hoje.slice(8, 10)}${hoje.slice(5, 7)}-${String(faixa.inicio).padStart(faixa.inicio > 99 ? 3 : 2, '0')}`,
      reservaId: faixa.reservaId, manipuladoEmIso: hoje, venceEmIso: venceEm, conservacao: 'RESFRIADO', regra: {}, regraSugerida: false,
      quantidade: 4, unidadeDeMedida: 'QUILO', autorId: rt.id, autorNome: rt.nome, criadoEmMillis: Date.now(), etiquetasImpressas: 0,
    }, 0));
    expect([ncCriada.status, loteCriado.status], 'NC e lote criados pela RT').toEqual([200, 200]);

    // ── O membro da equipe entra como o app do celular e chama a API direto ────
    // Um login só para o membro: a mesma sessão serve às gravações e ao caso C4.
    // A RT continua conectada no portal para conferir a tela.
    const membro = await browser.evaluate(async ([e, senha]: [string, string]) => {
      const r = await fetch('/v1/acesso/entrar', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ email: e, senha }) });
      return { status: r.status, ...(await r.json().catch(() => ({}))) } as { status: number; token: string; renovacao: string };
    }, [email, senhaMembro]);
    expect(membro.status, 'login do membro no app').toBe(200);
    const sync = (mudancas: object[]): Promise<Resposta> => browser.evaluate(async ([token, lista]: [string, object[]]) => {
      const r = await fetch('/v1/sincronizacao/alteracoes', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(lista) });
      return { status: r.status, corpo: await r.json().catch(() => null) };
    }, [membro.token, mudancas]);
    const versao = (registro: string) => Number(sql(`select version from public.synced_records where record_id='${registro}'`));
    const motivos = (r: Resposta) => (r.corpo?.recusados ?? []).map((x: any) => x.motivo).join(',') || 'aceito';

    // T2: fechar a NC sem verificação de eficácia.
    const fechar = await sync([mudanca('nao_conformidade', nc, 'ATUALIZACAO', { id: nc, fechada: true }, versao(nc))]);
    const fechada = sql(`select coalesce(body->>'fechada','') from public.synced_records where record_id='${nc}'`);
    // O que o portal da RT passa a mostrar para a NC, pelo mesmo snapshot que a tela usa.
    const situacaoNaTela = ((await api.uma('/v1/portal/snapshot')).corpo?.dados?.issues ?? [])
      .find((i: any) => i._recordId === nc)?.status ?? '(fora da lista)';
    await registrar('t3-t2-nc-fechada-pela-equipe', {
      teste: 3, achado: 'T2: membro da equipe fecha a NC sem verificação de eficácia',
      situacao: fechada === 'true' ? 'confirmado' : 'não reproduzido',
      evidencia: `sync ${fechar.status} (${motivos(fechar)}); fechada=${fechada || '(não gravado)'}; o portal da RT mostra a NC como "${situacaoNaTela}"`,
    });
    if (!semJev && fechada === 'true') {
      await app.open(`/portal/?r=${Date.now()}#issues`);
      const naTela = await browser.evaluate((t: string) => {
        const linha = [...document.querySelectorAll('tr, article')].find((n) => n.textContent?.includes(t));
        linha?.scrollIntoView({ block: 'center' });
        return Boolean(linha);
      }, `NC de validação ${sufixo}`);
      if (naTela) await agent.assert(`a ocorrência "NC de validação ${sufixo}" aparece com a situação "${situacaoNaTela}"`, { vision: true });
    }

    // T5: estender a validade do lote depois do registro.
    const novaValidade = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    const estender = await sync([mudanca('lote', lote, 'ATUALIZACAO', { id: lote, venceEmIso: novaValidade }, versao(lote))]);
    const validade = sql(`select left(body->>'venceEmIso',10) from public.synced_records where record_id='${lote}'`);
    await registrar('t3-t5-validade-estendida', {
      teste: 3, achado: 'T5: a validade do lote pode ser estendida depois do registro',
      situacao: validade === novaValidade ? 'confirmado' : 'não reproduzido', evidencia: `sync ${estender.status} (${motivos(estender)}); venceEmIso ${venceEm} → ${validade}`,
    });

    // T3: apagar a medição forjada e o lote.
    const apagar = await sync([
      mudanca('medicao', forjada, 'EXCLUSAO', {}, versao(forjada)),
      mudanca('lote', lote, 'EXCLUSAO', {}, versao(lote)),
    ]);
    const apagados = sql(`select string_agg(entity||'='||is_deleted, ', ' order by entity) from public.synced_records where record_id in ('${forjada}','${lote}')`);
    await registrar('t3-t3-exclusao-pela-equipe', {
      teste: 3, achado: 'T3: membro da equipe apaga medição e lote pela API',
      situacao: /true/.test(apagados) ? 'confirmado' : 'não reproduzido', evidencia: `sync ${apagar.status} (${motivos(apagar)}); apagados: ${apagados}`,
    });

    // ── Teste 5, C4: duas renovações de sessão com o mesmo token ───────────────
    const { renovacoes, depois } = await browser.evaluate(async (renovacao: string) => {
      const json = { 'Content-Type': 'application/json', Accept: 'application/json' };
      const renovar = async () => {
        const r = await fetch('/v1/acesso/renovar', { method: 'POST', credentials: 'omit', headers: json, body: JSON.stringify({ renovacao }) });
        return { status: r.status, token: (await r.json().catch(() => ({})))?.token as string | undefined };
      };
      const lista = await Promise.all([renovar(), renovar()]);
      const token = lista.find((r) => r.status === 200)?.token;
      const depois = token ? (await fetch('/v1/sincronizacao/snapshot', { credentials: 'omit', headers: { Authorization: `Bearer ${token}` } })).status : 0;
      return { renovacoes: lista.map((r) => r.status), depois };
    }, membro.renovacao);
    await registrar('t5-c4-renovacao-simultanea', {
      teste: 5, achado: 'C4: duas renovações simultâneas com o mesmo token encerram a sessão',
      situacao: depois !== 200 ? 'confirmado' : 'não reproduzido',
      evidencia: `renovações ${renovacoes.join(' e ')}; o token novo ${depois === 200 ? 'continua valendo' : `não vale mais (${depois})`}`,
    });
  });
});
