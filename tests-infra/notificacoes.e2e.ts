import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';

// Notificações por e-mail na instalação real (Docker local, SMTP Mailpit):
// o Jev opera o portal como uma pessoa (cadastra unidade, equipamento,
// medição fora da faixa e convida um membro) e o e2e confere, no SMTP, que os
// e-mails de alerta e de convite chegaram com o conteúdo certo e que o link do
// convite cria a conta da pessoa convidada.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const CONTA = process.env.BOPRA_CONTA_TESTE || 'tmp/teste-local/etc/conta-teste.json';
const MAILPIT = 'http://127.0.0.1:8025/api/v1';
type Mensagem = { ID: string; Subject: string; To: Array<{ Address: string }> };

async function caixa(): Promise<Mensagem[]> {
  return ((await (await fetch(`${MAILPIT}/messages`)).json()) as { messages: Mensagem[] }).messages;
}
async function textoDe(id: string): Promise<{ Text: string; HTML: string }> {
  return (await fetch(`${MAILPIT}/message/${id}`)).json() as Promise<{ Text: string; HTML: string }>;
}

describe('notificações por e-mail (instalação real)', { tags: ['infra', 'jev'], ...(semJev ? { skip: 'sem TYPESAFE_AI_API_KEY: o Jev opera o portal' } : {}) }, () => {
  test('medição fora da faixa gera alerta por e-mail; membro convidado recebe o convite e entra', async ({ app, screen, agent, browser }) => {
    const conta = JSON.parse(await readFile(CONTA, 'utf8')) as { email: string; senha: string; empresa: string };
    const sufixo = Date.now().toString(36).slice(-4).toUpperCase();
    const unidadeNova = `Unidade Centro ${sufixo}`;
    const equipamento = `Câmara ${sufixo}`;
    await fetch(`${MAILPIT}/messages`, { method: 'DELETE' });

    await app.open('/portal/');
    await screen.getByRole('textbox', 'E-mail').fill(conta.email);
    await screen.getByRole('textbox', 'Senha').fill(conta.senha);
    await screen.getByRole('button', 'Entrar na minha conta').tap();
    await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeVisible();

    // O Jev navega pelo menu e abre os formulários; os campos são preenchidos pelo nome exato.
    // A avaliação permite 1 unidade: numa conta que já tem a sua, ela é reaproveitada.
    const existente = await browser.evaluate(async () => {
      const r = await fetch('/v1/portal/snapshot', { credentials: 'include' });
      return r.ok ? ((await r.json()).dados?.units?.[0]?.name as string | undefined) ?? '' : '';
    });
    let unidade = existente || unidadeNova;
    if (!existente) {
      await agent.act('abra a área Unidades pelo menu lateral e abra o formulário para adicionar uma nova unidade');
      const novaUnidade = screen.getByRole('dialog');
      await novaUnidade.getByRole('textbox', 'Nome da unidade').fill(unidade);
      await novaUnidade.getByRole('textbox', 'Município').fill('São Paulo');
      await novaUnidade.getByRole('combobox', 'UF').selectOption('SP');
      await novaUnidade.getByRole('button', 'Salvar unidade').tap();
      await expect(novaUnidade).toBeHidden();
    } else {
      await agent.act('abra a área Unidades pelo menu lateral');
    }
    await expect(screen.getByRole('main').getByText(unidade).first()).toBeVisible();
    let dialogo;

    await agent.act('abra a área Temperaturas pelo menu lateral e abra o formulário para cadastrar um equipamento');
    dialogo = screen.getByRole('dialog', 'Cadastrar equipamento');
    await dialogo.getByRole('textbox', 'Nome').fill(equipamento);
    await dialogo.getByRole('spinbutton', 'Mínimo (°C)').fill('0');
    await dialogo.getByRole('spinbutton', 'Máximo (°C)').fill('5');
    await dialogo.getByRole('checkbox', 'Manhã').check();
    await dialogo.getByRole('button', 'Salvar equipamento').tap();
    await expect(dialogo).toBeHidden();

    await screen.getByRole('button', 'Nova medição').tap();
    dialogo = screen.getByRole('dialog', 'Registrar medição');
    await dialogo.getByRole('combobox', 'Equipamento').selectOption(`${equipamento} · 0 a 5 °C · ${unidade}`);
    await dialogo.getByRole('spinbutton', 'Temperatura (°C)').fill('9.5');
    await dialogo.getByRole('button', 'Salvar medição').tap();
    await expect(dialogo).toBeHidden();
    await agent.assert(`a área de temperaturas mostra uma leitura de 9,5 °C do equipamento "${equipamento}"`, { vision: true });

    // O alerta sai em segundos: o banco marca a medição, a API põe na fila e o SMTP entrega.
    let alerta: Mensagem | undefined;
    await expect.poll(async () => {
      alerta = (await caixa()).find((m) => m.Subject.includes(equipamento) && m.To[0]?.Address === conta.email);
      return alerta?.Subject ?? '';
    }, { timeout: 90_000, message: 'e-mail de alerta de temperatura' }).toContain('9,5 °C');
    const corpo = await textoDe(alerta!.ID);
    expect(corpo.Text).toContain(unidade);
    expect(corpo.Text).toContain('fora da faixa 0 °C a 5 °C');
    expect(corpo.HTML).toContain('Abrir temperaturas');

    // Convite: desde 02/11/2026 a conta nasce só por convite. A gestão convida
    // pela tela, o e-mail sai pelo SMTP e o link cria a conta com a senha da pessoa.
    const membro = `equipe.${sufixo.toLowerCase()}@bopra.localhost`;
    await app.open('/portal/#team');
    await expect(screen.getByRole('heading', { level: 1, name: 'Equipe e membros' })).toBeVisible();
    // A avaliação permite 3 membros ativos: com a equipe cheia, desativa um membro de
    // uma rodada anterior deste teste antes de convidar o novo.
    const cheia = await browser.evaluate(() => /MEMBROS ATIVOS\s*(\d+)\s*\/\s*\1\b/i.test(document.querySelector('main')?.innerText ?? ''));
    if (cheia) {
      // Um membro de teste ainda ativo: o cartão tem o nome, a situação "Ativo" e o botão de desativar.
      const antigo = await browser.evaluate(() => {
        for (const cartao of document.querySelectorAll('article')) {
          const nome = cartao.querySelector('h1, h2, h3, h4, h5, h6')?.textContent?.trim() ?? '';
          const situacao = [...cartao.querySelectorAll('*')].some((n) => n.children.length === 0 && n.textContent?.trim() === 'Ativo');
          const botao = [...cartao.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Desativar acesso');
          if (/^Equipe [A-Z0-9]{4}$/.test(nome) && situacao && botao) { botao.click(); return nome; }
        }
        return '';
      });
      expect(antigo, 'membro de teste ativo para desativar').not.toBe('');
      await expect(screen.getByRole('dialog', 'Desativar acesso')).toContainText(antigo);
      await screen.getByRole('dialog', 'Desativar acesso').getByRole('button', 'Confirmar desativação').tap();
      await expect.poll(() => browser.evaluate(() => /MEMBROS ATIVOS\s*(\d+)\s*\/\s*\1\b/i.test(document.querySelector('main')?.innerText ?? '')), { timeout: 15_000 }).toBe(false);
    }
    await screen.getByRole('button', 'Convidar pessoa').tap();
    dialogo = screen.getByRole('dialog', 'Convidar pessoa');
    await dialogo.getByRole('textbox', 'Nome completo').fill(`Equipe ${sufixo}`);
    await dialogo.getByRole('textbox', 'E-mail de acesso').fill(membro);
    await dialogo.getByRole('checkbox', unidade).check();
    await dialogo.getByRole('button', 'Enviar convite').tap();
    await expect(dialogo).toBeHidden();
    await expect.poll(async () => (await caixa()).find((m) => m.To[0]?.Address === membro)?.Subject ?? '',
      { timeout: 90_000, message: 'e-mail de convite do membro' }).toContain('convidou você');
    const convite = await textoDe((await caixa()).find((m) => m.To[0]?.Address === membro)!.ID);
    expect(convite.HTML).toContain('Aceitar convite');
    const link = convite.Text.match(/https:\/\/\S+\/portal\/convite\.html#convite=[\w-]+/)?.[0] ?? '';
    expect(link, 'link do convite no texto do e-mail').not.toBe('');

    // A pessoa convidada abre o link, escolhe a senha e entra no portal.
    const url = new URL(link);
    await app.open(`${url.pathname}${url.hash}`);
    await expect(screen.getByRole('heading', { level: 1 })).toContainText('Entre na equipe de');
    const senha = `Convidada-${sufixo}-9x!`;
    await screen.getByLabel('Crie a sua senha').fill(senha);
    await screen.getByLabel('Repita a senha').fill(senha);
    await screen.getByRole('button', 'Aceitar convite e entrar').tap();
    await expect.poll(() => browser.evaluate(() => location.pathname), { timeout: 15_000, message: 'portal depois do aceite' }).toBe('/portal/');
    await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeVisible();
  });
});
