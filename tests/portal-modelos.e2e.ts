import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Modelos de visita (docs/contrato-modelos-de-visita.md), do jeito que a RT usa:
// cria um modelo com item numérico, publica, usa no check-in, responde o item
// com um valor fora da faixa, duplica a RDC 216 como rascunho e arquiva o
// modelo, que some do check-in. Tudo por nome de campo e papel, sem o Jev.

// Os dois alvos dividem um servidor: o nome de cada modelo leva o alvo.
const alvo = async (browser: { evaluate<T>(fn: () => T): Promise<T> }) =>
  (await browser.evaluate(() => window.innerWidth)) > 900 ? 'desktop' : 'celular';

async function abrirChecklists(app: any, screen: any) {
  await app.open(`/portal/?r=${Date.now()}#documents`);
  // No celular o menu também fica em main: o filtro é o último botão com esse nome.
  await screen.getByRole('main').getByRole('button', 'Checklists').last().tap();
  await expect(screen.getByRole('main').getByRole('heading', 'Modelos de visita')).toBeVisible();
}

describe('modelos de visita no portal', { tags: ['portal', 'modelos'], session: 'rt' }, () => {
  test('cria, publica, usa no check-in, responde item numérico, duplica e arquiva', async ({ app, screen, browser }) => {
    await abrirChecklists(app, screen);
    const nome = `Câmaras frias ${await alvo(browser)} ${Date.now() % 100000}`;
    await expect(screen.getByRole('main').getByText('Boas práticas · RDC 216/2004').first()).toBeVisible();

    // Novo modelo: um item numérico (0 a 5 °C) e um item de texto, publicado ao salvar.
    await screen.getByRole('button', 'Novo modelo').tap();
    const editor = screen.getByRole('dialog', 'Novo modelo de visita');
    await editor.getByRole('textbox', 'Nome do modelo').fill(nome);
    await editor.getByRole('combobox', 'Ao salvar').selectOption('Publicar agora');
    const primeiro = editor.getByRole('group', 'Item 1');
    await primeiro.getByRole('combobox', 'Bloco').fill('Armazenamento');
    await primeiro.getByRole('textbox', 'Título').fill('Temperatura da câmara');
    await primeiro.getByRole('textbox', 'Texto do item').fill('A câmara fria opera entre 0 e 5 °C.');
    await primeiro.getByRole('combobox', 'Tipo de resposta').selectOption('Número com faixa');
    await primeiro.getByRole('textbox', 'Mínimo').fill('0');
    await primeiro.getByRole('textbox', 'Máximo').fill('5');
    await primeiro.getByRole('textbox', 'Unidade de medida').fill('°C');
    await editor.getByRole('button', 'Adicionar item').tap();
    const segundo = editor.getByRole('group', 'Item 2');
    await segundo.getByRole('textbox', 'Título').fill('Condição da vedação');
    await segundo.getByRole('textbox', 'Texto do item').fill('Descreva a vedação da porta.');
    await segundo.getByRole('combobox', 'Tipo de resposta').selectOption('Texto');
    await editor.getByRole('button', 'Salvar modelo').tap();
    await expect(editor).toBeHidden();
    const cartao = screen.getByRole('main').getByRole('article').filter({ hasText: nome }).first();
    await expect(cartao).toContainText('Publicado · vigente');
    await expect(cartao).toContainText('2 itens em 1 bloco');

    // Check-in com o modelo novo; a RDC 216 continua sendo a primeira opção.
    await app.open(`/portal/?r=${Date.now()}#routines`);
    await screen.getByRole('button', 'Novo check-in').tap();
    const checkin = screen.getByRole('dialog', 'Registrar início de check-in');
    await expect(checkin.getByRole('combobox', 'Modelo de visita')).toHaveValue('roteiro-rdc216');
    await checkin.getByRole('combobox', 'Modelo de visita').selectOption(`${nome} · v. 1`);
    await checkin.getByRole('button', 'Iniciar check-in').tap();
    await expect(checkin).toBeHidden();
    const linha = screen.getByRole('row').filter({ hasText: nome }).first();
    await linha.getByRole('button', 'Abrir visita →').tap();
    const visita = screen.getByRole('dialog', nome);
    await expect(visita).toContainText('2 itens pendentes');

    // Item numérico: 9 °C fica fora de 0 a 5 e vira não conforme pelo valor.
    await visita.getByRole('button', 'Preencher ou corrigir item').tap();
    const item = screen.getByRole('dialog', 'Responder item do checklist');
    await expect(item).toContainText('Temperatura da câmara');
    await item.getByRole('textbox', 'Valor medido (°C)').fill('9');
    await item.getByRole('button', 'Salvar resposta').tap();
    await expect(item).toBeHidden();
    await app.open(`/portal/?r=${Date.now()}#routines`);
    await screen.getByRole('row').filter({ hasText: nome }).first().getByRole('button', 'Ver respostas →').tap();
    const respondida = screen.getByRole('dialog', nome);
    await expect(respondida).toContainText('Não conforme');
    await expect(respondida).toContainText('Valor medido: 9');
    await expect(respondida).toContainText('1 item pendente');
    await respondida.getByRole('button', 'Fechar').first().tap();

    // Duplicar a RDC 216: a cópia nasce como rascunho, com os 48 itens.
    // O cartão do sistema pelo título e pelo selo juntos: o texto "Modelo do
    // sistema" sozinho não identifica o cartão quando a suíte inteira já criou
    // cópias e versões no mesmo servidor.
    await abrirChecklists(app, screen);
    const sistema = screen.getByRole('main').getByRole('article')
      .filter({ hasText: 'Boas práticas · RDC 216/2004' }).filter({ hasText: 'Modelo do sistema' }).first();
    await sistema.scrollIntoView();
    await sistema.getByRole('button', 'Duplicar').tap();
    const copia = screen.getByRole('dialog', 'Duplicar modelo de visita');
    await expect(copia.getByRole('group', 'Item 48')).toBeAttached();
    const nomeDaCopia = `RDC 216 adaptada ${await alvo(browser)} ${Date.now() % 100000}`;
    await copia.getByRole('textbox', 'Nome do modelo').fill(nomeDaCopia);
    await copia.getByRole('button', 'Salvar modelo').tap();
    // A janela só fecha depois de o servidor gravar a cópia (48 itens), de o
    // portal recarregar o snapshot inteiro e redesenhar a área com a janela de
    // 2.400 nós ainda aberta. Numa rodada local completa, com o estado de todas
    // as suítes no mesmo servidor, essa cadeia passa dos 5 s da asserção padrão.
    // Espera-se o conteúdo de verdade, o cartão da cópia na lista, e só então a
    // janela fechada.
    const rascunho = screen.getByRole('main').getByRole('article').filter({ hasText: nomeDaCopia }).first();
    await expect(rascunho).toContainText('Rascunho', { timeout: 30_000 });
    await expect(copia).toBeHidden();
    await expect(rascunho).toContainText('48 itens em 12 blocos');

    // Arquivar: o modelo some do check-in.
    await screen.getByRole('main').getByRole('article').filter({ hasText: nome }).first().getByRole('button', 'Arquivar').tap();
    await expect(screen.getByRole('main').getByRole('article').filter({ hasText: nome }).first()).toContainText('Arquivado');
    await app.open(`/portal/?r=${Date.now()}#routines`);
    await screen.getByRole('button', 'Novo check-in').tap();
    const outro = screen.getByRole('dialog', 'Registrar início de check-in');
    const opcoes = await browser.evaluate(() => [...document.querySelectorAll('dialog[open] select[name="routine"] option')].map((o) => o.textContent ?? ''));
    expect(opcoes.some((texto: string) => texto.startsWith(nome))).toBe(false);
    expect(opcoes.some((texto: string) => texto.startsWith(nomeDaCopia))).toBe(false);
    await outro.getByRole('button', 'Cancelar').tap();
  });
});
