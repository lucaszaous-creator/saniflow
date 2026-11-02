import { readFile } from 'node:fs/promises';

// Cadastro só por convite (02/11/2026). A gestão convida pela API do portal
// (sem senha), o e-mail cai na caixa local do servidor de testes (a mesma da
// porta 8291) e a pessoa aceita com a própria senha. Os testes que só precisam
// de alguém da equipe funcionando passam por este caminho, o real; a tela do
// convite é conferida em tests/convite.e2e.ts.
//
// A caixa local responde só no loopback da API (8080), com a chave privada
// que o servidor grava em tmp/localhost/local-mail.key, sem cabeçalho Origin.
const API = 'http://127.0.0.1:8080';
const BASE = 'http://localhost:4173';
const chave = async () => (await readFile('tmp/localhost/local-mail.key', 'utf8')).trim();
const caixa = async (caminho: string, init: RequestInit = {}) => fetch(`${API}${caminho}`, { ...init, headers: { authorization: `Bearer ${await chave()}`, accept: 'application/json', ...(init.headers ?? {}) } });

/** O link do convite mais recente para `email` na caixa local (espera até 5 s pela carta). */
export async function linkDoConvite(email: string): Promise<string> {
  const alvo = email.trim().toLowerCase();
  for (let tentativa = 0; tentativa < 25; tentativa++) {
    const lista = await caixa('/v1/local/emails');
    if (!lista.ok) throw new Error(`caixa local: ${lista.status} ${(await lista.text()).slice(0, 200)}`);
    const carta = ((await lista.json()).mensagens ?? []).find((m: any) => m.destinatario === alvo && /convidou você/.test(m.assunto));
    if (carta) {
      const lida = await (await caixa(`/v1/local/emails/${encodeURIComponent(carta.id)}`)).json();
      if (lida.link) return lida.link as string;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`nenhum convite na caixa local para ${alvo}`);
}

export const tokenDoLink = (link: string) => new URL(link).hash.replace(/^#convite=/, '');

/** Aceita pela API pública o convite de `email`, com a senha escolhida pela pessoa. */
export async function aceitarConvite(email: string, senha: string): Promise<void> {
  const token = tokenDoLink(await linkDoConvite(email));
  const r = await fetch(`${BASE}/v1/web/convites/aceitar`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', origin: BASE }, body: JSON.stringify({ token, senha }) });
  if (r.status !== 200) throw new Error(`aceite do convite de ${email}: ${r.status} ${(await r.text()).slice(0, 200)}`);
}

export type Convite = { nome: string; email: string; perfil: string; unidades: { unidadeId: string; modulos: string[] }[] };

/** Na página com a sessão de gestão: convida pela API do portal (POST /v1/portal/convites). */
export async function convidar(browser: any, convite: Convite): Promise<void> {
  const erro = await browser.evaluate(async (c: Convite) => {
    try { await (window as any).SaniflowPortalApi.createInvite({ operacaoId: crypto.randomUUID(), ...c }); return ''; }
    catch (falha: any) { return String(falha?.message ?? falha); }
  }, convite);
  if (erro) throw new Error(`convite de ${convite.email}: ${erro}`);
}

/** Convida (sessão de gestão na página) e aceita com `senha`: a pessoa fica pronta para entrar. */
export async function convidarEAceitar(browser: any, convite: Convite, senha: string): Promise<void> {
  await convidar(browser, convite);
  await aceitarConvite(convite.email, senha);
}

/** Operador local: vence o convite pendente de `email` (para a tela de convite expirado). */
export async function vencerConvite(email: string): Promise<void> {
  const r = await caixa('/v1/local/convites/vencer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
  if (!r.ok || (await r.json()).vencidos < 1) throw new Error(`vencer o convite de ${email}: ${r.status}`);
}

/**
 * Pela tela, em Equipe e membros (sessão de gestão): "Convidar pessoa", nome,
 * e-mail, perfil da cozinha e a unidade local de teste; "Enviar convite".
 */
export async function convidarPelaTela(screen: any, { nome, email }: { nome: string; email: string }): Promise<void> {
  const { expect } = await import('e2e');
  await screen.getByRole('button', 'Convidar pessoa').tap();
  const dialogo = screen.getByRole('dialog', 'Convidar pessoa');
  await dialogo.getByRole('textbox', 'Nome completo').fill(nome);
  await dialogo.getByRole('textbox', 'E-mail de acesso').fill(email);
  await expect(dialogo.getByRole('combobox', 'Perfil')).toHaveValue('equipeCozinha');
  await dialogo.getByRole('checkbox', 'Cozinha local de teste').check();
  await dialogo.getByRole('button', 'Enviar convite').tap();
  await expect(dialogo).toBeHidden();
}
