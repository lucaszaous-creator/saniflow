(() => {
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const roles=[['responsavelTecnica','Responsável técnica'],['nutricionista','Nutricionista'],['equipeCozinha','Equipe da cozinha'],['cliente','Cliente · somente leitura']];
  const isManager=profile=>['responsavelTecnica','nutricionista'].includes(profile);
  const modules=[['etiquetagem','Consulta ao catálogo'],['validades','Produção, produtos e validades'],['visitas','Visitas e checklists'],['temperaturas','Temperaturas'],['documentos','Documentos'],['equipe','Equipe'],['fichas','Fichas técnicas'],['rotulagem','Rotulagem'],['agenda','Agenda']];
  const roleName=value=>roles.find(([key])=>key===value)?.[1]||value;
  // Validade do convite no fuso do navegador: "09/11 às 14:30".
  const until=iso=>{
    const date=new Date(iso);if(Number.isNaN(date.getTime()))return '';
    const parts=Object.fromEntries(new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(part=>[part.type,part.value]));
    return `${parts.day}/${parts.month} às ${parts.hour}:${parts.minute}`;
  };
  // Cadastro só por convite (02/11/2026): a gestão convida pelo e-mail, sem
  // senha. A pessoa recebe um link de uso único, válido por 7 dias, e escolhe a
  // própria senha em convite.html. Os convites pendentes ocupam vaga do plano
  // até serem aceitos, cancelados ou vencerem.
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
    function invitesHtml(){
      const invites=state?.convites||[];
      const card=invite=>{
        const expired=invite.estado==='expirado';
        return `<li class="invite-card" data-invite="${esc(invite.id)}"><div class="invite-card-text"><h3>${esc(invite.nome)}</h3><p class="member-email">${esc(invite.email)}</p><span class="member-role">${esc(roleName(invite.perfil))}</span></div>`
          +`<div class="invite-card-state">${expired?'<span class="status-pill status-danger">Convite expirado</span>':'<span class="status-pill status-warn">Aguardando aceite</span>'}<small>${expired?`Venceu em ${esc(until(invite.expiraEm))}`:`Vale até ${esc(until(invite.expiraEm))}`}</small><small>Convidado por ${esc(invite.convidadoPor||'—')}</small></div>`
          +`<div class="invite-card-actions"><button type="button" class="button button-secondary button-small" data-action="members:resend:${esc(invite.id)}" aria-label="Reenviar convite para ${esc(invite.nome)}">Reenviar</button><button type="button" class="inline-link" data-action="members:revoke:${esc(invite.id)}" aria-label="Cancelar convite de ${esc(invite.nome)}">Cancelar</button></div></li>`;
      };
      return `<section class="invite-section" aria-labelledby="invites-title"><div class="invite-section-head"><h2 id="invites-title">Convites pendentes</h2><span class="invite-count">${invites.length}</span></div>`
        +(invites.length?`<ul class="invite-list">${invites.map(card).join('')}</ul>`:'<p class="empty-state">Nenhum convite pendente. Quem aceitar o convite aparece em Membros.</p>')+'</section>';
    }
    function render(){
      if(!getAccount()?.canManageUnits)return `<header class="page-header"><div><h1 tabindex="-1">Equipe e acessos</h1><p>Pessoas vinculadas às unidades disponíveis para o seu perfil.</p></div></header>${fallback()}`;
      if(owner!==getAccount().id){state=null;failure='';}
      if(!state&&!pending&&!failure)void load();
      const loaded=Array.isArray(state?.membros);
      const canInvite=state?.conviteDisponivel===true||state?.cadastroDisponivel===true;
      const local=state?.modo==='local';
      const members=(state?.membros||[]).filter(member=>filter==='all'||member.ativo===(filter==='active'));
      const pendingInvites=state?.uso?.convites||0;
      return `<header class="page-header"><div class="page-header-copy"><h1 tabindex="-1">Equipe e membros</h1><p>Convide pessoas pelo e-mail, escolha seus perfis e defina em quais unidades podem trabalhar.</p></div><div class="page-header-actions">${canInvite?'<button type="button" class="button button-primary" data-action="members:new">Convidar pessoa</button>':''}<button type="button" class="button button-secondary" data-action="go:units">Gerenciar unidades</button></div></header>${pending?'<p class="callout" role="status">Consultando membros e limites do plano…</p>':''}${failure?`<div class="callout" role="alert">${esc(failure)} <button class="inline-link" type="button" data-action="members:reload">Tentar novamente</button></div>`:''}${loaded?`<div class="team-summary"><div><span>MEMBROS ATIVOS</span><strong>${esc(state.uso?.membros||0)} <small>/ ${esc(state.limites?.membros||'—')}</small></strong></div><div><span>UNIDADES ATIVAS</span><strong>${esc(state.uso?.unidades||0)} <small>/ ${esc(state.limites?.unidades||'—')}</small></strong></div><p><b>Acesso só por convite.</b> A pessoa recebe um e-mail com um link de uso único, válido por 7 dias, e escolhe a própria senha.${pendingInvites?` ${pendingInvites===1?'1 convite pendente ocupa uma vaga':`${esc(pendingInvites)} convites pendentes ocupam vagas`} do plano até ser aceito ou cancelado.`:''}${local?' No ambiente local, o e-mail fica na caixa de teste (porta 8291).':''}</p></div>${canInvite?'':'<p class="callout">O envio de convites por e-mail não está configurado nesta instalação. Você pode editar os membros existentes.</p>'}${invitesHtml()}<h2 class="members-title">Membros</h2><div class="toolbar"><label class="field-label">Mostrar membros<select data-members-filter><option value="all" ${filter==='all'?'selected':''}>Todos</option><option value="active" ${filter==='active'?'selected':''}>Ativos</option><option value="inactive" ${filter==='inactive'?'selected':''}>Inativos</option></select></label><button type="button" class="inline-link" data-action="members:reload">Atualizar equipe</button><button type="button" class="inline-link" data-action="billing">Consultar plano e limites</button></div><div class="member-grid">${members.map(member=>`<article class="member-card"><div class="member-card-head"><span class="avatar">${esc(member.nome.split(' ').map(word=>word[0]).slice(0,2).join(''))}</span><span class="status-pill ${member.ativo?'status-good':''}">${member.ativo?'Ativo':'Inativo'}</span></div><h2>${esc(member.nome)}</h2><p class="member-email">${esc(member.email)}</p><span class="member-role">${esc(roleName(member.perfil))}</span><div class="member-units"><span>ACESSO ÀS UNIDADES</span>${isManager(member.perfil)?'<p>Todas as unidades da organização<small>Perfil de gestão · todos os módulos</small></p>':(member.unidades||[]).map(grant=>`<p>${esc(getUnits().find(unit=>unit.id===grant.unidadeId)?.name||'Unidade indisponível')}<small>${grant.modulos.map(module=>modules.find(([id])=>id===module)?.[1]||module).map(esc).join(' · ')}</small></p>`).join('')||'<p>Sem unidade atribuída</p>'}</div><div class="member-actions"><button type="button" class="button button-secondary" data-action="members:edit:${esc(member.id)}">Editar membro</button><button type="button" class="inline-link" data-action="members:toggle:${esc(member.id)}">${member.ativo?'Desativar acesso':'Reativar membro'}</button></div></article>`).join('')||'<p class="empty-state">Nenhum membro neste filtro.</p>'}</div>`:`${!pending&&!failure?'<p class="callout">A equipe desta conexão ainda não pôde ser consultada.</p>':''}${fallback()}`}`;
    }
    function bind(root){root.querySelector('[data-members-filter]')?.addEventListener('change',event=>{filter=event.target.value;onChanged();});}
    async function saved(message,kind){
      try{await refreshSnapshot();await load(true);toast(message,kind);}catch{toast(`${message} Atualize a página para consultar os dados mais recentes.`, 'error');}
    }
    function openEditor(id){
      if(!Array.isArray(state?.membros))return;
      const member=id?state.membros.find(item=>item.id===id):null;
      if(id&&!member)return;
      const units=getUnits();
      if(!member&&!units.length){toast('Cadastre uma unidade antes de convidar alguém.','error');return;}
      if(!member&&(state.uso?.membros||0)+(state.uso?.convites||0)>=state.limites?.membros){toast('O plano atingiu o limite de membros. Desative um membro, cancele um convite pendente ou revise o plano.','error');return;}
      if(dialog.open)dialog.close();
      dialog.classList.add('member-dialog');dialog.addEventListener('close',()=>dialog.classList.remove('member-dialog'),{once:true});
      dialog.innerHTML=`<div class="dialog-head"><div><span>${member?'Equipe · gestão de contas':'Equipe · convite por e-mail'}</span><h2 id="dialog-title">${member?'Editar membro':'Convidar pessoa'}</h2></div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div><form class="dialog-form" data-member-form><p class="dialog-hint">${member?'A senha é da própria pessoa. Para trocar, ela usa "Esqueci minha senha" na tela de entrada.':'A pessoa recebe um e-mail com um link de uso único, válido por 7 dias, e escolhe a própria senha ao aceitar. Ninguém além dela conhece a senha.'}</p><label class="field-label">Nome completo<input name="nome" required minlength="3" maxlength="160" value="${esc(member?.nome||'')}" autocomplete="name"></label><label class="field-label">E-mail de acesso<input name="email" type="email" required maxlength="254" value="${esc(member?.email||'')}" ${member?'readonly':''} autocomplete="off" placeholder="pessoa@example.invalid"></label><div class="grid-two"><label class="field-label">Perfil<select name="perfil">${roles.map(([key,label])=>`<option value="${key}" ${member?.perfil===key?'selected':''}>${label}</option>`).join('')}</select></label>${member?`<label class="field-label">Situação<select name="ativo"><option value="true" ${member.ativo?'selected':''}>Ativo</option><option value="false" ${!member.ativo?'selected':''}>Inativo</option></select></label>`:'<p class="dialog-hint">O acesso começa quando a pessoa aceitar o convite.</p>'}</div><p class="member-role-hint" data-member-role-hint></p><fieldset class="member-unit-fieldset"><legend>Unidades e permissões</legend><p>Marque as unidades em que esta pessoa vai trabalhar e os módulos que poderá acessar.</p>${units.map(unit=>{const grant=member?.unidades.find(item=>item.unidadeId===unit.id);return `<div class="member-unit-choice" data-member-unit="${esc(unit.id)}"><label class="member-unit-label"><input type="checkbox" data-member-enabled ${grant?'checked':''}> ${esc(unit.name)}</label><div class="member-module-grid">${modules.map(([key,label])=>`<label><input type="checkbox" value="${key}" data-member-module ${grant?.modulos.includes(key)?'checked':''}>${label}</label>`).join('')}</div></div>`;}).join('')}</fieldset><p role="alert" tabindex="-1" data-member-error hidden></p><div class="dialog-actions"><button type="button" class="button button-secondary" data-action="close-dialog">Voltar</button><button type="submit" class="button button-primary">${member?'Salvar alterações':'Enviar convite'}</button></div></form>`;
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
          if(member){body.versaoBase=member.versao;body.ativo=form.elements.ativo.value==='true';}
          else{body.email=form.elements.email.value.trim().toLowerCase();}
          // A mesma operação para os mesmos dados: dois cliques não viram dois convites.
          const serialized=JSON.stringify(body);if(lastPayload&&lastPayload!==serialized)operationId=crypto.randomUUID();lastPayload=serialized;
          if(member){await api.updateMember(member.id,{...body,operacaoId:operationId});dialog.close();await saved('Membro atualizado.');return;}
          const result=await api.createInvite({...body,operacaoId:operationId});
          dialog.close();
          await saved(result?.enviado===false?`Convite criado para ${body.email}, mas o e-mail não saiu. Use "Reenviar" em Convites pendentes.`:`Convite enviado para ${body.email}. O link vale por 7 dias.`,result?.enviado===false?'error':undefined);
        }catch(reason){
          error.textContent=reason.message||'Não foi possível salvar.';error.hidden=false;submit.disabled=false;error.focus();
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
    // Reenviar: link novo por e-mail; o anterior deixa de valer na hora.
    const resending=new Set();
    async function resend(id){
      const invite=state?.convites?.find(item=>item.id===id);if(!invite||resending.has(id))return;
      resending.add(id);
      try{const result=await api.resendInvite(id,{operacaoId:crypto.randomUUID()});await saved(result?.enviado===false?'Convite renovado, mas o e-mail não saiu. Tente reenviar de novo.':`Convite reenviado para ${invite.email}. O link anterior deixou de valer.`,result?.enviado===false?'error':undefined);}
      catch(reason){toast(reason.message||'Não foi possível reenviar o convite.','error');await load(true);}
      finally{resending.delete(id);}
    }
    function revoke(id){
      const invite=state?.convites?.find(item=>item.id===id);if(!invite)return;
      if(dialog.open)dialog.close();
      dialog.innerHTML=`<div class="dialog-head"><h2 id="dialog-title">Cancelar convite</h2><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Fechar">×</button></div><div class="dialog-form"><p>O link enviado deixa de funcionar e a vaga do plano volta a ficar livre. Você pode convidar a pessoa de novo depois.</p><p><b>${esc(invite.nome)}</b> · ${esc(invite.email)}</p><p role="alert" tabindex="-1" data-member-error hidden></p><div class="dialog-actions"><button type="button" class="button button-secondary" data-action="close-dialog">Voltar</button><button type="button" class="button button-danger" data-invite-revoke-confirm>Cancelar convite</button></div></div>`;
      dialog.querySelector('[data-invite-revoke-confirm]').addEventListener('click',async event=>{
        const button=event.currentTarget,error=dialog.querySelector('[data-member-error]');button.disabled=true;error.hidden=true;
        try{await api.cancelInvite(id);dialog.close();await saved(`Convite de ${invite.nome} cancelado.`);}
        catch(reason){error.textContent=reason.message;error.hidden=false;button.disabled=false;}
      });dialog.showModal();
    }
    function handle(action){
      if(!action.startsWith('members:'))return false;
      if(action==='members:new')openEditor();
      else if(action==='members:reload')void load(true);
      else if(action.startsWith('members:edit:'))openEditor(action.slice(13));
      else if(action.startsWith('members:toggle:'))toggle(action.slice(15));
      else if(action.startsWith('members:resend:'))void resend(action.slice(15));
      else if(action.startsWith('members:revoke:'))revoke(action.slice(15));
      return true;
    }
    return {render,bind,handle,invalidate(){state=null;failure='';}};
  }
  window.SaniflowMembers=Object.freeze({create});
})();
