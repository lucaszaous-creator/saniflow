(() => {
  'use strict';

  // URL pública da API. Somente cookies HttpOnly autenticam o portal; esta
  // configuração não contém chave ou segredo de cliente.
  const API_BASE = 'https://api.saniflow.com.br';
  let csrfToken = '';

  async function request(path, {method='GET', body, csrf=true, allowConflict=false}={}) {
    const headers = new Headers({Accept:'application/json'});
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
      throw new Error('Não foi possível conectar à API do Saniflow. Tente novamente quando o serviço estiver disponível.');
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
    async loadSubscription(){return request('/v1/portal/assinatura');},
    async loadInvoices(){return request('/v1/portal/assinatura/faturas');},
    async startCheckout(plan){return request('/v1/portal/assinatura/checkout',{method:'POST',body:{plano:plan}});},
    async openBillingPortal(){return request('/v1/portal/assinatura/portal',{method:'POST',body:{}});},
    async saveAccess(payload) { return request('/v1/portal/acessos',{method:'POST',body:payload}); },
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
