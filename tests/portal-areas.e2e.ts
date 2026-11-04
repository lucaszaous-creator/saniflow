import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFile } from 'node:fs/promises';
import { convidarPelaTela } from './apoio/convite.ts';

// Por dentro do portal: em cada área, a ação principal de escrita com a
// conta local (sessão `rt`, avaliação ativa). Cada teste abre a área pela
// rota, preenche o diálogo como a pessoa faria e confere o registro na tela.

// Os dois alvos dividem um servidor: cada registro leva o alvo no nome para
// não colidir com o do outro (e-mail de membro repetido, por exemplo, é 409).
const alvo = async (browser: { evaluate<T>(fn: () => T): Promise<T> }) =>
  (await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular';

const hoje = new Date().toISOString().slice(0, 10);
const daqui = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);

// Com várias unidades na mesma rodada, o equipamento vai para a unidade de
// teste, escolhida pelo nome (o rótulo traz também a cidade).
async function escolherUnidadeDeTeste(browser: any, dialogo: any) {
  const rotulo = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] select[name="unit"] option')]
    .map((o) => o.textContent?.trim() ?? '').find((t) => t.startsWith('Cozinha local de teste')) ?? '');
  if (rotulo) await dialogo.getByRole('combobox', 'Unidade').selectOption(rotulo);
}

describe('portal por dentro', { tags: ['portal', 'areas'], session: 'rt' }, () => {
  test('Rotinas: inicia um check-in', async ({ app, screen }) => {
    await app.open('/portal/#routines');
    await screen.getByRole('button', 'Novo check-in').tap();
    const dialogo = screen.getByRole('dialog', 'Registrar início de check-in');
    // O check-in oferece os modelos vigentes; o do sistema (RDC 216) vem primeiro.
    await expect(dialogo.getByRole('combobox', 'Modelo de visita')).toHaveValue('roteiro-rdc216');
    await dialogo.getByRole('button', 'Iniciar check-in').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('status').filter({ hasText: 'check-in' }).first()).toBeVisible();
  });

  test('Agenda: salva um compromisso', async ({ app, screen }) => {
    await app.open('/portal/#agenda');
    await screen.getByRole('button', 'Novo compromisso').tap();
    const dialogo = screen.getByRole('dialog', 'Adicionar compromisso');
    await dialogo.getByRole('textbox', 'Descrição').fill('Visita técnica de rotina');
    await dialogo.getByRole('textbox', 'Data').fill(daqui(2));
    await dialogo.getByRole('textbox', 'Horário').fill('09:30');
    await dialogo.getByRole('button', 'Salvar compromisso').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('main').getByText('Visita técnica de rotina').first()).toBeVisible();
    // A linha mostra a duração, não o identificador interno do registro.
    const linha = screen.getByRole('row').filter({ hasText: 'Visita técnica de rotina' }).first();
    await expect(linha).toContainText('90 minutos');
    await expect(linha).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  test('Temperaturas: cadastra equipamento e registra leitura fora da faixa', async ({ app, screen, browser }) => {
    await app.open('/portal/#temperatures');
    const nome = `Geladeira de laticínios ${await alvo(browser)}`;
    await screen.getByRole('button', 'Cadastrar equipamento').tap();
    const equipamento = screen.getByRole('dialog', 'Cadastrar equipamento');
    await escolherUnidadeDeTeste(browser, equipamento);
    await equipamento.getByRole('textbox', 'Nome').fill(nome);
    await equipamento.getByRole('spinbutton', 'Mínimo (°C)').fill('0');
    await equipamento.getByRole('spinbutton', 'Máximo (°C)').fill('5');
    await equipamento.getByRole('checkbox', 'Manhã').check();
    await equipamento.getByRole('button', 'Salvar equipamento').tap();
    await expect(equipamento).toBeHidden();

    await screen.getByRole('button', 'Nova medição').tap();
    const leitura = screen.getByRole('dialog', 'Registrar medição');
    await leitura.getByRole('combobox', 'Equipamento').selectOption(`${nome} · 0 a 5 °C · Cozinha local de teste`);
    await leitura.getByRole('spinbutton', 'Temperatura (°C)').fill('7.8');
    await leitura.getByRole('button', 'Salvar medição').tap();
    await expect(leitura).toBeHidden();
    const linha = screen.getByRole('row').filter({ hasText: nome }).filter({ hasText: '7,8' });
    await expect(linha.first()).toBeVisible();
    await expect(linha.first()).toContainText(/fora|acompanhar/i);
  });

  test('Validades: registra um lote de produção', async ({ app, screen }) => {
    await app.open('/portal/#lots');
    await screen.getByRole('button', 'Novo lote').tap();
    const dialogo = screen.getByRole('dialog', 'Registrar lote de produção');
    await dialogo.getByRole('textbox', 'Data de preparo').fill(hoje);
    await dialogo.getByRole('textbox', 'Validade').fill(daqui(3));
    await dialogo.getByRole('button', 'Salvar lote').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('table').getByRole('row').nth(1)).toBeVisible();
  });

  test('Documentos: cadastra um POP', async ({ app, screen }) => {
    await app.open('/portal/#documents');
    await screen.getByRole('button', 'Cadastrar documento').tap();
    const dialogo = screen.getByRole('dialog', 'Cadastrar documento');
    await dialogo.getByRole('textbox', 'Título').fill('POP de higienização de hortifruti');
    await dialogo.getByRole('textbox', 'Data de emissão').fill(hoje);
    await dialogo.getByRole('button', 'Salvar documento').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('main').getByText('POP de higienização de hortifruti').first()).toBeVisible();
  });

  test('Unidades: no plano Rede, adiciona uma unidade', async ({ app, screen, browser }) => {
    // O Essencial permite uma unidade, que a conta já tem; o Rede permite 20.
    await app.open('/portal/index.html?plano=rede#units');
    const plano = screen.getByRole('dialog');
    const confirmar = plano.getByRole('button', 'Confirmar troca simulada');
    if (await confirmar.isVisible()) {
      await plano.getByRole('checkbox', { name: /ativação é simulada/ }).check();
      await confirmar.tap();
      await expect(plano).toContainText('Nenhuma cobrança');
    }
    await plano.getByRole('button', 'Fechar').first().tap();
    const nome = `Padaria Sul ${await alvo(browser)}`;
    await screen.getByRole('button', 'Nova unidade').tap();
    const dialogo = screen.getByRole('dialog', 'Adicionar unidade à organização');
    await dialogo.getByRole('textbox', 'Nome da unidade').fill(nome);
    await dialogo.getByRole('textbox', 'Município').fill('Campinas');
    await dialogo.getByRole('combobox', 'UF').selectOption('SP');
    await dialogo.getByRole('button', 'Salvar unidade').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('main').getByText(nome).first()).toBeVisible();
  });

  test('Fichas técnicas: cadastra um produto', async ({ app, screen }) => {
    await app.open('/portal/#products');
    await screen.getByRole('button', 'Novo produto').tap();
    const dialogo = screen.getByRole('dialog', 'Novo produto');
    await dialogo.getByRole('textbox', 'Nome do produto').fill('Molho de tomate da casa');
    await dialogo.getByRole('textbox', 'Ou uma categoria nova').fill('Molhos');
    await dialogo.getByRole('button', 'Salvar produto').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('main').getByText('Molho de tomate da casa').first()).toBeVisible();
  });

  test('Equipe: convida uma pessoa, o convite aparece em pendentes e é cancelado', async ({ app, screen, browser }) => {
    await app.open('/portal/#team');
    const quem = await alvo(browser);
    const nome = `Carlos Mota ${quem} ${Date.now() % 10000}`;
    await convidarPelaTela(screen, { nome, email: `carlos.mota.${quem}.${Date.now()}@example.invalid` });
    const convite = screen.getByRole('region', 'Convites pendentes').getByRole('listitem').filter({ hasText: nome });
    await expect(convite).toContainText('Aguardando aceite');
    // O convite pendente ocupa vaga do plano: cancela para não somar na suíte.
    await convite.getByRole('button', `Cancelar convite de ${nome}`).tap();
    const confirmar = screen.getByRole('dialog', 'Cancelar convite');
    await confirmar.getByRole('button', 'Cancelar convite').tap();
    await expect(confirmar).toBeHidden();
    await expect(convite).toHaveCount(0);
  });

  test('Relatórios: exporta o resumo em CSV', async ({ app, screen, browser }) => {
    await app.open('/portal/#reports');
    const arquivo = await browser.waitForDownload(() => screen.getByRole('button', 'Exportar resumo CSV').tap());
    const csv = await readFile(arquivo.absolutePath, 'utf8');
    expect(csv.split('\n').length).toBeGreaterThan(1);
  });
});
