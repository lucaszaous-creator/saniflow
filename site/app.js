(() => {
  'use strict';
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  // Textos gerados pelo script seguem o idioma da página; sem lang "es", fica tudo em português.
  const es=/^es\b/i.test(document.documentElement.lang||'');
  const t=es?{open:'Abrir menú',close:'Cerrar menú',name:'Escribe tu nombre.',email:'Escribe un correo válido para recibir la respuesta.',company:'Escribe el nombre de tu empresa o consultora.',fCountry:'País',fUnits:'Unidades',fPlan:'Plan de interés',sending:'Enviando…',sentTitle:'Recibimos tu solicitud.',sentText:'Te respondemos en {email}. Si no ves el correo, revisa la carpeta de spam.',offline:'No pudimos enviar tu solicitud: revisa tu conexión.',tooMany:'Recibimos muchas solicitudes desde esta conexión. Espera unos minutos o escríbenos.',invalid:'Revisa los campos: el nombre y la empresa necesitan al menos 2 letras.',failed:'No pudimos enviar tu solicitud ahora.',writeTo:'Escríbenos a',copy:'Copiar correo',copied:'Correo copiado',selected:'Correo seleccionado',talkTitle:'Agendar una conversación',talkSend:'Pedir la conversación',talkSentTitle:'Recibimos tu pedido de conversación.',talkSentText:'Te respondemos en {email} para combinar el horario. Si no ves el correo, revisa la carpeta de spam.'}:{open:'Abrir menu',close:'Fechar menu',name:'Informe seu nome.',email:'Informe um e-mail válido para receber o acesso.',company:'Informe a empresa ou consultoria.',fCountry:'País',fUnits:'Unidades',fPlan:'Plano de interesse',sending:'Enviando…',sentTitle:'Recebemos o seu pedido.',sentText:'Vamos responder no e-mail {email}. Se não encontrar a resposta, confira a caixa de spam.',offline:'Não foi possível enviar o pedido: confira a sua conexão.',tooMany:'Recebemos muitos pedidos desta conexão. Aguarde alguns minutos ou escreva para nós.',invalid:'Revise os campos: o nome e a empresa precisam de pelo menos 2 letras.',failed:'Não foi possível enviar o pedido agora.',writeTo:'Escreva para',copy:'Copiar e-mail',copied:'E-mail copiado',selected:'E-mail selecionado',talkTitle:'Agendar uma conversa',talkSend:'Pedir a conversa',talkSentTitle:'Recebemos o seu pedido de conversa.',talkSentText:'Vamos responder no e-mail {email} para combinar o horário. Se não encontrar a resposta, confira a caixa de spam.'};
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

  // Pedido de acesso ou de conversa: vai para a API (POST /v1/web/pedido-acesso,
  // na mesma origem: o Caddy do site repassa só esse caminho) e a tela confirma
  // o recebimento. Na falha, a mensagem traz o e-mail de contato para copiar.
  // Não há demonstração pública: quem quer ver o produto começa a avaliação ou
  // agenda uma conversa. Os links com data-motivo (e o endereço #agendar) já
  // abrem o formulário na escolha certa.
  const form=document.getElementById('contact-form');
  if(form){
    const planSelect=form.querySelector('[name="plano"]'),error=form.querySelector('.form-error'),sent=form.querySelector('.form-sent'),submit=form.querySelector('[type="submit"]');
    const contact=form.dataset.contactEmail||'';
    const title=form.querySelector('.form-title'),onlyTalk=form.querySelectorAll('[data-so-conversa]');
    const trialTitle=title?.textContent||'',trialSend=submit.innerHTML;
    const talkSend=`${t.talkSend} <span aria-hidden="true">↗</span>`;
    const motivo=()=>form.querySelector('[name="motivo"]:checked')?.value==='conversa'?'conversa':'avaliacao';
    const syncMotivo=()=>{const talk=motivo()==='conversa';if(title)title.textContent=talk?t.talkTitle:trialTitle;submit.innerHTML=talk?talkSend:trialSend;onlyTalk.forEach(node=>{node.hidden=!talk;});};
    const choose=value=>{const radio=form.querySelector(`[name="motivo"][value="${value}"]`);if(radio){radio.checked=true;syncMotivo();}};
    form.querySelectorAll('[name="motivo"]').forEach(radio=>radio.addEventListener('change',syncMotivo));
    document.querySelectorAll('a[data-motivo]').forEach(link=>link.addEventListener('click',()=>choose(link.dataset.motivo)));
    const fromHash=()=>{if(location.hash==='#agendar')choose('conversa');};
    fromHash();window.addEventListener('hashchange',fromHash);
    document.querySelectorAll('a[data-plan]').forEach(link=>link.addEventListener('click',()=>{choose('avaliacao');if(planSelect&&[...planSelect.options].some(option=>option.value===link.dataset.plan))planSelect.value=link.dataset.plan;}));
    const showError=(message,withContact)=>{
      error.replaceChildren(document.createTextNode(message));
      if(withContact&&contact){
        const line=document.createElement('span');line.className='form-error-contact';
        const address=document.createElement('a');address.href=`mailto:${contact}`;address.textContent=contact;
        const copy=document.createElement('button');copy.type='button';copy.className='form-copy';copy.textContent=t.copy;
        copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(contact);copy.textContent=t.copied;}catch{const range=document.createRange();range.selectNodeContents(address);const sel=getSelection();sel?.removeAllRanges();sel?.addRange(range);copy.textContent=t.selected;}});
        line.append(document.createTextNode(`${t.writeTo} `),address,copy);error.append(line);
      }
      error.hidden=false;
    };
    let sending=false;
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(sending)return;
      const data=new FormData(form),value=key=>String(data.get(key)||'').trim();
      const name=value('nome'),email=value('email');
      const company=value('empresa');
      const invalid=name.length<2?form.elements.nome:!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?form.elements.email:company.length<2?form.elements.empresa:null;
      form.querySelectorAll('[aria-invalid]').forEach(field=>field.removeAttribute('aria-invalid'));
      if(invalid){showError(t[{nome:'name',email:'email',empresa:'company'}[invalid.name]],false);invalid.setAttribute('aria-invalid','true');invalid.focus();return;}
      error.hidden=true;
      // Unidades, país e plano não têm campo próprio na API: seguem no início da mensagem.
      const plan=planSelect?.selectedOptions[0]?.textContent||'';
      const details=[form.elements.pais&&value('pais')?`${t.fCountry}: ${value('pais')}`:'',form.elements.unidades?`${t.fUnits}: ${value('unidades')}`:'',plan?`${t.fPlan}: ${plan}`:''].filter(Boolean).join(' · ');
      const message=[details,value('mensagem')].filter(Boolean).join('\n\n').slice(0,2000);
      const talk=motivo()==='conversa';
      const body={nome:name.slice(0,160),email:email.slice(0,254),empresa:company.slice(0,160),motivo:motivo(),...(talk&&value('horario')?{horario:value('horario').slice(0,120)}:{}),...(value('telefone')?{telefone:value('telefone').slice(0,40)}:{}),...(message?{mensagem:message}:{}),site:String(data.get('site')||'').slice(0,200)};
      sending=true;submit.disabled=true;const label=submit.innerHTML;submit.textContent=t.sending;
      try{
        let response;
        try{response=await fetch('/v1/web/pedido-acesso',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store'});}
        catch{showError(t.offline,true);return;}
        if(response.status===202||response.ok){
          form.classList.add('is-sent');
          sent.replaceChildren();
          const heading=document.createElement('strong');heading.textContent=talk?t.talkSentTitle:t.sentTitle;
          const text=document.createElement('p');text.textContent=(talk?t.talkSentText:t.sentText).replace('{email}',email);
          sent.append(heading,text);sent.hidden=false;sent.focus({preventScroll:false});
          return;
        }
        showError(response.status===429?t.tooMany:response.status===400?t.invalid:t.failed,response.status!==400);
      }finally{sending=false;submit.disabled=false;if(!form.classList.contains('is-sent'))submit.innerHTML=label;}
    });
  }

  // Revelação ao rolar: só marca os blocos quando há IntersectionObserver e o
  // usuário não pediu menos movimento; sem JS, tudo aparece normalmente.
  if(reducedMotion.matches||!('IntersectionObserver' in window))return;
  // A animação contínua da faixa de segmentos só anda enquanto o bloco aparece na tela.
  const continuas=new IntersectionObserver(entries=>entries.forEach(entry=>entry.target.classList.toggle('fora-da-tela',!entry.isIntersecting)));
  document.querySelectorAll('.context-strip').forEach(node=>continuas.observe(node));
  const groups=['.section-heading','.trust-grid>*','.guide-grid>*','.contact-box>*','.mosaic>*','.workflow-list>*','.mobile-grid>*','.devs>*','.pricing-grid>*','.faq-list>*','.band .portal-shot'];
  const targets=[];
  // Primeiro todas as leituras de posição, depois as escritas: intercalar as duas forçava um layout por bloco.
  const limite=window.innerHeight*.9;
  const medidos=groups.flatMap(selector=>[...document.querySelectorAll(selector)].map((node,index)=>({node,index,top:node.getBoundingClientRect().top})));
  for(const {node,index,top} of medidos){
    if(top<limite)continue;
    node.classList.add('reveal');node.style.setProperty('--reveal-delay',`${Math.min(index,5)*70}ms`);targets.push(node);
  }
  const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{if(!entry.isIntersecting)return;const node=entry.target;node.classList.add('is-visible');observer.unobserve(node);node.addEventListener('transitionend',()=>node.classList.remove('reveal','is-visible'),{once:true});}),{rootMargin:'0px 0px -8% 0px',threshold:.12});
  targets.forEach(node=>observer.observe(node));

  // Luz que acompanha o ponteiro nos cartões de recurso e de plano.
  if(window.matchMedia('(hover: hover)').matches){
    document.querySelectorAll('.pricing-card').forEach(card=>card.addEventListener('pointermove',event=>{
      const box=card.getBoundingClientRect();card.style.setProperty('--mx',`${event.clientX-box.left}px`);card.style.setProperty('--my',`${event.clientY-box.top}px`);
    }));
  }
})();
