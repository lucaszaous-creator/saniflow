import { randomBytes } from 'node:crypto';

// A3 (auditoria de 01/11/2026): o membro criado pela gestão nasce com senha
// provisória e as rotas de dados respondem 403 TROCA_DE_SENHA_OBRIGATORIA até a
// troca. Os testes que só precisam do membro funcionando passam pela troca de
// verdade, pela API (como api/test/support/troca-de-senha.js): entram com a
// provisória, trocam por outra e voltam à original, e seguem usando `senha`.
// A janela "Crie a sua senha" é conferida em tests/auditoria-cadastro.e2e.ts.
const BASE = 'http://localhost:4173';

export async function liberarSenhaProvisoria(email: string, senha: string): Promise<void> {
  const r = await fetch(`${BASE}/v1/web/acesso/entrar`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', origin: BASE }, body: JSON.stringify({ email, senha }) });
  if (r.status !== 200) throw new Error(`entrada de ${email} para trocar a senha provisória: ${r.status} ${(await r.text()).slice(0, 200)}`);
  const corpo = await r.json();
  if (corpo.trocaDeSenhaObrigatoria !== true) return;
  const headers = { 'content-type': 'application/json', accept: 'application/json', origin: BASE,
    cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), 'x-csrf-token': corpo.csrfToken as string };
  const temporaria = `Troca-${randomBytes(6).toString('hex')}!A1`;
  for (const [senhaAtual, novaSenha] of [[senha, temporaria], [temporaria, senha]]) {
    const t = await fetch(`${BASE}/v1/web/acesso/trocar-senha`, { method: 'POST', headers, body: JSON.stringify({ senhaAtual, novaSenha }) });
    if (t.status !== 200) throw new Error(`troca da senha provisória de ${email}: ${t.status} ${(await t.text()).slice(0, 200)}`);
  }
  await fetch(`${BASE}/v1/web/acesso/sair`, { method: 'POST', headers, body: '{}' }).catch(() => undefined);
}
