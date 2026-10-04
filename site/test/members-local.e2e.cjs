const {chromium,expect}=require('playwright/test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{})});
  const base=process.env.SANIFLOW_LOCAL_URL||'http://localhost:4173';
  const output=path.resolve('tmp/localhost/members-web-e2e');await fs.mkdir(output,{recursive:true});
  const admin=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  admin.on('pageerror',error=>errors.push(error.message));
  const created=[];
  const suffix=Date.now().toString(36);
  const password='MembroLocalTeste123!';
  try{
    await admin.goto(base);
    assert.equal(await admin.locator('.site-header').evaluate(el=>getComputedStyle(el).position),'sticky');
    await admin.screenshot({path:path.join(output,'landing-desktop.png')});
    await admin.screenshot({path:path.join(output,'landing-full.png'),fullPage:true});
    await admin.getByRole('tab',{name:'Temperaturas',exact:true}).click();
    await expect(admin.locator('#preview-panel')).toContainText('Geladeira de preparo');
    await admin.setViewportSize({width:390,height:844});
    await admin.screenshot({path:path.join(output,'landing-mobile.png')});
    assert.equal(await admin.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await admin.getByRole('button',{name:'Abrir menu',exact:true}).click();
    await expect(admin.locator('#mobile-nav')).toBeVisible();
    await admin.locator('#mobile-nav a[href="#planos"]').click();
    await expect(admin.locator('#mobile-nav')).not.toBeVisible();
    await admin.setViewportSize({width:1440,height:1000});
    await admin.goto(`${base}/portal/`);
    await admin.getByRole('button',{name:'Preencher conta de teste local'}).click();
    await admin.getByRole('button',{name:'Entrar na minha conta'}).click();
    await expect(admin.locator('#portal-screen')).toBeVisible();
    await admin.locator('[data-view="team"]').first().click();
    await expect(admin.getByRole('button',{name:'Cadastrar membro',exact:true})).toBeVisible();
    let memberState=await admin.evaluate(async()=>await(await fetch('/v1/portal/membros',{credentials:'include'})).json());
    // Release only accounts left by this test's own previous interrupted runs.
    for(const previous of memberState.membros.filter(item=>item.ativo&&item.email.startsWith('equipe.')&&item.email.endsWith('@example.invalid')&&item.nome.startsWith('Equipe teste '))){
      const previousCard=admin.locator('.member-card',{hasText:previous.email});
      await previousCard.getByRole('button',{name:'Desativar acesso',exact:true}).click();await admin.locator('[data-member-toggle-confirm]').click();
      await expect(admin.getByRole('dialog')).not.toBeVisible();await expect(previousCard).toContainText('Inativo');
    }
    memberState=await admin.evaluate(async()=>await(await fetch('/v1/portal/membros',{credentials:'include'})).json());
    const subscription=await admin.evaluate(async()=>await(await fetch('/v1/portal/assinatura',{credentials:'include'})).json());
    if(memberState.uso.unidades===1&&memberState.uso.membros<=3){
      await admin.locator('[data-action="billing"]').first().click();
      if(subscription.assinatura.plano!=='essencial'){
        await admin.locator('[data-billing-select="essencial"]').click();
        await admin.locator('[data-billing-consent]').check();await admin.locator('[data-billing-confirm]').click();
        await expect(admin.locator('.billing-summary')).toContainText('Essencial');
      }
      await admin.locator('[data-action="close-dialog"]').click();
      await admin.locator('[data-action="members:reload"]').click();
      await expect(admin.locator('.team-summary')).toContainText('/ 3');
    }
    memberState=await admin.evaluate(async()=>await(await fetch('/v1/portal/membros',{credentials:'include'})).json());
    const room=memberState.limites.membros-memberState.uso.membros;
    assert.ok(room>=1,'Test needs at least one available member slot; use a fresh fixture or deactivate test members');
    const amount=Math.min(room,2);
    for(let index=0;index<amount;index++){
      const name=`Equipe teste ${suffix} ${index}`,email=`equipe.${suffix}.${index}@example.invalid`;
      await admin.getByRole('button',{name:'Cadastrar membro',exact:true}).click();
      await admin.locator('[data-member-form] input[name="nome"]').fill(name);await admin.locator('[data-member-form] input[name="email"]').fill(email);await admin.locator('[data-member-form] input[name="senha"]').fill(password);
      await admin.locator('[data-member-enabled]').first().check();
      if(index===0){await admin.setViewportSize({width:390,height:844});await admin.screenshot({path:path.join(output,'cadastro-membro-mobile.png'),fullPage:true});await admin.setViewportSize({width:1440,height:1000});}
      await admin.getByRole('button',{name:'Criar login local',exact:true}).click();
      await expect(admin.getByRole('dialog')).not.toBeVisible();
      await expect(admin.locator('.member-card',{hasText:email})).toBeVisible();created.push({name,email});
    }
    await expect(admin.locator('#toast-region')).toBeEmpty({timeout:8000});await admin.screenshot({path:path.join(output,'equipe-desktop.png'),fullPage:true});
    if(room<=2){
      await admin.getByRole('button',{name:'Cadastrar membro',exact:true}).click();
      await expect(admin.locator('#toast-region')).toContainText('limite de membros');
      await expect(admin.getByRole('dialog')).not.toBeVisible();
    }
    const first=created[0],card=admin.locator('.member-card',{hasText:first.email});
    await card.getByRole('button',{name:'Editar membro',exact:true}).click();
    await admin.locator('[data-member-form] input[name="nome"]').fill(`${first.name} atualizado`);
    await admin.getByRole('button',{name:'Salvar alterações',exact:true}).click();
    await expect(admin.getByRole('dialog')).not.toBeVisible();
    await expect(card).toContainText('atualizado');
    const member=await browser.newPage({viewport:{width:390,height:844}});member.on('pageerror',error=>errors.push(error.message));
    await member.goto(`${base}/portal/`);await member.locator('#login-email').fill(first.email);await member.locator('#login-password').fill(password);await member.getByRole('button',{name:'Entrar na minha conta'}).click();
    await expect(member.locator('#portal-screen')).toBeVisible();
    await expect(member.locator('[data-action="billing"]')).not.toBeVisible();
    await expect(member.locator('[data-view="team"]')).not.toBeVisible();
    await member.locator('[data-view="temperatures"]').first().evaluate(el=>el.click());
    await expect(member.locator('#current-area')).toContainText('Temperaturas');
    await member.screenshot({path:path.join(output,'membro-mobile.png'),fullPage:true});
    await card.getByRole('button',{name:'Desativar acesso',exact:true}).click();await admin.locator('[data-member-toggle-confirm]').click();
    await expect(admin.getByRole('dialog')).not.toBeVisible();await expect(card).toContainText('Inativo');
    await member.reload();await expect(member.locator('#login-screen')).toBeVisible();
    await card.getByRole('button',{name:'Reativar membro',exact:true}).click();await admin.locator('[data-member-toggle-confirm]').click();
    await expect(admin.getByRole('dialog')).not.toBeVisible();await expect(card).toContainText('Ativo');
    await admin.setViewportSize({width:390,height:844});
    await expect(admin.locator('#toast-region')).toBeEmpty({timeout:8000});await expect.poll(()=>admin.locator('.sidebar').evaluate(element=>element.getBoundingClientRect().right)).toBeLessThanOrEqual(0);await admin.screenshot({path:path.join(output,'equipe-mobile.png'),fullPage:true});
    assert.equal(await admin.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({ok:true,scenarios:['landing desktop/mobile','preview tabs','mobile menu','admin login','visible team registration','member creation','quota UI when full','member edit','individual member login','profile scope','disable/revoke','reactivate','mobile team layout'],quotaReached:room<=2,createdMembers:created.length,screenshots:output}));
  }catch(error){await admin.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});console.error('UI:',await admin.locator('[data-member-error],#login-error').allTextContents());throw error;}
  finally{
    // Leave fictitious test accounts inactive to release plan capacity.
    for(const item of created){try{const card=admin.locator('.member-card',{hasText:item.email});const button=card.getByRole('button',{name:'Desativar acesso',exact:true});if(await button.count()){await button.click({timeout:5000});await admin.locator('[data-member-toggle-confirm]').click({timeout:5000});await expect(admin.getByRole('dialog')).not.toBeVisible();}}catch{}}
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
