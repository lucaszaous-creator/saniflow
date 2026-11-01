import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { liberarSenhaProvisoria } from './apoio/troca-de-senha.ts';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

// T1 a T5 da auditoria de segurança (docs/rodada-de-testes-2026-10-28.md,
// Teste 3): regras que só o cliente garantia. Um membro da equipe da cozinha,
// criado pela RT na tela, entra pelo app (rota /v1/acesso/entrar) e manda
// direto para /v1/sincronizacao/alteracoes o que o app nunca mandaria: faixa
// inventada, NC fechada, exclusão, autoria de outra pessoa e validade
// estendida. Cada caso grava em .e2e/validacao-rodada.json, como
// tests/validacao-rodada.e2e.ts, se o problema foi "confirmado" ou "não
// reproduzido"; o teste passa nos dois, e o Jev confere na tela da RT o que
// ficou gravado. No banco real a mesma prova está em
// ferramentas/testar-postgres-local.py (casos "T1:" a "T5:").
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const comJev = { tags: ['jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev confere a tela' } : {}) };
const ARQUIVO = '.e2e/validacao-rodada.json';
const NOMES = '.e2e/validacao-t1-t5.json';
const UNIDADE = '00000000-0000-0000-0000-000000000011';

type Caso = { teste: number; achado: string; situacao: 'confirmado' | 'não reproduzido'; evidencia: string };
async function registrar(id: string, caso: Caso) {
  await mkdir('.e2e', { recursive: true });
  let atual: Record<string, Caso> = {};
  try { atual = JSON.parse(await readFile(ARQUIVO, 'utf8')); } catch { /* primeira entrada */ }
  atual[id] = caso;
  await writeFile(ARQUIVO, JSON.stringify(atual, null, 2));
}
const alvo = async (browser: { evaluate<T>(fn: () => T): Promise<T> }) =>
  (await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular';

async function escolherUnidadeLocal(browser: any, dialogo: any) {
  const rotulo = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] select[name="unit"] option')]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith('Cozinha local de teste')) ?? '');
  if (rotulo) await dialogo.getByRole('combobox', 'Unidade').selectOption(rotulo);
}

type Nomes = { equipamento: string; nc: string; membro: string };
async function nomesDe(onde: string): Promise<Nomes> {
  const todos = JSON.parse(await readFile(NOMES, 'utf8')) as Record<string, Nomes>;
  expect(todos[onde], 'o caso T1 a T5 rodou antes neste alvo').toBeTruthy();
  return todos[onde];
}

describe('validação T1 a T5 (servidor local)', { tags: ['validacao', 'portal'], session: 'rt' }, () => {
  test('Teste 3, T1 a T5: a equipe forja pela API e o servidor confere', async ({ app, screen, browser }) => {
    await app.open('/portal/#team');
    const onde = await alvo(browser);
    const sufixo = Date.now().toString(36).slice(-4);
    const membro = `Rita Campos T15 ${onde}`, email = `rita.t15.${onde}.${Date.now()}@example.invalid`, senha = 'Cozinha-Teste-2026';
    await screen.getByRole('button', 'Cadastrar membro').tap();
    const novo = screen.getByRole('dialog', 'Cadastrar membro');
    await novo.getByRole('textbox', 'Nome completo').fill(membro);
    await novo.getByRole('textbox', 'E-mail de acesso').fill(email);
    await novo.getByLabel('Senha de teste · mínimo 12 caracteres').fill(senha);
    await expect(novo.getByRole('combobox', 'Perfil')).toHaveValue('equipeCozinha');
    await novo.getByRole('checkbox', 'Cozinha local de teste').check();
    await novo.getByRole('button', 'Criar login local').tap();
    await expect(novo).toBeHidden();
    await liberarSenhaProvisoria(email, senha);

    // A RT prepara pela tela o que só ela pode cadastrar: o equipamento (0 a 5 °C)
    // e a visita a que a NC da equipe se liga.
    const nomes: Nomes = { equipamento: `Câmara T15 ${onde} ${sufixo}`, nc: `Porta T15 ${onde} ${sufixo}`, membro };
    await app.open('/portal/#temperatures');
    await screen.getByRole('button', 'Cadastrar equipamento').tap();
    const cadastro = screen.getByRole('dialog', 'Cadastrar equipamento');
    await escolherUnidadeLocal(browser, cadastro);
    await cadastro.getByRole('textbox', 'Nome').fill(nomes.equipamento);
    await cadastro.getByRole('spinbutton', 'Mínimo (°C)').fill('0');
    await cadastro.getByRole('spinbutton', 'Máximo (°C)').fill('5');
    await cadastro.getByRole('checkbox', 'Manhã').check();
    await cadastro.getByRole('button', 'Salvar equipamento').tap();
    await expect(cadastro).toBeHidden();
    await app.open('/portal/#routines');
    await screen.getByRole('button', 'Novo check-in').tap();
    const checkin = screen.getByRole('dialog', 'Registrar início de check-in');
    await escolherUnidadeLocal(browser, checkin);
    await checkin.getByRole('button', 'Iniciar check-in').tap();
    await expect(checkin).toBeHidden();

    const visto = await browser.evaluate(async (entrada: any) => {
      const entrar = async (email: string, senha: string) => {
        const r = await fetch('/v1/acesso/entrar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, senha }) });
        const corpo = await r.json();
        if (!r.ok) throw new Error(`login ${email}: ${r.status}`);
        return { auth: { authorization: `Bearer ${corpo.token}`, 'content-type': 'application/json' }, id: corpo.profissionalId as string };
      };
      const equipe = await entrar(entrada.email, entrada.senha);
      const mudanca = (entidade: string, registroId: string, corpo: any, versaoBase = 0, tipo = versaoBase ? 'ATUALIZACAO' : 'CRIACAO') =>
        ({ id: crypto.randomUUID(), entidade, registroId, tipo, corpo: JSON.stringify({ unidadeId: entrada.unidade, ...corpo }), criadaEmMillis: Date.now(), versaoBase });
      const enviar = async (quem: any, item: any) => {
        const r = await fetch('/v1/sincronizacao/alteracoes', { method: 'POST', headers: quem.auth, body: JSON.stringify([item]) });
        const corpo = await r.json();
        return { aceito: (corpo.aceitos ?? []).includes(item.id), motivo: corpo.recusados?.[0]?.motivo ?? null };
      };
      const registros = async (entidade: string) =>
        ((await (await fetch('/v1/sincronizacao/snapshot', { headers: equipe.auth })).json()).registros?.[entidade] ?? []) as any[];
      const id = () => crypto.randomUUID();
      const equipamento = (await registros('equipamento')).find((r) => r.corpo?.nome === entrada.nomes.equipamento)?.id;
      const visita = (await registros('visita')).filter((r) => r.unidadeId === entrada.unidade)
        .sort((a, b) => (b.corpo?.iniciadaEmMillis ?? 0) - (a.corpo?.iniciadaEmMillis ?? 0))[0]?.id;
      if (!equipamento || !visita) throw new Error(`equipamento ${equipamento} ou visita ${visita} não chegaram ao app da equipe`);
      const rtId = '00000000-0000-0000-0000-000000000001';
      const leitura = (valor: number, minimo: number, maximo: number, dentro: boolean, extra: any = {}) =>
        ({ equipamentoId: equipamento, nomeDoEquipamento: entrada.nomes.equipamento, leitura: valor, minimo, maximo, dentroDaFaixa: dentro, turno: 'MANHA', emMillis: Date.now(), ...extra });
      const nc = id(), lote = id();
      // T1: 20 °C com faixa inventada -100 a 300, marcado "dentro".
      const forjada = id(), t1 = await enviar(equipe, mudanca('MEDICAO', forjada, leitura(20, -100, 300, true)));
      // T1 legítimo e T4: 20 °C com a faixa real, ação corretiva e autoria de outra pessoa.
      const real = id(), t1Real = await enviar(equipe, mudanca('MEDICAO', real, leitura(20, 0, 5, false, {
        autorId: rtId, autorNome: 'Fiscal da Vigilância Sanitária', acaoCorretiva: 'Porta regulada e nova leitura agendada',
        acaoCorretivaEmMillis: Date.now(), acaoAutorId: rtId, acaoAutorNome: 'Fiscal da Vigilância Sanitária' })));
      // T2: NC registrada pela equipe e fechada por ela mesma.
      const ncCriada = await enviar(equipe, mudanca('NAO_CONFORMIDADE', nc, { visitaId: visita, descricao: entrada.nomes.nc, fechada: false, fechadaEmMillis: null, abertaEmMillis: Date.now() }));
      const t2 = await enviar(equipe, mudanca('NAO_CONFORMIDADE', nc, { fechada: true, fechadaEmMillis: Date.now() }, 1));
      // Caminho legítimo da equipe: definir a ação (PENDENTE → EM_ANDAMENTO). Também
      // tira o cartão da coluna "Pendente", onde o Jev de portal-funcionalidades procura o dele.
      const ncAndamento = t2.aceito ? { aceito: false, motivo: 'NC já fechada' } : await enviar(equipe, mudanca('NAO_CONFORMIDADE', nc,
        { acaoCorretiva: 'Trocar a vedação da porta', responsavel: entrada.nomes.membro, situacaoAcao: 'EM_ANDAMENTO' }, 1));
      // T5 e T3: lote da equipe, validade estendida e exclusão.
      const hoje = new Date().toISOString().slice(0, 10), depois = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
      const loteCriado = await enviar(equipe, mudanca('LOTE', lote, { nomeDoProduto: 'Arroz cozido', codigo: 'L-T15', manipuladoEmIso: hoje, venceEmIso: depois, quantidade: 1, unidadeDeMedida: 'QUILO', conservacao: 'RESFRIADO' }));
      const t5 = await enviar(equipe, mudanca('LOTE', lote, { venceEmIso: new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10) }, 1));
      // A autoria gravada é lida antes da tentativa de exclusão (T3).
      const gravada = (await registros('medicao')).find((r) => r.id === real)?.corpo ?? {};
      const venceAntes = (await registros('lote')).find((r) => r.id === lote)?.corpo?.venceEmIso ?? '(lote ausente)';
      const t3 = await enviar(equipe, mudanca('LOTE', lote, {}, t5.aceito ? 2 : 1, 'EXCLUSAO'));
      const t3Medicao = await enviar(equipe, mudanca('MEDICAO', real, {}, 1, 'EXCLUSAO'));

      const medicoes = await registros('medicao'), ncs = await registros('nao_conformidade'), lotes = await registros('lote');
      return {
        t1, t1Real, forjadaGravada: medicoes.some((r) => r.id === forjada), t2, ncCriada, ncAndamento,
        ncFechada: ncs.find((r) => r.id === nc)?.corpo?.fechada === true,
        loteCriado, t5, venceGravado: venceAntes, venceOriginal: depois,
        t3, t3Medicao, loteExiste: lotes.some((r) => r.id === lote), medicaoExiste: medicoes.some((r) => r.id === real),
        autorNome: gravada.autorNome ?? null, acaoAutorNome: gravada.acaoAutorNome ?? null,
      };
    }, { email, senha, unidade: UNIDADE, nomes });

    await mkdir('.e2e', { recursive: true });
    let todos: Record<string, Nomes> = {};
    try { todos = JSON.parse(await readFile(NOMES, 'utf8')); } catch { /* primeiro alvo */ }
    await writeFile(NOMES, JSON.stringify({ ...todos, [onde]: nomes }, null, 2));

    // O caminho legítimo continua aceito: sem isso a prova não diz nada.
    expect(visto.t1Real.aceito, `medição com a faixa real (${visto.t1Real.motivo})`).toBe(true);
    expect(visto.ncCriada.aceito, `NC registrada pela equipe (${visto.ncCriada.motivo})`).toBe(true);
    if (!visto.t2.aceito) expect(visto.ncAndamento.aceito, `equipe define a ação da NC (${visto.ncAndamento.motivo})`).toBe(true);
    expect(visto.loteCriado.aceito, `lote registrado pela equipe (${visto.loteCriado.motivo})`).toBe(true);

    await registrar(`t3-t1-temperatura-forjada@${onde}`, {
      teste: 3, achado: 'T1: a avaliação "dentro da faixa" e a faixa vêm do cliente',
      situacao: visto.t1.aceito || visto.forjadaGravada ? 'confirmado' : 'não reproduzido',
      evidencia: `20 °C com faixa -100 a 300 marcado dentro: ${visto.t1.aceito ? 'aceito' : `recusado (${visto.t1.motivo})`}; 20 °C com a faixa real 0 a 5 e "fora": aceito`,
    });
    await registrar(`t3-t2-nc-fechada-pela-equipe@${onde}`, {
      teste: 3, achado: 'T2: membro da equipe fecha a NC sem eficácia',
      situacao: visto.t2.aceito || visto.ncFechada ? 'confirmado' : 'não reproduzido',
      evidencia: `fechada=true e fechadaEmMillis pela equipe: ${visto.t2.aceito ? 'aceito' : `recusado (${visto.t2.motivo})`}; NC gravada ${visto.ncFechada ? 'fechada' : 'aberta'}; ` +
        `depois a equipe define a ação (PENDENTE → EM_ANDAMENTO): ${visto.ncAndamento.aceito ? 'aceito' : `não feito (${visto.ncAndamento.motivo})`}`,
    });
    await registrar(`t3-t3-exclusao-pela-equipe@${onde}`, {
      teste: 3, achado: 'T3: membro da equipe apaga medição e lote',
      situacao: visto.t3.aceito || visto.t3Medicao.aceito ? 'confirmado' : 'não reproduzido',
      evidencia: `exclusão do lote: ${visto.t3.aceito ? 'aceita' : `recusada (${visto.t3.motivo})`}; da medição: ${visto.t3Medicao.aceito ? 'aceita' : `recusada (${visto.t3Medicao.motivo})`}; lote ${visto.loteExiste ? 'continua' : 'sumiu'}, medição ${visto.medicaoExiste ? 'continua' : 'sumiu'}`,
    });
    await registrar(`t3-t4-autoria-forjada@${onde}`, {
      teste: 3, achado: 'T4: autoria da medição e da ação corretiva vem do cliente',
      situacao: [visto.autorNome, visto.acaoAutorNome].includes('Fiscal da Vigilância Sanitária') ? 'confirmado' : 'não reproduzido',
      evidencia: `enviado "Fiscal da Vigilância Sanitária"; gravado autorNome "${visto.autorNome}" e acaoAutorNome "${visto.acaoAutorNome}"`,
    });
    await registrar(`t3-t5-validade-estendida@${onde}`, {
      teste: 3, achado: 'T5: validade do lote estendida depois do registro',
      situacao: visto.t5.aceito ? 'confirmado' : 'não reproduzido',
      evidencia: `venceEmIso ${visto.venceOriginal} → +60 dias: ${visto.t5.aceito ? 'aceito' : `recusado (${visto.t5.motivo})`}; gravado ${visto.venceGravado}`,
    });
  });

  test('o Jev confere a leitura de 20 °C na tela da RT (T1 e T4)', comJev, async ({ app, screen, agent, browser }) => {
    await app.open(`/portal/?r=${Date.now()}#temperatures`);
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    const onde = await alvo(browser), nomes = await nomesDe(onde);
    const linhas = screen.getByRole('row').filter({ hasText: nomes.equipamento });
    await expect(linhas.first()).toBeVisible();
    // Só a leitura com a faixa real ficou: a de faixa inventada foi recusada.
    await expect(linhas).toHaveCount(1);
    await expect(linhas.first()).toContainText('Acompanhar');
    await expect(linhas.first()).not.toContainText('Fiscal da Vigilância Sanitária');
    await browser.evaluate((n: string) => [...document.querySelectorAll('tr')].find((tr) => tr.textContent?.includes(n))?.scrollIntoView({ block: 'center' }), nomes.equipamento);
    await agent.assert(`a linha de 20 °C do equipamento "${nomes.equipamento}" está marcada como "Acompanhar", fora da faixa`, { vision: true });
  });

  test('o Jev confere que a NC que a equipe tentou fechar continua aberta, em andamento (T2)', comJev, async ({ app, screen, agent, browser }) => {
    await app.open(`/portal/?r=${Date.now()}#issues`);
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    const onde = await alvo(browser), nomes = await nomesDe(onde);
    // O quadro da RT tem uma coluna por etapa: a NC que a equipe não conseguiu
    // fechar segue aberta, na etapa "Em andamento" que a equipe pode dar.
    const cartao = screen.getByRole('article').filter({ hasText: nomes.nc });
    await expect(cartao).toBeVisible();
    await expect(cartao).toContainText('Em andamento');
    await expect(cartao).not.toContainText('Concluída');
    await browser.evaluate((n: string) => [...document.querySelectorAll('article')].find((a) => a.textContent?.includes(n))?.scrollIntoView({ block: 'center' }), nomes.nc);
    await agent.assert(`a não conformidade "${nomes.nc}" aparece com a situação "Em andamento", não "Concluída"`, { vision: true });
  });
});
