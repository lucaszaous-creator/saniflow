import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

// Link universal do iOS: o domínio do portal publica o
// apple-app-site-association, e o QR da etiqueta (/l/<lote>) abre o rastreio no
// app de quem tem o Bopra instalado. O teste confere o JSON que o Caddy monta a
// partir do APPLE_APP_ID da instalação (compose.teste.yaml).
describe('link universal do iOS (instalação real)', { tags: ['infra'] }, () => {
  test('o portal publica o apple-app-site-association com o app e o caminho do QR', async ({ app, browser }) => {
    await app.open('https://app.bopra.localhost/portal/');
    const resposta = await browser.evaluate(async () => {
      const r = await fetch('/.well-known/apple-app-site-association', { redirect: 'manual' });
      return { status: r.status, tipo: r.headers.get('content-type') ?? '', corpo: await r.text() };
    });
    expect(resposta.status).toBe(200);
    expect(resposta.tipo).toContain('application/json');
    const aasa = JSON.parse(resposta.corpo);
    expect(aasa.applinks.details[0].appIDs).toEqual(['TESTE12345.br.com.bopra']);
    expect(aasa.applinks.details[0].components[0]['/']).toBe('/l/*');
  });
});
