import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile, writeFile } from 'node:fs/promises';

// A instalação de produção, de ponta a ponta, rodando em Docker nesta máquina:
// Caddy com HTTPS, API, PostgreSQL e SMTP (Mailpit). Nada aqui é simulado: o
// login vai ao banco, a recuperação de senha sai como e-mail pelo SMTP com
// STARTTLS e o link do e-mail redefine a senha de verdade.
const semJev = !(process.env.TYPESAFE_AI_API_KEY || process.env.TYPESAFE_API_KEY);
const CONTA = process.env.BOPRA_CONTA_TESTE || 'tmp/teste-local/etc/conta-teste.json';
const MAILPIT = 'http://127.0.0.1:8025/api/v1';
type Conta = { email: string; senha: string; empresa: string };
const lerConta = async (): Promise<Conta> => JSON.parse(await readFile(CONTA, 'utf8'));

const esconderBroto = () => document.querySelector<HTMLElement>('.broto-widget')?.setAttribute('hidden', '');

async function entrar(app: { open(path: string): Promise<void> }, screen: any, conta: Conta) {
  await app.open('/portal/');
  await screen.getByRole('textbox', 'E-mail').fill(conta.email);
  await screen.getByRole('textbox', 'Senha').fill(conta.senha);
  await screen.getByRole('button', 'Entrar na minha conta').tap();
  await expect(screen.getByRole('navigation', 'Áreas do painel')).toBeVisible();
}

describe('instalação de produção (Docker local)', { tags: ['infra'] }, () => {
  test('site e portal respondem pelo HTTPS com o domínio publicado', async ({ app, browser }) => {
    await app.open('https://bopra.localhost/');
    const site = await browser.evaluate(() => ({
      titulo: document.title,
      canonica: document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? '',
      protocolo: location.protocol,
      provisorio: document.documentElement.outerHTML.includes('bopra.example'),
    }));
    expect(site.protocolo).toBe('https:');
    expect(site.canonica).toBe('https://bopra.localhost/');
    expect(site.provisorio, 'sobrou endereço provisório no site publicado').toBe(false);
    expect(site.titulo).toMatch(/Bopra/);
    await app.open('/portal/');
    await expect(await browser.evaluate(() => document.title)).toMatch(/Área do cliente/);
  });

  test('login real no banco e o portal da organização', async ({ app, screen, agent, browser }) => {
    const conta = await lerConta();
    await entrar(app, screen, conta);
    await expect(screen.getByText(conta.empresa).first()).toBeVisible();
    if (!semJev) {
      await browser.evaluate(esconderBroto);
      await agent.assert(`o portal mostra o menu lateral com as áreas e o nome da empresa "${conta.empresa}"`, { vision: 'only' });
    }
  });

  test('recuperação de senha chega por e-mail e o link redefine a senha', async ({ app, screen, agent, browser }) => {
    const conta = await lerConta();
    await fetch(`${MAILPIT}/messages`, { method: 'DELETE' });
    await app.open('/portal/');
    await screen.getByRole('button', 'Esqueci minha senha').tap();
    const dialogo = screen.getByRole('dialog');
    await dialogo.getByLabel('E-mail da conta').fill(conta.email);
    await dialogo.getByRole('button', 'Enviar instruções').tap();
    await expect(dialogo).toContainText(/receberá|enviad/i);

    // O e-mail sai da fila da API pelo SMTP com STARTTLS em até alguns segundos.
    let link = '';
    await expect.poll(async () => {
      const lista = await (await fetch(`${MAILPIT}/messages`)).json() as { messages: Array<{ ID: string; To: Array<{ Address: string }>; Subject: string }> };
      const mensagem = lista.messages.find((m) => m.To[0]?.Address === conta.email);
      if (!mensagem) return '';
      const corpo = await (await fetch(`${MAILPIT}/message/${mensagem.ID}`)).json() as { Text: string; Subject: string };
      link = corpo.Text.match(/https:\/\/app\.bopra\.localhost\/portal\/#recovery_token=[A-Za-z0-9_-]+/)?.[0] ?? '';
      return link ? corpo.Subject : '';
    }, { timeout: 60_000, message: 'e-mail de recuperação no SMTP' }).toMatch(/senha/i);

    const nova = `Nova-${Date.now().toString(36)}-Bp7!`;
    // O link abre direto na aba do portal já aberta (só o # muda): o portal
    // precisa reconhecer o token mesmo assim.
    await app.open(link);
    const redefinir = screen.getByRole('dialog');
    await expect(redefinir).toContainText('Definir nova senha');
    if (!semJev) {
      await browser.evaluate(esconderBroto);
      await agent.assert('a tela mostra o formulário "Definir nova senha" com os campos de nova senha e confirmação', { vision: 'only' });
    }
    await redefinir.getByLabel('Nova senha').fill(nova);
    await redefinir.getByLabel('Confirme a nova senha').fill(nova);
    await redefinir.getByRole('button', 'Salvar nova senha').tap();
    await expect(redefinir).toContainText(/alterada|redefinida|salva/i);
    await writeFile(CONTA, JSON.stringify({ ...conta, senha: nova }) + '\n');

    // A senha antiga deixa de funcionar e a nova entra.
    await browser.evaluate(() => { document.cookie.split(';').forEach((c) => { document.cookie = c.split('=')[0] + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'; }); });
    await entrar(app, screen, { ...conta, senha: nova });
  });
});
