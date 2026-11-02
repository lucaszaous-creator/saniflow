(() => {
  'use strict';

  // URL pública da API. Somente cookies HttpOnly autenticam o portal; esta
  // configuração não contém chave ou segredo de cliente.
  // /v1 é servido pelo proxy da mesma origem, sem pressupor domínio contratado.
  const API_BASE = location.origin;
  let csrfToken = '';
  const lotStates=new Map();
  const lotLocks=new Map();
  const lotUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const newLotId=()=>{
    if(!globalThis.crypto?.randomUUID)throw new Error('Este navegador precisa de conexão segura para reservar códigos de lote.');
    return globalThis.crypto.randomUUID();
  };

  async function allocateLotCode({accountId,unidadeId,data}){
    if(!lotUuid.test(accountId)||!lotUuid.test(unidadeId)||!/^\d{4}-\d{2}-\d{2}$/.test(data))throw new Error('Selecione a unidade e a data do preparo.');
    const key=`sf-lot-range:v1:${accountId.toLowerCase()}:${unidadeId.toLowerCase()}:${data}`;
    const shared=Boolean(navigator.locks?.request);
    const read=()=>{
      if(shared){
        try{return JSON.parse(localStorage.getItem(key));}
        catch{throw new Error('Não foi possível ler a reserva neste navegador. Restabeleça o armazenamento antes de registrar o lote.');}
      }
      return lotStates.get(key);
    };
    const write=state=>{
      lotStates.set(key,state);
      if(shared){try{localStorage.setItem(key,JSON.stringify(state));}catch{throw new Error('Não foi possível guardar a reserva neste navegador. Libere espaço antes de registrar o lote.');}}
    };
    const consume=async()=>{
      let state=read();
      const valid=range=>range&&lotUuid.test(range.reservaId)&&range.unidadeId===unidadeId.toLowerCase()&&range.data===data
        &&typeof range.timeZone==='string'&&(()=>{try{new Intl.DateTimeFormat('en-US',{timeZone:range.timeZone});return true;}catch{return false;}})()
        &&Number.isInteger(range.inicio)&&Number.isInteger(range.fim)&&range.inicio>=1&&range.fim<=999&&range.fim>=range.inicio&&range.fim-range.inicio+1<=99;
      if(!state||!lotUuid.test(state.deviceId)||!lotUuid.test(state.requestId))state={deviceId:newLotId(),requestId:newLotId()};
      if(!valid(state.range)||!Number.isInteger(state.next)||state.next<state.range.inicio||state.next>state.range.fim){
        if(state.range)state={deviceId:state.deviceId,requestId:newLotId()};
        // Save the operation ID before HTTP: a lost response retries the same reservation.
        write(state);
        const range=await request('/v1/portal/lotes/faixa',{method:'POST',body:{unidadeId:unidadeId.toLowerCase(),deviceId:state.deviceId,data,requestId:state.requestId}});
        if(!valid(range))throw new Error('A reserva de códigos não foi confirmada. Tente novamente.');
        state={...state,range,next:range.inicio};
      }
      const sequence=state.next++;
      // Persist consumption before returning a code, including across browser tabs.
      write(state);
      return {reservaId:state.range.reservaId,timeZone:state.range.timeZone,codigo:`L-${data.slice(8,10)}${data.slice(5,7)}-${String(sequence).padStart(sequence>99?3:2,'0')}`};
    };
    // Without cross-tab locks, use only this page's reservations; separate pages
    // reserve disjoint blocks on the server rather than sharing a local counter.
    if(shared)return navigator.locks.request(key,consume);
    const previous=lotLocks.get(key)||Promise.resolve();
    const operation=previous.catch(()=>{}).then(consume);lotLocks.set(key,operation);
    return operation.finally(()=>{if(lotLocks.get(key)===operation)lotLocks.delete(key);});
  }

  // Servidor ocupado (503 com Retry-After, SNAPSHOT_OCUPADO ou BANCO_INDISPONIVEL): uma leitura espera e tenta
  // de novo uma vez. Não é sessão encerrada.
  async function request(path, options={}) {
    try { return await requestOnce(path, options); }
    catch (failure) {
      const method=options.method||'GET';
      if (method!=='GET'||!(failure?.retryAfter>0)) throw failure;
      await new Promise(resolve=>setTimeout(resolve,Math.min(failure.retryAfter,10)*1000));
      return requestOnce(path, options);
    }
  }
  async function requestOnce(path, {method='GET', body, csrf=true, allowConflict=false, idempotencyKey}={}) {
    const headers = new Headers({Accept:'application/json'});
    if (idempotencyKey) headers.set('Idempotency-Key',idempotencyKey);
    if (body !== undefined) headers.set('Content-Type','application/json');
    if (csrf && csrfToken) headers.set('X-CSRF-Token',csrfToken);
    let response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        method, headers, credentials:'include', cache:'no-store', signal:AbortSignal.timeout(35000),
        body:body === undefined ? undefined : JSON.stringify(body),
        redirect:'error', referrerPolicy:'strict-origin-when-cross-origin'
      });
    } catch {
      throw new Error('Não foi possível conectar à API do Bopra. Tente novamente quando o serviço estiver disponível.');
    }
    const payload = await response.json().catch(()=>({}));
    if (allowConflict&&Array.isArray(payload.aceitos)&&Array.isArray(payload.recusados)) return payload;
    if (!response.ok) {
      // O código (SENHA_FRACA, TROCA_DE_SENHA_OBRIGATORIA...) vai junto: a tela decide por ele, não pelo texto.
      const codigo=typeof payload.codigo==='string'?payload.codigo:'';
      const fail=message=>Object.assign(new Error(message),codigo?{codigo}:{});
      if (response.status===401) throw fail(path==='/v1/web/acesso/entrar'?'E-mail ou senha não conferem.':'Sua sessão expirou. Entre novamente para continuar.');
      if (response.status===429) {
        // Espera progressiva do login (codigo AGUARDE): o Retry-After diz quantos segundos.
        const wait=Number(response.headers.get('Retry-After'));
        throw fail(Number.isFinite(wait)&&wait>0&&wait<=120?`Muitas tentativas. Aguarde ${Math.ceil(wait)} segundo${Math.ceil(wait)===1?'':'s'} e tente novamente.`:'Muitas tentativas. Aguarde alguns segundos e tente novamente.');
      }
      if (response.status===409) throw fail(payload.erro||'O registro mudou no servidor. Atualize a página e tente novamente.');
      if (response.status===503) {
        const wait=Number(response.headers.get('Retry-After'));
        throw Object.assign(fail(typeof payload.erro==='string'&&payload.erro.length<300?payload.erro:'O servidor está ocupado. Tente de novo em instantes.'),Number.isFinite(wait)&&wait>0?{retryAfter:wait}:{});
      }
      if (typeof payload.erro==='string'&&payload.erro.length<300) throw fail(payload.erro);
      throw fail(response.status>=500
        ? 'O serviço está temporariamente indisponível. Tente novamente em alguns minutos.'
        : 'Não foi possível concluir o acesso. Revise seus dados e tente novamente.');
    }
    if (typeof payload.csrfToken === 'string') csrfToken = payload.csrfToken;
    return payload;
  }

  function normalizeAccount(payload) {
    // O endpoint web nunca pode devolver JWT. Se isso ocorrer, falha fechada.
    if (payload?.token || payload?.access_token || payload?.refresh_token) {
      throw new Error('A resposta de autenticação não corresponde ao contrato seguro do portal.');
    }
    const account=payload?.usuario ?? payload?.user ?? payload?.profile;
    if (!account || typeof account!=='object' || !account.id || !account.nome) {
      throw new Error('A API não devolveu o perfil esperado para esta conta.');
    }
    return {
      id:String(account.id),
      name:String(account.nome),
      role:String(account.perfil ?? account.role ?? 'CLIENTE'),
      registration:account.registroProfissional ? String(account.registroProfissional) : '',
      organization:account.organizacao ?? null,
      // Idioma em vigor e país da empresa com os serviços (api/src/paises.js).
      language:account.idioma==='es'?'es':'pt-BR',
      region:account.regiao && typeof account.regiao==='object' ? account.regiao : null,
      // Senha definida pelo gestor: a pessoa troca antes de ver os dados (troca-de-senha.js).
      mustChangePassword:payload?.trocaDeSenhaObrigatoria===true||account.trocaDeSenhaObrigatoria===true
    };
  }

  const api = {
    allocateLotCode,
    async loadSubscription(){return request('/v1/portal/assinatura');},
    async loadInvoices(){return request('/v1/portal/assinatura/faturas');},
    async startCheckout(plan,{idempotencyKey}={}){return request('/v1/portal/assinatura/checkout',{method:'POST',body:{plano:plan},idempotencyKey});},
    async cancelLocalSubscription(){return request('/v1/portal/assinatura/cancelar',{method:'POST',body:{}});},
    async resumeLocalSubscription(){return request('/v1/portal/assinatura/reativar',{method:'POST',body:{}});},
    async openBillingPortal({idempotencyKey}={}){return request('/v1/portal/assinatura/portal',{method:'POST',body:{},idempotencyKey});},
    async saveAccess(payload) { return request('/v1/portal/acessos',{method:'POST',body:payload}); },
    async loadMembers(){return request('/v1/portal/membros');},
    // Cadastro só por convite: a gestão convida (sem senha); reenviar troca o link e cancelar o invalida.
    async createInvite(payload){return request('/v1/portal/convites',{method:'POST',body:payload});},
    async resendInvite(id,payload){return request(`/v1/portal/convites/${encodeURIComponent(id)}/reenviar`,{method:'POST',body:payload});},
    async cancelInvite(id){return request(`/v1/portal/convites/${encodeURIComponent(id)}/cancelar`,{method:'POST',body:{}});},
    async updateMember(id,payload){return request(`/v1/portal/membros/${encodeURIComponent(id)}`,{method:'PATCH',body:payload});},
    async saveUnit(payload) { return request('/v1/portal/unidades',{method:'POST',body:payload}); },
    async uploadDocument(id,file) {
      if(file.size>10*1024*1024||!file.size)throw new Error('Selecione um PDF de até 10 MB.');
      const encoded=await new Promise((resolve,reject)=>{
        const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);
        reader.onerror=()=>reject(new Error('Não foi possível ler o arquivo.'));reader.readAsDataURL(file);
      });
      return request(`/v1/portal/documentos/${encodeURIComponent(id)}/arquivo`,{method:'POST',body:{conteudo:encoded,nome:file.name}});
    },
    async downloadDocument(id) {
      return request(`/v1/portal/documentos/${encodeURIComponent(id)}/download`,{method:'POST',body:{}});
    },
    async recoverPassword(email) {
      return request('/v1/web/acesso/recuperar',{method:'POST',body:{email:email.trim()},csrf:false});
    },
    async resetPassword(tokenHash,password) {
      return request('/v1/web/acesso/redefinir',{method:'POST',body:{tokenHash,senha:password},csrf:false});
    },
    async signIn(email, password) {
      const result=await request('/v1/web/acesso/entrar',{
        method:'POST',body:{email:email.trim().toLocaleLowerCase('pt-BR'),senha:password},csrf:false
      });
      return normalizeAccount(result);
    },
    async restoreSession() {
      try {
        const result=await request('/v1/web/acesso/sessao',{csrf:false});
        return normalizeAccount(result);
      } catch { return null; }
    },
    async trocarSenha(senhaAtual, novaSenha) {
      return request('/v1/web/acesso/trocar-senha',{method:'POST',body:{senhaAtual,novaSenha}});
    },
    async signOut() {
      try { await request('/v1/web/acesso/sair',{method:'POST',body:{}}); }
      finally { csrfToken=''; }
    },
    // Idioma da própria pessoa: só muda a língua da tela, nunca o país.
    async setLanguage(idioma) {
      return normalizeAccount(await request('/v1/web/conta/idioma',{method:'POST',body:{idioma}}));
    },
    // Sem opções: o snapshot completo (exportação e PDF sem período). {dias:90}: a janela que o portal abre.
    // {desde}: só o que mudou depois desse instante do servidor (recarga depois de gravar).
    async loadSnapshot({dias,desde}={}) {
      const query=new URLSearchParams();
      if(dias)query.set('dias',String(dias));else if(desde)query.set('desde',desde);
      const texto=query.toString();
      return request(`/v1/portal/snapshot${texto?`?${texto}`:''}`);
    },
    // Histórico por período (GET /v1/portal/registros): uma página por chamada; proximoCursor null na última.
    async loadRecords({entidade,de,ate,unidade,visita,limite,cursor}) {
      const query=new URLSearchParams({entidade,de,ate});
      if(unidade)query.set('unidade',unidade);if(visita)query.set('visita',visita);
      if(limite)query.set('limite',String(limite));if(cursor)query.set('cursor',cursor);
      return request(`/v1/portal/registros?${query}`);
    },
    // Resfriamentos para a exportação CSV (exportacao.js); não vêm no snapshot.
    async loadCoolings() { return (await request('/v1/portal/resfriamentos')).resfriamentos; },
    async saveChange(change) {
      return request('/v1/portal/alteracao',{method:'POST',body:change,allowConflict:true});
    },
    // Identidade da consultoria nos relatórios (configuracoes.js).
    async loadIdentity() {
      return (await request('/v1/portal/identidade')).identidade;
    },
    async saveIdentity(versaoBase,dados) {
      return (await request('/v1/portal/identidade',{method:'POST',body:{versaoBase,dados}})).identidade;
    },
    async resetIdentity(versaoBase) {
      return (await request('/v1/portal/identidade/restaurar',{method:'POST',body:{versaoBase}})).identidade;
    },
    async saveLogo(versaoBase,mime,base64) {
      return (await request('/v1/portal/identidade/logo',{method:'POST',body:{versaoBase,mime,base64}})).identidade;
    },
    // Aprovação da ação corretiva pela gestão (item 10).
    async reviewAction(registroId,versaoBase,decisao,motivo) {
      return (await request('/v1/portal/temperaturas/revisao',{method:'POST',body:{registroId,versaoBase,decisao,motivo:motivo||''}})).revisao;
    },
    // Gestão da consultoria (clientes.js, fornecedores.js).
    async loadManagement() {
      return (await request('/v1/portal/gestao')).gestao;
    },
    async saveManagement(tipo,id,versaoBase,dados) {
      return (await request(`/v1/portal/gestao/${tipo}`,{method:'POST',body:{id,versaoBase,dados}})).registro;
    },
    async deleteManagement(tipo,id,versaoBase) {
      return request('/v1/portal/gestao/excluir',{method:'POST',body:{tipo,id,versaoBase}});
    },
    // Cronograma de implantação por cliente (clientes.js, varredura G4).
    async loadImplementation() {
      return (await request('/v1/portal/gestao/cronograma')).etapas;
    },
    // Financeiro da consultoria (G13). Despesas e cobranças gravam por saveManagement('despesas'|'cobrancas', ...).
    async loadFinance(meses=6) {
      return (await request(`/v1/portal/gestao/financeiro?meses=${encodeURIComponent(meses)}`)).financeiro;
    },
    async saveFinanceSettings(versaoBase,dados) {
      return (await request('/v1/portal/gestao/financeiro/ajustes',{method:'POST',body:{versaoBase,dados}})).ajustes;
    },
    async deleteFinance(tipo,id,versaoBase) {
      return request('/v1/portal/gestao/financeiro/excluir',{method:'POST',body:{tipo,id,versaoBase}});
    },
    async saveImplementation(id,versaoBase,dados) {
      return (await request('/v1/portal/gestao/cronograma',{method:'POST',body:{id,versaoBase,dados}})).registro;
    },
    async loadSuppliers() {
      return (await request('/v1/portal/fornecedores')).fornecedores;
    },
    // Manutenção, chamados e calibração por equipamento (manutencao.js, G9).
    async loadMaintenance() {
      return (await request('/v1/portal/manutencao')).manutencao;
    },
    async saveMaintenance(area,id,versaoBase,dados) {
      const resposta = await request(`/v1/portal/manutencao/${area}`,{method:'POST',body:{id,versaoBase,dados}});
      return resposta.chamado || resposta.plano || resposta.calibracao;
    },
    // Rotinas da equipe com cobrança (rotinas.js, G18).
    async loadRoutines() {
      return (await request('/v1/portal/rotinas')).rotinas;
    },
    async saveRoutine(id,versaoBase,dados) {
      return (await request('/v1/portal/rotinas',{method:'POST',body:{id,versaoBase,dados}})).rotina;
    },
    // Página pública de alérgenos (alergenos.js, varredura G11). O token volta uma vez só.
    async loadAllergenLinks() {
      return (await request('/v1/portal/alergenos/links')).links;
    },
    async createAllergenLink(id,unidadeId,nomePublico) {
      return request('/v1/portal/alergenos/links',{method:'POST',body:{id,unidadeId,...(nomePublico?{nomePublico}:{})}});
    },
    async revokeAllergenLink(id) {
      return request('/v1/portal/alergenos/links/revogar',{method:'POST',body:{id}});
    },
    // Treinamentos (treinamentos.js). A tentativa leva só as respostas.
    async loadTrainings() {
      return (await request('/v1/portal/treinamentos')).treinamentos;
    },
    async loadMyTrainings() {
      return (await request('/v1/portal/treinamentos/meus')).treinamentos;
    },
    async submitTraining({id,cursoId,cursoVersao,respostas}) {
      return (await request('/v1/portal/treinamentos/tentativas',{method:'POST',body:{id,cursoId,cursoVersao,respostas}})).resultado;
    },
    async saveTrainingAssignment(id,versaoBase,dados) {
      return (await request('/v1/portal/treinamentos/atribuicoes',{method:'POST',body:{id,versaoBase,dados}})).atribuicao;
    },
    async removeTrainingAssignment(id,versaoBase) {
      return request('/v1/portal/treinamentos/atribuicoes/excluir',{method:'POST',body:{id,versaoBase}});
    },
    // Mural de avisos (mural.js).
    async loadNotices() {
      return (await request('/v1/portal/mural')).mural;
    },
    async saveNotice(id,versaoBase,dados) {
      return (await request('/v1/portal/mural/avisos',{method:'POST',body:{id,versaoBase,dados}})).aviso;
    },
    async archiveNotice(id,versaoBase) {
      return (await request('/v1/portal/mural/encerrar',{method:'POST',body:{id,versaoBase}})).aviso;
    },
    async confirmNotice(id,versao) {
      return (await request('/v1/portal/mural/lido',{method:'POST',body:{id,versao}})).leitura;
    },
    // Avisos por e-mail e prévia do resumo semanal (avisos.js).
    async loadAlerts() {
      return (await request('/v1/portal/avisos')).avisos;
    },
    async saveAlerts(avisos) {
      return (await request('/v1/portal/avisos',{method:'POST',body:avisos})).avisos;
    },
    async loadWeeklyPreview() {
      return request('/v1/portal/resumo-semanal/previa');
    },
    // Aparelhos da cozinha com troca de pessoa por PIN (aparelhos.js, item 9).
    async loadKitchenDevices() {
      return (await request('/v1/portal/aparelhos-cozinha')).aparelhos;
    },
    async revokeKitchenDevice(id) {
      await request('/v1/portal/aparelhos-cozinha/revogar',{method:'POST',body:{id}});
    },
    // Bytes do logo para o PDF; null quando a conta ainda não tem logo.
    async loadLogoBytes() {
      let response;
      try { response=await fetch(`${API_BASE}/v1/portal/identidade/logo`,{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(20000),redirect:'error'}); }
      catch { return null; }
      if (!response.ok) return null;
      const mime=(response.headers.get('content-type')||'').split(';')[0];
      if (!['image/png','image/jpeg'].includes(mime)) return null;
      return {mime,bytes:new Uint8Array(await response.arrayBuffer())};
    }
  };

  Object.defineProperty(window,'SaniflowPortalApi',{value:Object.freeze(api),writable:false,configurable:false});
})();
