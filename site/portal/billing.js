(() => {
  'use strict';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const money = value => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value/100);
  const planPrice = plan => Number.isFinite(plan.precoMensalCentavos) ? `${money(plan.precoMensalCentavos)} / mês` : 'Valor confirmado no checkout';
  const planLimits = plan => Number.isSafeInteger(plan.unidades)&&Number.isSafeInteger(plan.membros) ? `Até ${plan.unidades} ${plan.unidades===1?'unidade':'unidades'} e ${plan.membros} membros` : 'Condições confirmadas no checkout';
  const date = value => {
    const parsed = new Date(typeof value==='number' ? value*1000 : value);
    return value && !Number.isNaN(parsed.getTime()) ? new Intl.DateTimeFormat('pt-BR',{dateStyle:'medium'}).format(parsed) : '—';
  };
  // Prazo da tolerância de 7 dias no aviso: dia e mês ("12/11").
  const dayMonth = seconds => new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit'}).format(new Date(seconds*1000));
  const states = {none:'Sem assinatura',active:'Ativa',trialing:'Em avaliação',expired:'Avaliação encerrada',past_due:'Pagamento pendente',canceled:'Encerrada',unpaid:'Pagamento não concluído',paused:'Pausada',incomplete:'Aguardando pagamento',incomplete_expired:'Pagamento expirado'};
  const safeInvoice = value => {
    try {const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&['invoice.stripe.com','pay.stripe.com','files.stripe.com'].includes(url.hostname) ? url.href : '';}
    catch {return '';}
  };
  // Idempotency-Key: um UUID v4 por pedido de assinatura ou de portal de
  // cobrança. Nasce no clique e é reaproveitado nas novas tentativas desse
  // mesmo pedido (resposta perdida, erro de rede); só um pedido concluído ou
  // outro pedido (outro plano) recebe chave nova.
  const newKey = () => {
    if(globalThis.crypto?.randomUUID)return globalThis.crypto.randomUUID();
    const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&0x0f)|0x40;bytes[8]=(bytes[8]&0x3f)|0x80;
    return [...bytes].map((byte,index)=>`${[4,6,8,10].includes(index)?'-':''}${byte.toString(16).padStart(2,'0')}`).join('');
  };
  const pendingKeys=new Map();
  const keyFor = request => {if(!pendingKeys.has(request))pendingKeys.set(request,newKey());return pendingKeys.get(request);};
  async function open({api,dialog,onUpdated,selectedPlan}) {
    if(dialog.open)dialog.close();
    dialog.classList.add('billing-dialog');
    dialog.innerHTML='<div class="dialog-head"><div><span>EMPRESA · PLANOS E ACESSOS</span><h2 id="dialog-title">Assinatura</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div><div class="dialog-form" data-billing-content><p role="status">Consultando assinatura…</p></div>';
    dialog.addEventListener('close',()=>dialog.classList.remove('billing-dialog'),{once:true});
    dialog.showModal();
    const content=dialog.querySelector('[data-billing-content]');
    let state, invoices, generation=0;
    async function refresh() {
      const current=++generation;
      [state,invoices]=await Promise.all([api.loadSubscription(),api.loadInvoices()]);
      if(!dialog.open||current!==generation)return;
      render();
    }
    function error(reason) {
      const node=content.querySelector('[data-billing-error]');
      if(node){node.textContent=reason?.message||'Não foi possível concluir. Tente novamente.';node.hidden=false;node.focus();}
    }
    async function operate(button,operation,{host,simulation=false,request=''}={}) {
      if(button.disabled)return;
      button.disabled=true;
      content.querySelector('[data-billing-error]').hidden=true;
      try {
        const idempotencyKey=request?keyFor(request):undefined;
        const result=await operation(idempotencyKey);
        if(request)pendingKeys.delete(request);
        if(simulation) {
          if(result.simulado!==true)throw new Error('A API não confirmou a operação simulada. Atualize a assinatura.');
          selectedPlan=null;
          await refresh();
          onUpdated?.();
          const notice=content.querySelector('[data-billing-notice]');
          if(notice)notice.textContent='Operação simulada confirmada e salva no servidor local. Nenhuma cobrança foi feita.';
        } else {
          const url=new URL(result.url);
          if(url.protocol!=='https:'||url.hostname!==host||url.username||url.password)throw new Error('A API não retornou um endereço de pagamento autorizado.');
          location.assign(url.href);
        }
      } catch(reason) {error(reason);button.disabled=false;}
    }
    function review(plan) {
      const local=state.modo==='local';
      const current=state.assinatura?.plano;
      const review=content.querySelector('[data-billing-review]');
      const usage=state.uso||{};
      const exceeds=local&&((usage.unidades||0)>plan.unidades||(usage.membros||0)>plan.membros);
      review.innerHTML=`<h3>Revise ${escape(plan.nome)}</h3><p>${escape(planPrice(plan))} · ${escape(planLimits(plan))}.</p><p>${local ? current ? 'A troca preserva o fim do período de avaliação existente. Não reinicia os 14 dias e depende do uso atual da organização.' : 'Avaliação local de até 14 dias, sem cartão. Se esta organização já utilizou a avaliação, ela não será repetida.' : 'O valor final, os impostos e as condições serão exibidos no checkout seguro da Stripe. A assinatura será confirmada pelo servidor após o pagamento.'}</p>${exceeds?'<p role="alert">O uso atual ultrapassa este plano. Reduza unidades ou membros antes de trocar.</p>':''}<label class="billing-confirm"><input type="checkbox" data-billing-consent ${exceeds?'disabled':''}> ${local ? 'Entendo que esta ativação é simulada, não gera pagamento e vale somente neste ambiente de testes.' : 'Revisei o plano e desejo continuar ao checkout seguro.'}</label><div class="billing-actions"><button type="button" class="button button-primary" data-billing-confirm disabled>${local ? current ? 'Confirmar troca simulada' : 'Ativar avaliação simulada' : 'Continuar ao checkout'}</button><button type="button" class="button button-secondary" data-billing-back>Voltar aos planos</button></div>`;
      review.hidden=false;
      review.querySelector('[data-billing-consent]').addEventListener('change',event=>review.querySelector('[data-billing-confirm]').disabled=!event.target.checked||exceeds);
      review.querySelector('[data-billing-confirm]').addEventListener('click',event=>operate(event.currentTarget,key=>api.startCheckout(plan.id,{idempotencyKey:key}),{simulation:local,host:'checkout.stripe.com',request:`checkout:${plan.id}`}));
      review.querySelector('[data-billing-back]').addEventListener('click',()=>{review.hidden=true;selectedPlan=null;});
      review.scrollIntoView({block:'nearest'});
    }
    function render() {
      // Fora do Brasil a contratação é por proposta: o checkout cobra em reais (api/src/paises.js).
      if(state.assinaturaOnline===false){
        content.innerHTML='<div class="callout" role="status"><b>A assinatura online vale para empresas do Brasil. Fale com a gente para contratar.</b></div><p><a class="button button-primary" href="mailto:contato@bopra.example">Fale com a gente</a></p>';
        return;
      }
      const local=state.modo==='local';
      const raw=state.assinatura||{};
      const subscription={...raw,current_period_end:raw.current_period_end??raw.periodEnd,trial_end:raw.trial_end??(raw.status==='trialing'?raw.periodEnd:null),cancel_at_period_end:raw.cancel_at_period_end??raw.cancelAtPeriodEnd};
      const status=subscription.status||'none';
      const available=new Set((state.planos||[]).map(plan=>typeof plan==='string'?plan:plan.id));
      // Apenas o catálogo vindo da API local autoriza preços/limites na simulação.
      // No billing real, os IDs configurados no servidor definem os planos disponíveis.
      const catalog=local ? (state.catalogo||[]) : [...available].map(id=>({id,nome:(window.SaniflowPlans||[]).find(plan=>plan.id===id)?.nome||id}));
      const current=catalog.find(plan=>plan.id===subscription.plano);
      const canSubscribe=local ? ['none','active','trialing'].includes(status) : (subscription.nativeTrial===true||['none','canceled','incomplete_expired'].includes(status));
      const usage=state.uso||{};
      // Limite do plano em vigor, vindo do servidor (na tolerância, o plano pago).
      const limit=state.limite&&Number.isSafeInteger(state.limite.unidades)&&Number.isSafeInteger(state.limite.membros)?state.limite:current&&Number.isSafeInteger(current.unidades)?current:null;
      const notices=[];
      if(subscription.tolerancia===true&&Number.isSafeInteger(subscription.toleranciaAte))notices.push(`<p class="billing-alert billing-alert-warn" role="status" data-billing-grace><b>Pagamento pendente.</b> Regularize até ${escape(dayMonth(subscription.toleranciaAte))} para não bloquear novos registros.</p>`);
      if(limit&&((usage.unidades||0)>limit.unidades||(usage.membros||0)>limit.membros))notices.push('<p class="billing-alert" role="status" data-billing-over-limit><b>Sua equipe está acima do limite do plano.</b> Ninguém perde o acesso, mas novos membros e unidades ficam bloqueados até caber no plano.</p>');
      content.innerHTML=`<div class="billing-environment ${local?'billing-local':''}" role="status">${local ? 'SIMULAÇÃO LOCAL · Nenhum cartão, pagamento ou serviço comercial será ativado. Login e alterações ficam no servidor localhost.' : state.modo==='test' ? 'STRIPE SANDBOX · Checkout de teste; use somente dados de teste.' : 'A assinatura e os pagamentos são gerenciados pela Stripe.'}</div><div class="billing-summary"><div><span>SITUAÇÃO</span><strong>${escape(states[status]||status)}${subscription.cancel_at_period_end?' · cancelamento agendado':''}</strong></div><div><span>PLANO ATUAL</span><strong>${escape(current?.nome||subscription.plano||'Nenhum')}</strong></div><div><span>${status==='trialing'?'AVALIAÇÃO ATÉ':'PERÍODO ATÉ'}</span><strong>${date(status==='trialing'?subscription.trial_end:subscription.current_period_end)}</strong></div></div>${notices.join('')}${state.uso?`<p data-billing-usage>Uso atual: <b>${escape(usage.unidades||0)} unidades</b> e <b>${escape(usage.membros||0)} membros</b>${limit?` · limite ${escape(limit.unidades)} / ${escape(limit.membros)}`:''}.</p>`:''}<p role="status" data-billing-notice></p><p role="alert" tabindex="-1" data-billing-error hidden></p>${canSubscribe?`<h3>${current?'Trocar de plano':'Escolha seu plano'}</h3><div class="billing-plans">${catalog.map(plan=>`<article class="billing-plan ${plan.id===subscription.plano?'billing-current':''}"><span>${escape(plan.nome)}</span><strong>${escape(planPrice(plan))}</strong><p>${escape(planLimits(plan))}</p>${local?`<p>${plan.diasTeste||14} dias de avaliação por organização</p>`:''}<button type="button" class="button button-secondary" data-billing-select="${escape(plan.id)}" ${plan.id===subscription.plano&&['active','trialing'].includes(status)?'disabled':''}>${plan.id===subscription.plano&&['active','trialing'].includes(status)?'Plano atual':'Revisar plano'}</button></article>`).join('')}</div>${catalog.length?'':'<p>Nenhum plano disponível. Confira a configuração de preços da API.</p>'}<section class="billing-review" data-billing-review hidden></section>`:''}<div class="billing-actions">${local ? ['trialing','active'].includes(status) ? subscription.cancel_at_period_end ? '<button type="button" class="button button-secondary" data-billing-resume>Desfazer cancelamento</button>' : '<button type="button" class="button button-secondary" data-billing-cancel>Cancelar ao fim do período</button>' : '' : '<button type="button" class="button button-secondary" data-billing-portal>Gerenciar assinatura, troca e pagamentos</button>'}</div>${subscription.cancel_at_period_end?`<p>Seu acesso continua até ${date(subscription.current_period_end||subscription.trial_end)}. O cancelamento pode ser desfeito antes do encerramento.</p>`:''}<h3>Faturas recentes</h3>${(invoices.faturas||[]).map(invoice=>{const href=safeInvoice(invoice.url);return `<p>${escape(money(Number(invoice.total)||0))} · ${escape(invoice.status||'Pendente')}${href?` · <a href="${escape(href)}" target="_blank" rel="noopener noreferrer">Abrir fatura</a>`:''}</p>`;}).join('')||`<p>${local?'A simulação não gera faturas ou cobranças.':'Nenhuma fatura disponível.'}</p>`}`;
      content.querySelectorAll('[data-billing-select]').forEach(button=>button.addEventListener('click',()=>{const plan=catalog.find(item=>item.id===button.dataset.billingSelect);if(plan){selectedPlan=plan.id;review(plan);}}));
      content.querySelector('[data-billing-portal]')?.addEventListener('click',event=>operate(event.currentTarget,key=>api.openBillingPortal({idempotencyKey:key}),{host:'billing.stripe.com',request:'portal'}));
      content.querySelector('[data-billing-cancel]')?.addEventListener('click',()=>{
        const review=content.querySelector('[data-billing-review]');
        review.hidden=false;
        review.innerHTML=`<h3>Agendar cancelamento</h3><p>A assinatura simulada será encerrada ao fim do período em ${date(subscription.current_period_end||subscription.trial_end)}. Os registros da operação permanecem salvos.</p><div class="billing-actions"><button type="button" class="button button-primary" data-billing-cancel-confirm>Confirmar cancelamento simulado</button><button type="button" class="button button-secondary" data-billing-cancel-back>Manter assinatura</button></div>`;
        review.querySelector('[data-billing-cancel-confirm]').addEventListener('click',event=>operate(event.currentTarget,()=>api.cancelLocalSubscription(),{simulation:true}));
        review.querySelector('[data-billing-cancel-back]').addEventListener('click',()=>review.hidden=true);
      });
      content.querySelector('[data-billing-resume]')?.addEventListener('click',event=>operate(event.currentTarget,()=>api.resumeLocalSubscription(),{simulation:true}));
      if(local&&['expired','canceled'].includes(status))content.querySelector('[data-billing-notice]').textContent='A avaliação local terminou. Uma contratação ou renovação exige configurar a cobrança em sandbox; este ambiente não confirma pagamentos.';
      const chosen=canSubscribe&&catalog.find(plan=>plan.id===selectedPlan);
      if(chosen)review(chosen);
    }
    try {await refresh();}
    catch(reason) {content.innerHTML=`<p role="alert">${escape(reason.message||'Não foi possível consultar a assinatura.')}</p><button type="button" class="button button-secondary" data-billing-retry>Tentar novamente</button>`;content.querySelector('[data-billing-retry]').addEventListener('click',()=>open({api,dialog,onUpdated,selectedPlan}));}
  }
  Object.defineProperty(window,'SaniflowBilling',{value:Object.freeze({open}),writable:false,configurable:false});
})();
