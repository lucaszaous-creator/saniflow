(() => {
  'use strict';
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const menu=document.querySelector('.menu-toggle'),nav=document.getElementById('mobile-nav'),header=document.querySelector('.site-header');
  if(menu&&nav){
    const close=()=>{nav.hidden=true;menu.setAttribute('aria-expanded','false');menu.setAttribute('aria-label','Abrir menu');header?.classList.remove('nav-open');};
    menu.addEventListener('click',()=>{const open=nav.hidden;nav.hidden=!open;menu.setAttribute('aria-expanded',String(open));menu.setAttribute('aria-label',open?'Fechar menu':'Abrir menu');header?.classList.toggle('nav-open',open);if(open)nav.querySelector('a')?.focus();});
    nav.querySelectorAll('a').forEach(link=>link.addEventListener('click',close));
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!nav.hidden){close();menu.focus();}});
    document.addEventListener('pointerdown',event=>{if(!nav.hidden&&!header?.contains(event.target))close();});
  }
  const year=document.getElementById('year');if(year)year.textContent=String(new Date().getFullYear());

  // Cabeçalho ganha sombra ao rolar.
  if(header){const sync=()=>header.classList.toggle('is-scrolled',window.scrollY>8);sync();window.addEventListener('scroll',sync,{passive:true});}

  const tabs=[...document.querySelectorAll('[data-preview]')],panel=document.getElementById('preview-panel');
  if(panel&&tabs.length){
    const initial=panel.innerHTML;
    const views={visits:initial,lots:'<div class="preview-feature"><span class="green-chip">CONTROLE DE VALIDADES</span><h3>Molho de tomate</h3><p>Lote de exemplo · preparo e validade vinculados à Cozinha Central.</p><div class="progress-caption"><span>PREPARO · 03 OUT</span><b>VALIDADE · 06 OUT</b></div></div><div class="preview-next"><span>ACOMPANHAMENTO</span><div><i class="dot amber"></i><p><b>Consultar o prazo antes do uso</b><small>Regra definida pela responsável técnica</small></p><span>↗</span></div><div><i class="dot green"></i><p><b>Registrar baixa quando necessário</b><small>Motivo e responsável no histórico</small></p><span>↗</span></div></div>',temperatures:'<div class="preview-feature"><span class="green-chip">MEDIÇÕES POR EQUIPAMENTO</span><h3>Geladeira de preparo</h3><p>Leitura fictícia de 3,5 °C · faixa de exemplo de 0 a 4 °C.</p><div class="progress-caption"><span>AUTORIA REGISTRADA</span><b>Dentro da faixa de exemplo</b></div></div><div class="preview-next"><span>PRÓXIMOS PASSOS</span><div><i class="dot green"></i><p><b>Consultar o histórico</b><small>Equipamento, leitura, turno e responsável</small></p><span>↗</span></div><div><i class="dot amber"></i><p><b>Acompanhar um desvio</b><small>Ação corretiva vinculada à medição</small></p><span>↗</span></div></div>'};
    const select=tab=>{
      const changed=tab.getAttribute('aria-selected')!=='true';
      tabs.forEach(button=>{const active=button===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;});
      panel.innerHTML=views[tab.dataset.preview];panel.setAttribute('aria-label',`Exemplo de ${tab.textContent}`);
      if(changed&&!reducedMotion.matches){panel.classList.remove('is-swapping');void panel.offsetWidth;panel.classList.add('is-swapping');}
    };
    tabs.forEach((tab,index)=>{tab.addEventListener('click',()=>select(tab));tab.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;select(tabs[next]);tabs[next].focus();});});
  }

  // Revelação ao rolar: só marca os blocos quando há IntersectionObserver e o
  // usuário não pediu menos movimento; sem JS, tudo aparece normalmente.
  if(reducedMotion.matches||!('IntersectionObserver' in window))return;
  const groups=['.section-heading','.feature-grid>*','.workflow-list>*','.mobile-grid>*','.pricing-grid>*','.faq-list>*','.audience-strip .container>*','.final-cta .container>*'];
  const targets=[];
  groups.forEach(selector=>document.querySelectorAll(selector).forEach((node,index)=>{
    if(node.getBoundingClientRect().top<window.innerHeight*.9)return;
    node.classList.add('reveal');node.style.setProperty('--reveal-delay',`${Math.min(index,5)*70}ms`);targets.push(node);
  }));
  const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{if(!entry.isIntersecting)return;const node=entry.target;node.classList.add('is-visible');observer.unobserve(node);node.addEventListener('transitionend',()=>node.classList.remove('reveal','is-visible'),{once:true});}),{rootMargin:'0px 0px -8% 0px',threshold:.12});
  targets.forEach(node=>observer.observe(node));

  // Luz que acompanha o ponteiro nos cartões de recurso e de plano.
  if(window.matchMedia('(hover: hover)').matches){
    document.querySelectorAll('.feature-card,.pricing-card').forEach(card=>card.addEventListener('pointermove',event=>{
      const box=card.getBoundingClientRect();card.style.setProperty('--mx',`${event.clientX-box.left}px`);card.style.setProperty('--my',`${event.clientY-box.top}px`);
    }));
  }
})();
