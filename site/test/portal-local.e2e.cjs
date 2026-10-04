// Run against the localhost server: NODE_PATH must resolve Playwright.
// Uses only fictitious data; subscription and measurements persist locally.
const {chromium,expect}=require('playwright/test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');

(async()=>{
  const executablePath=process.env.CHROME_BIN;
  const browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
  const base=process.env.SANIFLOW_LOCAL_URL||'http://localhost:4173';
  const output=path.resolve(process.env.SANIFLOW_E2E_OUTPUT||'tmp/localhost/web-e2e');
  await fs.mkdir(output,{recursive:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const failures=[];
  page.on('pageerror',error=>failures.push(error.message));
  page.on('response',response=>{if(response.status()>=400&&response.url().includes('/v1/'))console.error(`API ${response.status()} ${new URL(response.url()).pathname}`);});
  try {
    await page.goto(`${base}/#planos`);
    await expect(page.locator('.pricing-card')).toHaveCount(3);
    await expect(page.locator('[data-view="labels"],[data-screen="label"],#print-label')).toHaveCount(0);
    await page.locator('a[href="portal/index.html?plano=essencial"]').click();
    await page.getByRole('button',{name:'Preencher conta de teste local'}).click();
    await page.getByRole('button',{name:'Entrar na minha conta'}).click();
    await expect(page.locator('#portal-screen')).toBeVisible();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('[data-billing-content]')).toContainText('SIMULAÇÃO LOCAL');
    // Landing selection opens a review but requires explicit consent.
    await expect(page.locator('[data-billing-confirm]')).toBeDisabled();
    await page.locator('[data-billing-consent]').check();
    await page.locator('[data-billing-confirm]').click();
    await expect(page.locator('[data-billing-notice]')).toContainText('Nenhuma cobrança');
    await expect(page.locator('.billing-summary')).toContainText('Essencial');
    await page.locator('[data-billing-select="profissional"]').click();
    await page.locator('[data-billing-consent]').check();
    await page.locator('[data-billing-confirm]').click();
    await expect(page.locator('.billing-summary')).toContainText('Profissional');
    await page.locator('[data-billing-cancel]').click();
    await page.locator('[data-billing-cancel-confirm]').click();
    await expect(page.locator('.billing-summary')).toContainText('cancelamento agendado');
    await page.locator('[data-billing-resume]').click();
    await expect(page.locator('.billing-summary')).not.toContainText('cancelamento agendado');
    await page.screenshot({path:path.join(output,'assinatura-desktop.png'),fullPage:true});
    await page.locator('[data-action="close-dialog"]').click();
    await page.reload();
    await expect(page.locator('#portal-screen')).toBeVisible();
    // The plan query intentionally persists through reload; close its review.
    if(await page.getByRole('dialog').isVisible())await page.locator('[data-action="close-dialog"]').click();
    await page.locator('[data-action="billing"]').click();
    await expect(page.locator('.billing-summary')).toContainText('Profissional');
    await page.locator('[data-action="close-dialog"]').click();
    await page.locator('[data-view="temperatures"]', {hasText:'Temperaturas'}).first().click();
    await page.locator('[data-action="new-temperature"]').click();
    await page.locator('input[name="value"]').fill('3.5');
    await page.getByRole('dialog').getByRole('button',{name:'Salvar medição',exact:true}).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(page.locator('#view-root')).toContainText('3,5');
    await page.reload();
    if(await page.getByRole('dialog').isVisible())await page.locator('[data-action="close-dialog"]').click();
    await page.locator('[data-view="temperatures"]').first().click();
    await expect(page.locator('#view-root')).toContainText('3,5');
    await page.locator('[data-view="lots"]').first().click();
    await page.getByRole('button',{name:'Novo lote',exact:true}).click();
    await page.locator('input[name="quantity"]').fill('1');
    await page.getByRole('dialog').getByRole('button',{name:'Salvar lote',exact:true}).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(page.locator('#view-root')).toContainText('Arroz cozido');
    await expect(page.locator('[data-action="print-label"],[data-view="labels"]')).toHaveCount(0);
    await page.screenshot({path:path.join(output,'lotes-desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await page.locator('[data-action="billing"]').evaluate(button=>button.click());
    await expect(page.locator('.billing-summary')).toContainText('Profissional');
    await page.screenshot({path:path.join(output,'assinatura-mobile.png'),fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,'Mobile must not overflow horizontally');
    assert.deepEqual(failures,[],'No runtime page errors');
    console.log(JSON.stringify({ok:true,scenarios:['landing selection','login cookie','review consent','activate simulated','switch plan','cancel/resume','reload persistence','temperature create/read/persist','lot creation without printing','mobile layout'],screenshots:output}));
  } catch(error) {
    await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});
    console.error('UI:',await page.locator('#login-error,[data-billing-error]').allTextContents());
    throw error;
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
