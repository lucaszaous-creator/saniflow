import { randomUUID } from 'node:crypto';

// Equipe temporária dos testes. Desktop e celular rodam no MESMO servidor, com
// a mesma conta: cada pessoa da cozinha que um teste convida ocupa uma vaga do
// plano (o convite pendente também) até alguém desativá-la ou cancelar o convite. Sem limpeza, a suíte inteira passa do limite do
// Profissional (15 membros ativos) e a troca de plano, com razão, fica travada.
// Por isso cada teste que cadastra alguém registra aqui e, ao terminar (passe ou
// falhe), desativa quem cadastrou — como faria a gestão em "Desativar acesso".
//
// Nada entra como rt pelo formulário (limite de 10 entradas por conta): a
// desativação usa a sessão de gestão que já estava no navegador quando a pessoa
// foi cadastrada, guardada aqui antes de qualquer troca para a conta da cozinha.

// Servidor local: o portal e a API respondem pela mesma origem (proxy em 4173).
const BASE = 'http://localhost:4173';

type Pendente = { email: string; cookie: string; csrf: string };
const pendentes: Pendente[] = [];

type CookieDoNavegador = { name: string; value: string; domain?: string; url?: string };

/**
 * Chame logo depois de cadastrar a pessoa, com a sessão de gestão ainda neste
 * navegador: guarda o e-mail e os cookies da gestão para desativar no fim.
 */
export async function lembrarDeDesativar(browser: any, email: string): Promise<void> {
  const cookies = (await browser.cookies()) as CookieDoNavegador[];
  const daqui = cookies.filter((c) => (c.domain ?? new URL(c.url ?? BASE).hostname).replace(/^\./, '') === 'localhost');
  const csrf = daqui.find((c) => /sf_csrf$/.test(c.name))?.value ?? '';
  pendentes.push({ email: email.trim().toLowerCase(), cookie: daqui.map((c) => `${c.name}=${c.value}`).join('; '), csrf });
}

/** Para o `afterEach`: desativa, pela sessão de gestão guardada, quem o teste cadastrou. */
export async function desativarEquipeTemporaria(): Promise<void> {
  const falhas: string[] = [];
  for (const p of pendentes.splice(0)) {
    const cabecalhos = { accept: 'application/json', origin: BASE, cookie: p.cookie };
    const lista = await fetch(`${BASE}/v1/portal/membros`, { headers: cabecalhos });
    if (!lista.ok) { falhas.push(`${p.email}: lista da equipe ${lista.status}`); continue; }
    const equipe = await lista.json();
    // Convite que ficou pendente (o teste caiu antes do aceite) também ocupa vaga: cancela.
    for (const convite of (equipe.convites ?? []).filter((c: any) => String(c.email).toLowerCase() === p.email)) {
      const c = await fetch(`${BASE}/v1/portal/convites/${encodeURIComponent(convite.id)}/cancelar`, { method: 'POST',
        headers: { ...cabecalhos, 'content-type': 'application/json', 'x-csrf-token': p.csrf }, body: '{}' });
      if (!c.ok) falhas.push(`${p.email}: cancelar convite ${c.status}`);
    }
    const membro = (equipe.membros ?? []).find((m: any) => String(m.email).toLowerCase() === p.email);
    if (!membro || !membro.ativo) continue;
    const r = await fetch(`${BASE}/v1/portal/membros/${encodeURIComponent(membro.id)}`, {
      method: 'PATCH',
      headers: { ...cabecalhos, 'content-type': 'application/json', 'x-csrf-token': p.csrf },
      body: JSON.stringify({ operacaoId: randomUUID(), versaoBase: membro.versao, nome: membro.nome, perfil: membro.perfil, ativo: false, unidades: membro.unidades }),
    });
    if (!r.ok) falhas.push(`${p.email}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
  if (falhas.length) throw new Error(`a equipe temporária do teste não foi desativada: ${falhas.join('; ')}`);
}
