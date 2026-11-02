// Troca da senha provisória (A3, auditoria de 01/11/2026).
// O gestor cria o membro com uma senha inicial; a API marca a senha como
// provisória e recusa as rotas de dados (403 TROCA_DE_SENHA_OBRIGATORIA) até
// a pessoa escolher a própria senha. portal.js chama exigirTrocaDeSenha logo
// depois da entrada (ou da sessão restaurada) e antes de carregar os dados:
// esta tela não carrega o snapshot nem entra na conta.
//   window.BopraTrocaDeSenha.exigirTrocaDeSenha(usuario,{api,aoConcluir,aoCancelar})
// api.trocarSenha(senhaAtual,novaSenha) faz POST /v1/web/acesso/trocar-senha e
// lança Error com .codigo: SENHA_FRACA, SENHA_ATUAL_INCORRETA,
// SENHA_IGUAL_A_ATUAL ou AGUARDE.
// Visual do design system: janela branca bem arredondada, cabeçalho em
// acentoFundo com ícone de traço em quadro acento, ação principal em acento.
(()=>{
  const RULE_PT='Use de 12 a 128 caracteres, com letra maiúscula, letra minúscula, número e símbolo.';
  const TEXTS={
    'pt-BR':{
      title:'Crie a sua senha',
      intro:'Você entrou com a senha inicial que recebeu de quem fez o seu cadastro. Para continuar, escolha uma senha só sua.',
      current:'Senha inicial',next:'Nova senha',confirm:'Repita a nova senha',rule:RULE_PT,
      submit:'Salvar e continuar',cancel:'Sair',busy:'Salvando…',
      mismatch:'As duas senhas novas não são iguais.',weak:RULE_PT,
      errors:{SENHA_ATUAL_INCORRETA:'A senha inicial não confere. Confira com quem fez o seu cadastro.',SENHA_IGUAL_A_ATUAL:'Escolha uma senha diferente da senha inicial.',SENHA_FRACA:RULE_PT,AGUARDE:'Muitas tentativas. Aguarde alguns segundos e tente de novo.'},
      generic:'Não foi possível trocar a senha agora. Tente de novo em instantes.',show:'Mostrar senhas',hide:'Ocultar senhas'
    },
    es:{
      title:'Crea tu contraseña',
      intro:'Entraste con la contraseña inicial que te dio quien hizo tu registro. Para continuar, elige una contraseña propia.',
      current:'Contraseña inicial',next:'Nueva contraseña',confirm:'Repite la nueva contraseña',
      rule:'Usa de 12 a 128 caracteres, con mayúscula, minúscula, número y símbolo.',
      submit:'Guardar y continuar',cancel:'Salir',busy:'Guardando…',
      mismatch:'Las dos contraseñas nuevas no coinciden.',weak:'Usa de 12 a 128 caracteres, con mayúscula, minúscula, número y símbolo.',
      errors:{SENHA_ATUAL_INCORRETA:'La contraseña inicial no coincide. Confírmala con quien hizo tu registro.',SENHA_IGUAL_A_ATUAL:'Elige una contraseña distinta de la inicial.',SENHA_FRACA:'Usa de 12 a 128 caracteres, con mayúscula, minúscula, número y símbolo.',AGUARDE:'Demasiados intentos. Espera unos segundos y vuelve a intentar.'},
      generic:'No fue posible cambiar la contraseña ahora. Intenta de nuevo en unos instantes.',show:'Mostrar contraseñas',hide:'Ocultar contraseñas'
    }
  };
  // A mesma regra da API (api/src/member-contracts.js, strongPasswordPattern).
  const strong=value=>typeof value==='string'&&value.length>=12&&value.length<=128&&/[a-z]/.test(value)&&/[A-Z]/.test(value)&&/[0-9]/.test(value)&&/[^A-Za-z0-9]/.test(value);
  const LOCK_ICON='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/><path d="M12 14.5v2"/></svg>';

  function texts(user){
    const lang=String(user?.idioma||user?.language||document.documentElement.lang||'pt-BR');
    return lang.toLowerCase().startsWith('es')?TEXTS.es:TEXTS['pt-BR'];
  }
  function field(name,label,autocomplete,describedBy){
    const wrap=document.createElement('label');wrap.className='field-label';wrap.textContent=label;
    const input=document.createElement('input');
    Object.assign(input,{type:'password',name,required:true,maxLength:128,autocomplete});
    if(name!=='senhaAtual')input.minLength=12;
    if(describedBy)input.setAttribute('aria-describedby',describedBy);
    wrap.append(input);return {wrap,input};
  }

  function exigirTrocaDeSenha(usuario,{api,aoConcluir,aoCancelar}={}){
    const t=texts(usuario);
    document.querySelector('dialog[data-troca-de-senha]')?.remove();
    const dialog=document.createElement('dialog');
    dialog.className='form-dialog';dialog.dataset.trocaDeSenha='';
    dialog.setAttribute('aria-labelledby','troca-de-senha-titulo');

    const head=document.createElement('div');head.className='dialog-head';
    // Cabeçalho da janela no padrão: acentoFundo e ícone em quadro acento.
    Object.assign(head.style,{justifyContent:'flex-start',background:'var(--sf-acentoFundo)',borderTopLeftRadius:'inherit',borderTopRightRadius:'inherit'});
    const icon=document.createElement('span');icon.innerHTML=LOCK_ICON;
    Object.assign(icon.style,{width:'40px',height:'40px',display:'grid',placeItems:'center',flex:'none',borderRadius:'12px',background:'var(--sf-acento)',color:'var(--sf-papel)',font:'inherit',letterSpacing:'normal'});
    const title=document.createElement('h2');title.id='troca-de-senha-titulo';title.textContent=t.title;
    Object.assign(title.style,{fontFamily:'var(--display)',fontWeight:'800',letterSpacing:'-.035em',fontSize:'22px'});
    head.append(icon,title);

    const form=document.createElement('form');form.className='dialog-form';form.noValidate=true;
    const intro=document.createElement('p');intro.className='dialog-hint';intro.textContent=t.intro;
    const current=field('senhaAtual',t.current,'current-password');
    const next=field('novaSenha',t.next,'new-password','troca-de-senha-regra');
    const confirm=field('confirmacao',t.confirm,'new-password','troca-de-senha-regra');
    const rule=document.createElement('p');rule.className='dialog-hint';rule.id='troca-de-senha-regra';rule.textContent=t.rule;
    const toggleWrap=document.createElement('label');toggleWrap.className='field-hint';
    Object.assign(toggleWrap.style,{display:'flex',alignItems:'center',gap:'8px',minHeight:'44px',cursor:'pointer'});
    const toggle=document.createElement('input');toggle.type='checkbox';
    toggleWrap.append(toggle,document.createTextNode(t.show));
    const error=document.createElement('p');error.className='field-error';error.setAttribute('role','alert');error.tabIndex=-1;error.hidden=true;
    const actions=document.createElement('div');actions.className='dialog-actions';
    const cancel=document.createElement('button');cancel.type='button';cancel.className='button button-secondary';cancel.textContent=t.cancel;
    const submit=document.createElement('button');submit.type='submit';submit.className='button button-primary';submit.textContent=t.submit;
    for(const button of [cancel,submit])button.style.minHeight='44px';
    actions.append(cancel,submit);
    form.append(intro,current.wrap,next.wrap,confirm.wrap,rule,toggleWrap,error,actions);
    dialog.append(head,form);
    document.body.append(dialog);

    let settled=false;
    const finish=(ok)=>{
      if(settled)return;settled=true;
      if(dialog.open)dialog.close();
      dialog.remove();
      (ok?aoConcluir:aoCancelar)?.();
    };
    const showError=message=>{error.textContent=message;error.hidden=false;error.focus();};
    toggle.addEventListener('change',()=>{
      for(const input of [current.input,next.input,confirm.input])input.type=toggle.checked?'text':'password';
      toggleWrap.lastChild.textContent=toggle.checked?t.hide:t.show;
    });
    cancel.addEventListener('click',()=>finish(false));
    // Esc fecha a janela: sem a troca, a pessoa sai da conta.
    dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});
    form.addEventListener('submit',async event=>{
      event.preventDefault();error.hidden=true;
      const senhaAtual=current.input.value,novaSenha=next.input.value;
      if(!senhaAtual){current.input.focus();return showError(t.errors.SENHA_ATUAL_INCORRETA);}
      if(!strong(novaSenha)){next.input.focus();return showError(t.weak);}
      if(novaSenha!==confirm.input.value){confirm.input.focus();return showError(t.mismatch);}
      if(novaSenha===senhaAtual){next.input.focus();return showError(t.errors.SENHA_IGUAL_A_ATUAL);}
      if(typeof api?.trocarSenha!=='function')return showError(t.generic);
      submit.disabled=true;cancel.disabled=true;submit.textContent=t.busy;
      try{
        await api.trocarSenha(senhaAtual,novaSenha);
        for(const input of [current.input,next.input,confirm.input])input.value='';
        finish(true);
      }catch(failure){
        submit.disabled=false;cancel.disabled=false;submit.textContent=t.submit;
        const code=failure?.codigo;
        if(code==='SENHA_ATUAL_INCORRETA'){current.input.value='';current.input.focus();}
        showError(t.errors[code]||t.generic);
      }
    });
    dialog.showModal();
    current.input.focus();
  }

  window.BopraTrocaDeSenha=Object.freeze({exigirTrocaDeSenha});
})();
