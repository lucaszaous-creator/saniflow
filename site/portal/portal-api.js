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

  async function request(path, {method='GET', body, csrf=true, allowConflict=false, idempotencyKey}={}) {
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
      if (response.status===401) throw new Error(path==='/v1/web/acesso/entrar'?'E-mail ou senha não conferem.':'Sua sessão expirou. Entre novamente para continuar.');
      if (response.status===429) throw new Error('Muitas tentativas. Aguarde um pouco e tente novamente.');
      if (response.status===409) throw new Error(payload.erro||'O registro mudou no servidor. Atualize a página e tente novamente.');
      if (typeof payload.erro==='string'&&payload.erro.length<300) throw new Error(payload.erro);
      throw new Error(response.status>=500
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
      organization:account.organizacao ?? null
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
    async createMember(payload){return request('/v1/portal/membros',{method:'POST',body:payload});},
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
    async signOut() {
      try { await request('/v1/web/acesso/sair',{method:'POST',body:{}}); }
      finally { csrfToken=''; }
    },
    async loadSnapshot() {
      return request('/v1/portal/snapshot');
    },
    async saveChange(change) {
      return request('/v1/portal/alteracao',{method:'POST',body:change,allowConflict:true});
    }
  };

  Object.defineProperty(window,'SaniflowPortalApi',{value:Object.freeze(api),writable:false,configurable:false});
})();
