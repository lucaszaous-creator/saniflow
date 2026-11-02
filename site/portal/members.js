(() => {
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const roles=[['responsavelTecnica','Responsável técnica'],['nutricionista','Nutricionista'],['equipeCozinha','Equipe da cozinha'],['cliente','Cliente · somente leitura']];
  const isManager=profile=>['responsavelTecnica','nutricionista'].includes(profile);
  const modules=[['etiquetagem','Consulta ao catálogo'],['validades','Produção, produtos e validades'],['visitas','Visitas e checklists'],['temperaturas','Temperaturas'],['documentos','Documentos'],['equipe','Equipe'],['fichas','Fichas técnicas'],['rotulagem','Rotulagem'],['agenda','Agenda']];
  const roleName=value=>roles.find(([key])=>key===value)?.[1]||value;
  // Regra do servidor (código SENHA_FRACA): 12 a 128 caracteres, com maiúscula, minúscula, número e símbolo.
  const PASSWORD_RULE='Use uma senha de 12 a 128 caracteres com maiúscula, minúscula, número e símbolo.';
  const strongPassword=value=>value.length>=12&&value.length<=128&&/\p{Lu}/u.test(value)&&/\p{Ll}/u.test(value)&&/\d/.test(value)&&/[^\p{L}\d\s]/u.test(value);
  function create({api,dialog,getAccount,getUnits,getTeam,onChanged,refreshSnapshot,toast}){
    let owner='',state=null,pending=false,failure='',filter='all';
    async function load(force=false){
      const account=getAccount();if(!account?.canManageUnits)return;
      if(owner!==account.id){owner=account.id;state=null;pending=false;failure='';}
      if(pending||state&&!force||failure&&!force)return;
      pending=true;failure='';const requestOwner=owner;
      try{const response=await api.loadMembers();if(getAccount()?.id!==requestOwner||owner!==requestOwner)return;state=response;}
      catch(error){if(owner===requestOwner)failure=error.message||'Não foi possível consultar os membros.';}
      finally{if(owner===requestOwner){pending=false;if(getAccount()?.id===requestOwner)onChanged();}}
    }
    function fallback(){
      return `<div class="record-grid">${getTeam().map(person=>`<article class="record-card"><span class="avatar">${esc(person.initials||person.name?.slice(0,2))}</span><h2>${esc(person.name)}</h2><p>${esc(person.role)}</p><p>${esc(person.unit)}</p>${person.editableAccess?`<button type="button" class="button button-secondary" data-action="member-access:${esc(person.id)}">Configurar acesso</button>`:''}</article>`).join('')}</div>`;
    }
    function render(){
      if(!getAccount()?.canManageUnits)return `<header class="page-header"><div><h1 tabindex="-1">Equipe e acessos</h1><p>Pessoas vinculadas às unidades disponíveis para o seu perfil.</p></div></header>${fallback()}`;
      if(owner!==getAccount().id){state=null;failure='';}
      if(!state&&!pending&&!failure)void load();
      const available=state?.cadastroDisponivel===true;
      const local=state?.modo==='local';
      const members=(state?.membros||[]).filter(member=>filter==='all'||member.ativo===(filter==='active'));
      return `<header class="page-header"><div class="page-header-copy"><h1 tabindex="-1">Equipe e membros</h1><p>Cadastre pessoas, escolha seus perfis e defina em quais unidades podem trabalhar.</p></div><div class="page-header-actions">${available?'<button type="button" class="button button-primary" data-action="members:new">Cadastrar membro</button>':''}<button type="button" class="button button-secondary" data-action="go:units">Gerenciar unidades</button></div></header>${pending?'<p class="callout" role="status">Consultando membros e limites do plano…</p>':''}${failure?`<div class="callout" role="alert">${esc(failure)} <button class="inline-link" type="button" data-action="members:reload">Tentar novamente</button></div>`:''}${available?`<div class="team-summary"><div><span>MEMBROS ATIVOS</span><strong>${esc(state.uso?.membros||0)} <small>/ ${esc(state.limites?.membros||'—')}</small></strong></div><div><span>UNIDADES ATIVAS</span><strong>${esc(state.uso?.unidades||0)} <small>/ ${esc(state.limites?.unidades||'—')}</small></strong></div><p>${local?'<b>Cadastro local funcional.</b> Cada pessoa recebe um login próprio nesta instalação. Nenhum convite ou e-mail é enviado. Use dados fictícios.':'<b>Cadastro de contas habilitado.</b> Cada pessoa recebe um login próprio com senha inicial definida pelo administrador. Nenhum convite por e-mail é enviado.'}</p></div><div class="toolbar"><label class="field-label">Mostrar membros<select data-members-filter><option value="all" ${filter==='all'?'selected':''}>Todos</option><option value="active" ${filter==='active'?'selected':''}>Ativos</option><option value="inactive" ${filter==='inactive'?'selected':''}>Inativos</option></select></label><button type="button" class="inline-link" data-action="members:reload">Atualizar equipe</button><button type="button" class="inline-link" data-action="billing">Consultar plano e limites</button></div><div class="member-grid">${members.map(member=>`<article class="member-card"><div class="member-card-head"><span class="avatar">${esc(member.nome.split(' ').map(word=>word[0]).slice(0,2).join(''))}</span><span class="status-pill ${member.ativo?'status-good':''}">${member.ativo?'Ativo':'Inativo'}</span></div><h2>${esc(member.nome)}</h2><p class="member-email">${esc(member.email)}</p><span class="member-role">${esc(roleName(member.perfil))}</span><div class="member-units"><span>ACESSO ÀS UNIDADES</span>${isManager(member.perfil)?'<p>Todas as unidades da organização<small>Perfil de gestão · todos os módulos</small></p>':(member.unidades||[]).map(grant=>`<p>${esc(getUnits().find(unit=>unit.id===grant.unidadeId)?.name||'Unidade indisponível')}<small>${grant.modulos.map(module=>modules.find(([id])=>id===module)?.[1]||module).map(esc).join(' · ')}</small></p>`).join('')||'<p>Sem unidade atribuída</p>'}</div><div class="member-actions"><button type="button" class="button button-secondary" data-action="members:edit:${esc(member.id)}">Editar membro</button><button type="button" class="inline-link" data-action="members:toggle:${esc(member.id)}">${member.ativo?'Desativar acesso':'Reativar membro'}</button></div></article>`).join('')||'<p class="empty-state">Nenhum membro neste filtro.</p>'}</div>`:`${!pending?'<p class="callout">O cadastro de novos membros ainda não está disponível nesta conexão. Você pode configurar os vínculos dos membros existentes. A criação funcional com senha própria está disponível no ambiente localhost.</p>':''}${fallback()}`}`;
    }
    function bind(root){root.querySelector('[data-members-filter]')?.addEventListener('change',event=>{filter=event.target.value;onChanged();});}
    async function saved(message){
      try{await refreshSnapshot();await load(true);toast(message);}catch{toast(`${message} Atualize a página para consultar os dados mais recentes.`, 'error');}
    }
    function openEditor(id){
      if(!state?.cadastroDisponivel)return;
      const local=state.modo==='local';
      const member=id?state.membros.find(item=>item.id===id):null;
      const units=getUnits();
      if(!units.length){toast('Cadastre uma unidade antes de cadastrar um membro.','error');return;}
      if(!member&&(state.uso?.membros||0)>=state.limites?.membros){toast('O plano atingiu o limite de membros ativos. Desative um membro ou revise o plano.','error');return;}
      if(dialog.open)dialog.close();
      dialog.classList.add('member-dialog');dialog.addEventListener('close',()=>dialog.classList.remove('member-dialog'),{once:true});
      dialog.innerHTML=`<div class="dialog-head"><div><span>EQUIPE · ${local?'CADASTRO LOCAL':'GESTÃO DE CONTAS'}</span><h2 id="dialog-title">${member?'Editar membro':'Cadastrar membro'}</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div><form class="dialog-form" data-member-form><p class="dialog-hint">${local?'Este login funciona no servidor local. Nenhum e-mail será enviado. Informe uma senha de teste e compartilhe-a somente com a pessoa responsável pelo teste.':'A conta é criada pelo administrador, com login próprio. Nenhum convite por e-mail será enviado. Compartilhe a senha inicial por um canal seguro.'}</p><label class="field-label">Nome completo<input name="nome" required minlength="3" maxlength="160" value="${esc(member?.nome||'')}" autocomplete="name"></label><label class="field-label">E-mail de acesso<input name="email" type="email" required maxlength="254" value="${esc(member?.email||'')}" ${member?'readonly':''} autocomplete="off" placeholder="pessoa@example.invalid"></label><div class="grid-two"><label class="field-label">Perfil<select name="perfil">${roles.map(([key,label])=>`<option value="${key}" ${member?.perfil===key?'selected':''}>${label}</option>`).join('')}</select></label>${member?`<label class="field-label">Situação<select name="ativo"><option value="true" ${member.ativo?'selected':''}>Ativo</option><option value="false" ${!member.ativo?'selected':''}>Inativo</option></select></label>`:'<p class="dialog-hint">O novo membro será criado com acesso ativo.</p>'}</div><p class="member-role-hint" data-member-role-hint></p>${!member||local?`<label class="field-label">${member?'Nova senha de teste (opcional)':local?'Senha de teste · mínimo 12 caracteres':'Senha inicial · mínimo 12 caracteres'}<input name="senha" type="password" minlength="12" maxlength="128" ${member?'':'required'} autocomplete="new-password" aria-describedby="member-password-rule"></label><p class="dialog-hint" id="member-password-rule">${esc(PASSWORD_RULE)}</p>`:'<p class="dialog-hint">A redefinição de senha não está disponível nesta área. A senha de acesso será preservada.</p>'}<fieldset class="member-unit-fieldset"><legend>Unidades e permissões</legend><p>Marque as unidades em que esta pessoa vai trabalhar e os módulos que poderá acessar.</p>${units.map(unit=>{const grant=member?.unidades.find(item=>item.unidadeId===unit.id);return `<div class="member-unit-choice" data-member-unit="${esc(unit.id)}"><label class="member-unit-label"><input type="checkbox" data-member-enabled ${grant?'checked':''}> ${esc(unit.name)}</label><div class="member-module-grid">${modules.map(([key,label])=>`<label><input type="checkbox" value="${key}" data-member-module ${grant?.modulos.includes(key)?'checked':''}>${label}</label>`).join('')}</div></div>`;}).join('')}</fieldset><p role="alert" tabindex="-1" data-member-error hidden></p><div class="dialog-actions"><button type="button" class="button button-secondary" data-action="close-dialog">Cancelar</button><button type="submit" class="button button-primary">${member?'Salvar alterações':local?'Criar login local':'Criar conta'}</button></div></form>`;
      const form=dialog.querySelector('[data-member-form]');
      if(!member)form.elements.perfil.value='equipeCozinha';
      const showRole=()=>{const profile=form.elements.perfil.value;form.querySelector('[data-member-role-hint]').textContent=['responsavelTecnica','nutricionista'].includes(profile)?'Perfil de gestão: tem acesso a todas as unidades e módulos da organização. Os vínculos abaixo não restringem esse acesso. Revise antes de conceder.':profile==='cliente'?'Cliente: consulta os módulos atribuídos, sem permissão para registrar alterações.':'Equipe da cozinha: registra a operação apenas nas unidades e módulos autorizados.';};
      form.elements.perfil.addEventListener('change',showRole);showRole();
      form.querySelectorAll('[data-member-unit]').forEach(group=>{
        const checkbox=group.querySelector('[data-member-enabled]');
        const sync=()=>{group.querySelectorAll('[data-member-module]').forEach(input=>input.disabled=!checkbox.checked);};
        checkbox.addEventListener('change',()=>{if(checkbox.checked&&!group.querySelector('[data-member-module]:checked'))group.querySelectorAll('[data-member-module]').forEach(input=>input.checked=['validades','temperaturas','visitas'].includes(input.value));sync();});sync();
      });
      let operationId=crypto.randomUUID(),lastPayload='';
      form.addEventListener('submit',async event=>{
        event.preventDefault();const submit=form.querySelector('[type="submit"]'),error=form.querySelector('[data-member-error]');
        error.hidden=true;submit.disabled=true;
        try{
          const body={nome:form.elements.nome.value.trim(),perfil:form.elements.perfil.value,unidades:[...form.querySelectorAll('[data-member-unit]')].filter(group=>group.querySelector('[data-member-enabled]').checked).map(group=>({unidadeId:group.dataset.memberUnit,modulos:[...group.querySelectorAll('[data-member-module]:checked')].map(input=>input.value)}))};
          if(!isManager(body.perfil)&&(!body.unidades.length||body.unidades.some(unit=>!unit.modulos.length)))throw new Error('Escolha ao menos uma unidade e um módulo em cada unidade marcada.');
          const password=form.elements.senha?.value||'';
          if(password&&!strongPassword(password)){const fail=new Error(PASSWORD_RULE);fail.codigo='SENHA_FRACA';throw fail;}
          if(!member||password)body.senha=password;
          if(member){body.versaoBase=member.versao;body.ativo=form.elements.ativo.value==='true';}
          else{body.email=form.elements.email.value.trim().toLowerCase();}
          const serialized=JSON.stringify(body);if(lastPayload&&lastPayload!==serialized)operationId=crypto.randomUUID();lastPayload=serialized;
          if(member)await api.updateMember(member.id,{...body,operacaoId:operationId});else await api.createMember({...body,operacaoId:operationId});
          if(form.elements.senha)form.elements.senha.value='';dialog.close();await saved(member?'Membro atualizado.':local?'Membro criado. O e-mail e a senha de teste já podem ser usados para entrar.':'Conta criada. O e-mail e a senha inicial já podem ser usados para entrar.');
        }catch(reason){
          // SENHA_FRACA: a mesma regra do servidor (Auth e schema de membros), com o foco no campo da senha.
          const weak=reason?.codigo==='SENHA_FRACA';
          error.textContent=weak?PASSWORD_RULE:reason.message||'Não foi possível salvar o membro.';error.hidden=false;submit.disabled=false;
          if(weak&&form.elements.senha){form.elements.senha.setAttribute('aria-invalid','true');form.elements.senha.focus();}else error.focus();
        }
      });
      dialog.showModal();
    }
    function toggle(id){
      const member=state?.membros.find(item=>item.id===id);if(!member)return;
      if(dialog.open)dialog.close();
      dialog.innerHTML=`<div class="dialog-head"><h2 id="dialog-title">${member.ativo?'Desativar acesso':'Reativar membro'}</h2><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div><div class="dialog-form"><p>${member.ativo?'A pessoa perderá o acesso às próximas consultas autenticadas. Registros da operação serão preservados.':'A pessoa voltará a ter acesso conforme as unidades e módulos cadastrados, respeitando o limite do plano.'}</p><p><b>${esc(member.nome)}</b> · ${esc(member.email)}</p><p role="alert" tabindex="-1" data-member-error hidden></p><div class="dialog-actions"><button type="button" class="button button-secondary" data-action="close-dialog">Voltar</button><button type="button" class="button button-primary" data-member-toggle-confirm>${member.ativo?'Confirmar desativação':'Confirmar reativação'}</button></div></div>`;
      const operationId=crypto.randomUUID();
      dialog.querySelector('[data-member-toggle-confirm]').addEventListener('click',async event=>{
        const button=event.currentTarget,error=dialog.querySelector('[data-member-error]');button.disabled=true;error.hidden=true;
        try{await api.updateMember(id,{operacaoId:operationId,versaoBase:member.versao,nome:member.nome,perfil:member.perfil,ativo:!member.ativo,unidades:member.unidades});dialog.close();await saved(member.ativo?'Membro desativado.':'Membro reativado.');}
        catch(reason){error.textContent=reason.message;error.hidden=false;button.disabled=false;}
      });dialog.showModal();
    }
    function handle(action){if(!action.startsWith('members:'))return false;if(action==='members:new')openEditor();else if(action==='members:reload')void load(true);else if(action.startsWith('members:edit:'))openEditor(action.slice(13));else if(action.startsWith('members:toggle:'))toggle(action.slice(15));return true;}
    return {render,bind,handle,invalidate(){state=null;failure='';}};
  }
  window.SaniflowMembers=Object.freeze({create});
})();
