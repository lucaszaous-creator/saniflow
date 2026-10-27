import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

const AREAS = [
  'Visão geral', 'Rotinas e check-ins', 'Não conformidades', 'Plano de ação', 'Agenda', 'Relatórios',
  'Validades e lotes', 'Temperaturas', 'Documentos e POPs', 'Unidades', 'Fichas técnicas', 'Equipe e membros',
];

describe('portal com conta', { tags: ['portal'], session: 'rt' }, () => {
  test('o Painel do dia abre com as seções da proposta', async ({ app, screen }) => {
    await app.open('/portal/#dashboard');
    await expect(screen.getByRole('heading', 'Pendências')).toBeVisible();
    await expect(screen.getByRole('heading', 'Leituras recentes')).toBeVisible();
    await expect(screen.getByRole('heading', 'Situação por unidade')).toBeVisible();
  });

  test('cada área do menu tem nome legível e abre sem rolar para o lado', async ({ app, screen, browser }) => {
    await app.open('/portal/#dashboard');
    const menu = screen.getByRole('navigation', 'Áreas do painel');
    const largura = await browser.evaluate(() => window.innerWidth);
    for (const area of AREAS) {
      if (largura <= 900) await screen.getByRole('button', 'Abrir navegação').tap();
      await menu.getByRole('button', area, { exact: false }).tap();
      await expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
      const sobra = await browser.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(sobra, `a área ${area} rola para o lado`).toBeLessThanOrEqual(0);
    }
  });

  // O aviso de conta conectada ficava a 2 px do seletor de unidade, borda com
  // borda, e os dois pareciam um cartão só.
  test('o aviso da conta não encosta no seletor de unidade', async ({ app, screen, browser }) => {
    await app.open('/portal/#temperatures');
    await expect(screen.getByRole('region', 'Contexto da operação')).toBeVisible();
    const espaco = await browser.evaluate(() => {
      const aviso = document.querySelector('.portal-readonly-note')!.getBoundingClientRect();
      const unidade = document.querySelector('.unit-context')!.getBoundingClientRect();
      return unidade.top - aviso.bottom;
    });
    expect(espaco).toBeGreaterThanOrEqual(8);
  });

  test('os botões do menu não leem os ícones decorativos', async ({ app, screen }) => {
    await app.open('/portal/#dashboard');
    const menu = screen.getByRole('navigation', 'Áreas do painel');
    await expect(menu.getByRole('button', 'Visão geral')).toBeAttached();
    await expect(menu.getByRole('button', 'Temperaturas')).toBeAttached();
  });

  test('uma medição registrada aparece em Temperaturas', async ({ app, screen }) => {
    await app.open('/portal/#temperatures');
    await screen.getByRole('button', 'Nova medição').tap();
    const dialogo = screen.getByRole('dialog');
    await dialogo.getByRole('spinbutton', 'Temperatura (°C)').fill('3.5');
    await dialogo.getByRole('button', 'Salvar medição').tap();
    await expect(dialogo).toBeHidden();
    await expect(screen.getByRole('main').getByText('3,5', { exact: false }).first()).toBeVisible();
  });

  test('trocar de plano pede consentimento e não cobra nada', async ({ app, screen }) => {
    await app.open('/portal/index.html?plano=profissional#dashboard');
    const dialogo = screen.getByRole('dialog');
    await expect(dialogo).toContainText('SIMULAÇÃO LOCAL');
    const confirmar = dialogo.getByRole('button', 'Confirmar troca simulada');
    await expect(confirmar).toBeDisabled();
    await dialogo.getByRole('checkbox', { name: /ativação é simulada/ }).check();
    await confirmar.tap();
    await expect(dialogo).toContainText('Nenhuma cobrança');
    await expect(dialogo).toContainText('Profissional');
  });
});
