(() => {
  'use strict';
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  // Textos gerados pelo script seguem o idioma da página; sem lang "es", fica tudo em português.
  const es=/^es\b/i.test(document.documentElement.lang||'');
  const t=es?{open:'Abrir menú',close:'Cerrar menú',name:'Escribe tu nombre.',email:'Escribe un correo válido para recibir la respuesta.',fName:'Nombre',fEmail:'Correo',fCompany:'Empresa',fUnits:'Unidades',fCountry:'País',fPlan:'Plan de interés',subject:'Acceso anticipado Bopra'}:{open:'Abrir menu',close:'Fechar menu',name:'Informe seu nome.',email:'Informe um e-mail válido para receber o acesso.',fName:'Nome',fEmail:'E-mail',fCompany:'Empresa',fUnits:'Unidades',fCountry:'',fPlan:'Plano de interesse',subject:'Pedido de avaliação Bopra'};
  const menu=document.querySelector('.menu-toggle'),nav=document.getElementById('mobile-nav'),header=document.querySelector('.site-header');
  if(menu&&nav){
    const close=()=>{nav.hidden=true;menu.setAttribute('aria-expanded','false');menu.setAttribute('aria-label',t.open);header?.classList.remove('nav-open');};
    menu.addEventListener('click',()=>{const open=nav.hidden;nav.hidden=!open;menu.setAttribute('aria-expanded',String(open));menu.setAttribute('aria-label',open?t.close:t.open);header?.classList.toggle('nav-open',open);if(open)nav.querySelector('a')?.focus();});
    nav.querySelectorAll('a').forEach(link=>link.addEventListener('click',close));
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!nav.hidden){close();menu.focus();}});
    document.addEventListener('pointerdown',event=>{if(!nav.hidden&&!header?.contains(event.target))close();});
  }
  const year=document.getElementById('year');if(year)year.textContent=String(new Date().getFullYear());

  // Cabeçalho ganha sombra ao rolar.
  if(header){const sync=()=>header.classList.toggle('is-scrolled',window.scrollY>8);sync();window.addEventListener('scroll',sync,{passive:true});}

  // Pedido de acesso: sem backend nesta fase, o formulário monta um e-mail pronto.
  const form=document.getElementById('contact-form');
  if(form){
    const planSelect=form.querySelector('[name="plano"]'),error=form.querySelector('.form-error');
    document.querySelectorAll('a[data-plan]').forEach(link=>link.addEventListener('click',()=>{if(planSelect&&[...planSelect.options].some(option=>option.value===link.dataset.plan))planSelect.value=link.dataset.plan;}));
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const data=new FormData(form),name=String(data.get('nome')||'').trim(),email=String(data.get('email')||'').trim();
      const invalid=!name?form.elements.nome:!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?form.elements.email:null;
      form.querySelectorAll('[aria-invalid]').forEach(field=>field.removeAttribute('aria-invalid'));
      if(invalid){error.textContent=invalid.name==='nome'?t.name:t.email;error.hidden=false;invalid.setAttribute('aria-invalid','true');invalid.focus();return;}
      error.hidden=true;
      const plan=planSelect?.selectedOptions[0]?.textContent||'';
      const country=String(data.get('pais')||'').trim();
      const body=[`${t.fName}: ${name}`,`${t.fEmail}: ${email}`,`${t.fCompany}: ${String(data.get('empresa')||'').trim()||'—'}`,...(t.fCountry&&form.elements.pais?[`${t.fCountry}: ${country||'—'}`]:[]),`${t.fUnits}: ${data.get('unidades')}`,`${t.fPlan}: ${plan}`,'',String(data.get('mensagem')||'').trim()].join('\n');
      const subject=`${t.subject} — ${String(data.get('empresa')||'').trim()||name}`;
      window.location.href=`mailto:${form.dataset.contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      form.classList.add('is-sent');
    });
  }

  // Revelação ao rolar: só marca os blocos quando há IntersectionObserver e o
  // usuário não pediu menos movimento; sem JS, tudo aparece normalmente.
  if(reducedMotion.matches||!('IntersectionObserver' in window))return;
  const groups=['.section-heading','.trust-grid>*','.guide-grid>*','.contact-box>*','.mosaic>*','.workflow-list>*','.mobile-grid>*','.devs>*','.pricing-grid>*','.faq-list>*','.band .devices'];
  const targets=[];
  groups.forEach(selector=>document.querySelectorAll(selector).forEach((node,index)=>{
    if(node.getBoundingClientRect().top<window.innerHeight*.9)return;
    node.classList.add('reveal');node.style.setProperty('--reveal-delay',`${Math.min(index,5)*70}ms`);targets.push(node);
  }));
  const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{if(!entry.isIntersecting)return;const node=entry.target;node.classList.add('is-visible');observer.unobserve(node);node.addEventListener('transitionend',()=>node.classList.remove('reveal','is-visible'),{once:true});}),{rootMargin:'0px 0px -8% 0px',threshold:.12});
  targets.forEach(node=>observer.observe(node));

  // Luz que acompanha o ponteiro nos cartões de recurso e de plano.
  if(window.matchMedia('(hover: hover)').matches){
    document.querySelectorAll('.pricing-card').forEach(card=>card.addEventListener('pointermove',event=>{
      const box=card.getBoundingClientRect();card.style.setProperty('--mx',`${event.clientX-box.left}px`);card.style.setProperty('--my',`${event.clientY-box.top}px`);
    }));
  }
})();
