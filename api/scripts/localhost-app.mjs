// Executable localhost fixture. Fastify validation/auth/CSRF/projections are real;
// GoTrue, PostgREST, storage and billing are deliberately simulated, without network.
import { buildApp } from '../src/server.js';
import { randomUUID, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';

export const localCredentials=Object.freeze({email:'teste@example.invalid',senha:'LocalTeste123!'});
export const localIds=Object.freeze({user:'00000000-0000-0000-0000-000000000001',organization:'00000000-0000-0000-0000-000000000010',unit:'00000000-0000-0000-0000-000000000011'});
export const localPlans=Object.freeze([
  {id:'essencial',nome:'Essencial',precoMensalCentavos:9900,unidades:1,membros:3,diasTeste:14},
  {id:'profissional',nome:'Profissional',precoMensalCentavos:24900,unidades:5,membros:15,diasTeste:14},
  {id:'rede',nome:'Rede',precoMensalCentavos:59900,unidades:20,membros:50,diasTeste:14}
]);
const modules=['etiquetagem','validades','visitas','temperaturas','documentos','equipe','fichas','rotulagem','agenda'];
const entities=new Set(['produto','lote','visita','resposta_de_visita','nao_conformidade','equipamento','medicao','documento','compromisso','insumo','ficha_tecnica','local','resfriamento','movimento_de_lote']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json=(data,status=200)=>Response.json(data,{status});
const failure=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
const seed=()=>{
  const now=new Date().toISOString();
  const record=(id,corpo)=>({id,unidadeId:localIds.unit,versao:1,atualizadoEm:now,corpo:{id,unidadeId:localIds.unit,...corpo}});
  return {schema:1,units:[{id:localIds.unit,organization_id:localIds.organization,name:'Cozinha local de teste',segment:'restaurante',time_zone:'America/Sao_Paulo',active:true,version:1}],
    grants:[],operations:{},ranges:{},counters:{},audit:[],subscription:null,trialUsed:false,
    records:{
      produto:[record('00000000-0000-0000-0000-000000000020',{nome:'Arroz cozido',categoria:'Preparações',unidadeDeMedida:'kg',ativo:true,regras:{RESFRIADO:{quantidade:3,unidade:'DIAS',base:'MANIPULACAO',venceNoFimDoDia:true,normaReferencia:null,observacao:'Prazo fictício para teste; revisar pela responsável técnica.'}}})],
      equipamento:[record('00000000-0000-0000-0000-000000000021',{nome:'Geladeira de preparo',minimo:0,maximo:4,turnos:['MANHA','TARDE'],ativo:true})]
    }};
};

export async function buildLocalApp({statePath,now=()=>Date.now(),webOrigin='http://localhost:4173'}={}){
  if(!['http://localhost:4173','http://127.0.0.1:4173'].includes(webOrigin))throw failure('Origem local inválida.');
  let state=seed();
  if(statePath){
    try{state=JSON.parse(await readFile(statePath,'utf8'));if(state.schema!==1||!Array.isArray(state.units)||!state.records||!state.operations)throw failure('Arquivo local incompatível.');}
    catch(error){if(error.code!=='ENOENT')throw error;}
  }
  let pending=Promise.resolve();
  const persist=()=>{
    if(!statePath)return Promise.resolve();
    const bytes=JSON.stringify(state,null,2);
    pending=pending.then(async()=>{await mkdir(dirname(statePath),{recursive:true});await writeFile(statePath+'.next',bytes,{mode:0o600});await rename(statePath+'.next',statePath);});
    return pending;
  };
  const sessions=new Map(),refreshes=new Map();
  const user={id:localIds.user,email:localCredentials.email};
  const profile={id:user.id,email:user.email,display_name:'Responsável técnica · teste local',professional_registration:'DEMONSTRAÇÃO'};
  const memberships=[{organization_id:localIds.organization,user_id:user.id,role:'responsavelTecnica',status:'active'}];
  const account={id:user.id,nome:profile.display_name,perfil:'responsavelTecnica',registroProfissional:profile.professional_registration,organizacao:{id:localIds.organization,nome:'Empresa fictícia local'}};
  const tokenSession=()=>{
    const refresh=randomBytes(32).toString('base64url'),exp=Math.floor(now()/1000)+3600;
    const access=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:user.id,exp,session_id:randomUUID()})).toString('base64url')}.${randomBytes(32).toString('base64url')}`;
    const data={access_token:access,refresh_token:refresh,token_type:'bearer',expires_in:3600,expires_at:exp,user};
    sessions.set(access,data);refreshes.set(refresh,data);return data;
  };
  const usage=()=>({unidades:state.units.filter(unit=>unit.active).length,membros:memberships.filter(member=>member.status==='active').length});
  const currentPlan=()=>localPlans.find(plan=>plan.id===state.subscription?.plano)||localPlans[0];
  const effectiveSubscription=()=>{
    const subscription=state.subscription;
    if(!subscription)return {status:'none',plano:null,cancel_at_period_end:false};
    // No payment is invented when a free trial expires.
    if(subscription.current_period_end<=Math.floor(now()/1000))return {...subscription,status:subscription.cancel_at_period_end?'canceled':'expired'};
    return {...subscription};
  };
  function changeResult(change){
    const entity=change.entidade.replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase();
    const reject=motivo=>({aceitos:[],recusados:[{id:change.id,motivo}]});
    const existingOperation=state.operations[change.id];
    if(existingOperation)return existingOperation.input===JSON.stringify(change)?existingOperation.result:reject('OPERACAO_REUTILIZADA');
    let body;try{body=JSON.parse(change.corpo);}catch{return reject('CORPO_INVALIDO');}
    if(!entities.has(entity)||!body||typeof body!=='object'||Array.isArray(body))return reject('CORPO_INVALIDO');
    const rows=state.records[entity]||[],previous=rows.find(row=>row.id===change.registroId);
    const linked=entity==='movimento_de_lote'
      ?state.records.lote?.find(row=>row.id===body.loteId)
      :['resposta_de_visita','nao_conformidade'].includes(entity)?state.records.visita?.find(row=>row.id===body.visitaId):null;
    const unitId=body.unidadeId||body.unitId||previous?.unidadeId||linked?.unidadeId;
    if(!state.units.some(unit=>unit.id===unitId&&unit.active))return reject('SEM_PERMISSAO');
    const base=change.versaoBase??0;
    if(base!==(previous?.versao??0))return reject('VERSAO_CONFLITANTE');
    if(previous&&previous.unidadeId!==unitId)return reject('SEM_PERMISSAO');
    const merged={...previous?.corpo,...body,unidadeId:unitId};
    if(Object.hasOwn(merged,'autorId'))merged.autorId=user.id;
    if(Object.hasOwn(merged,'autorNome'))merged.autorNome=profile.display_name;
    const row={id:change.registroId,unidadeId:unitId,versao:base+1,atualizadoEm:new Date(now()).toISOString(),registradoEmMillis:now(),corpo:merged};
    if(entity==='lote')row.timeZone=state.units.find(unit=>unit.id===unitId).time_zone;
    state.records[entity]=[...rows.filter(item=>item.id!==change.registroId),...(change.tipo.toLowerCase()==='exclusao'?[]:[row])];
    const result={aceitos:[change.id],recusados:[]};
    state.operations[change.id]={input:JSON.stringify(change),result};return result;
  }
  const fetchImplementation=async(input,options={})=>{
    const url=new URL(input instanceof Request?input.url:input);
    if(url.origin!=='http://localhost:54321')throw failure('Rede externa recusada pelo ambiente local.');
    const headers=new Headers(options.headers||(input instanceof Request?input.headers:undefined));
    const token=headers.get('authorization')?.replace(/^Bearer /,'');
    const body=options.body?JSON.parse(options.body):{};
    if(url.pathname==='/auth/v1/token'){
      if(url.searchParams.get('grant_type')==='refresh_token'){
        const old=refreshes.get(body.refresh_token);if(!old)return json({msg:'Invalid refresh token'},400);
        sessions.delete(old.access_token);refreshes.delete(old.refresh_token);return json(tokenSession());
      }
      if(body.email!==user.email||body.password!==localCredentials.senha)return json({msg:'Invalid credentials'},400);
      return json(tokenSession());
    }
    if(url.pathname==='/auth/v1/settings')return json({external:{email:true}});
    if(url.pathname==='/rest/v1/rpc/api_readiness_v2')return json(true);
    const session=sessions.get(token);
    if(!session||session.expires_at<=Math.floor(now()/1000))return json({code:'28000',msg:'Invalid session'},401);
    if(url.pathname==='/auth/v1/user')return json(user);
    if(url.pathname==='/auth/v1/logout'){sessions.delete(token);refreshes.delete(session.refresh_token);return new Response(null,{status:204});}
    if(url.pathname==='/rest/v1/rpc/account_context')return json(account);
    if(url.pathname==='/rest/v1/profiles')return json(url.searchParams.get('id')?.startsWith('eq.')?profile:[profile]);
    if(url.pathname==='/rest/v1/organization_memberships')return json(memberships);
    if(url.pathname==='/rest/v1/organizations')return json([{id:localIds.organization,name:account.organizacao.nome}]);
    if(url.pathname==='/rest/v1/unit_memberships')return json(state.grants);
    if(url.pathname==='/rest/v1/units')return json(state.units.filter(unit=>unit.active));
    if(url.pathname==='/rest/v1/rpc/portal_snapshot_json')return json({geradoEm:new Date(now()).toISOString(),registros:state.records});
    if(['/rest/v1/rpc/apply_portal_change','/rest/v1/rpc/apply_sync_batch'].includes(url.pathname)){
      const changes=body.p_changes||[body.p_change],results=changes.map(changeResult);await persist();
      return json({aceitos:results.flatMap(result=>result.aceitos),recusados:results.flatMap(result=>result.recusados)});
    }
    if(url.pathname==='/rest/v1/rpc/append_audit_events'){
      for(const event of body.p_events||[])if(!state.audit.some(existing=>existing.id===event.id))state.audit.push(event);
      await persist();return json({aceitos:(body.p_events||[]).map(event=>event.id),recusados:[]});
    }
    if(url.pathname==='/rest/v1/rpc/reserve_lot_range'){
      const {p_unit_id:unitId,p_device_id:deviceId,p_date:date,p_request_id:requestId}=body;
      if(!state.units.some(unit=>unit.id===unitId&&unit.active))return json({code:'42501'},400);
      const existing=state.ranges[requestId];
      if(existing){if(existing.unidadeId!==unitId||existing.data!==date||existing.deviceId!==deviceId)return json({code:'23505'},400);return json(existing);}
      const key=`${unitId}:${date}`,start=(state.counters[key]||0)+1,end=Math.min(start+98,999);
      if(start>999)return json({code:'54000'},400);
      const range={reservaId:randomUUID(),unidadeId:unitId,data:date,inicio:start,fim:end,timeZone:state.units.find(unit=>unit.id===unitId).time_zone,deviceId};
      state.counters[key]=end;state.ranges[requestId]=range;await persist();return json(range);
    }
    if(url.pathname==='/rest/v1/rpc/save_portal_unit'){
      const id=body.p_id,previous=state.units.find(unit=>unit.id===id);
      const operation=state.operations[body.p_request_id];
      if(operation)return operation.input===JSON.stringify(body)?json(operation.result):json({code:'23505'},400);
      if(body.p_base_version!==(previous?.version??0))return json({code:'40001'},400);
      if(!previous&&usage().unidades>=currentPlan().unidades)return json({code:'22023',message:'Limite de unidades do plano local.'},400);
      try{new Intl.DateTimeFormat('pt-BR',{timeZone:body.p_body.fuso});}catch{return json({code:'22023'},400);}
      const data=body.p_body;
      const unit={id,organization_id:localIds.organization,name:data.nome,segment:data.segmento,time_zone:data.fuso,cnpj:data.cnpj||'',municipality:data.municipio||'',state_code:data.uf||'',local_responsible:data.responsavel||'',active:true,version:(previous?.version||0)+1};
      state.units=[...state.units.filter(unit=>unit.id!==id),unit];
      const result={id,versao:unit.version};state.operations[body.p_request_id]={input:JSON.stringify(body),result};await persist();return json(result);
    }
    if(url.pathname==='/rest/v1/rpc/save_unit_access'){
      if(body.p_user_id!==user.id||!state.units.some(unit=>unit.id===body.p_unit_id))return json({code:'42501'},400);
      const key=body.p_request_id,operation=state.operations[key];
      if(operation)return operation.input===JSON.stringify(body)?json(operation.result):json({code:'23505'},400);
      const previous=state.grants.find(grant=>grant.unit_id===body.p_unit_id&&grant.user_id===body.p_user_id);
      if(body.p_base_version!==(previous?.version||0))return json({code:'40001'},400);
      const grant={organization_id:localIds.organization,user_id:user.id,unit_id:body.p_unit_id,modules:body.p_modules.filter(module=>modules.includes(module)),active:body.p_active,version:(previous?.version||0)+1};
      state.grants=[...state.grants.filter(item=>item!==previous),grant];const result={versao:grant.version};state.operations[key]={input:JSON.stringify(body),result};await persist();return json(result);
    }
    return json({message:'Operação não implementada no ambiente local simulado'},501);
  };
  const app=await buildApp({env:{NODE_ENV:'development',SUPABASE_URL:'http://localhost:54321',SUPABASE_PUBLIC_KEY:'sb_publishable_local_test',WEB_ORIGINS:'http://localhost:4173,http://127.0.0.1:4173',PASSWORD_RECOVERY_URL:webOrigin+'/',COOKIE_SECURE:'true'},logger:false,fetchImplementation});
  app.addHook('onRequest',async(_request,reply)=>{reply.header('X-Saniflow-Ambiente','local-simulado');});
  app.addHook('onClose',async()=>{await pending;});
  const requireLocalSession=async(request,reply,mutating=false)=>{
    if(mutating){
      const expected=Buffer.from(request.cookies.__Host_sf_csrf||request.cookies['__Host-sf_csrf']||''),actual=Buffer.from(request.headers['x-csrf-token']||'');
      if(!expected.length||expected.length!==actual.length||!timingSafeEqual(expected,actual))throw failure('Requisição web recusada.',403);
    }
    const session=await app.inject({url:'/v1/web/acesso/sessao',headers:{origin:request.headers.origin||'',cookie:request.headers.cookie||''}});
    if(session.statusCode!==200)throw failure('Autenticação local necessária.',session.statusCode);
    if(session.headers['set-cookie'])reply.header('set-cookie',session.headers['set-cookie']);
  };
  app.get('/v1/portal/assinatura',async(request,reply)=>{
    await requireLocalSession(request,reply);return {modo:'local',simulado:true,tax:false,planos:localPlans.map(plan=>plan.id),catalogo:localPlans,assinatura:effectiveSubscription(),uso:usage()};
  });
  const empty={body:{type:'object',additionalProperties:false}};
  app.post('/v1/portal/assinatura/checkout',{schema:{body:{type:'object',additionalProperties:false,required:['plano'],properties:{plano:{type:'string',enum:localPlans.map(plan=>plan.id)}}}}},async(request,reply)=>{
    await requireLocalSession(request,reply,true);
    const plan=localPlans.find(plan=>plan.id===request.body.plano),used=usage();
    if(used.unidades>plan.unidades||used.membros>plan.membros)throw failure('O uso atual excede os limites deste plano.',409);
    const current=effectiveSubscription(),seconds=Math.floor(now()/1000);
    if(!state.trialUsed){state.trialUsed=true;state.subscription={status:'trialing',plano:plan.id,trial_end:seconds+14*86400,current_period_end:seconds+14*86400,cancel_at_period_end:false};}
    else if(['trialing','active'].includes(current.status))state.subscription={...current,plano:plan.id,cancel_at_period_end:false};
    else throw failure('O teste local expirou. Pagamento e renovação exigem a integração Stripe em sandbox; nenhum pagamento foi simulado como real.',409);
    await persist();return {simulado:true,assinatura:effectiveSubscription()};
  });
  for(const [action,cancel] of [['cancelar',true],['reativar',false]])app.post(`/v1/portal/assinatura/${action}`,{schema:empty},async(request,reply)=>{
    await requireLocalSession(request,reply,true);const current=effectiveSubscription();
    if(!['trialing','active'].includes(current.status))throw failure('Não há assinatura local vigente.',409);
    state.subscription={...current,cancel_at_period_end:cancel};await persist();return {simulado:true,assinatura:effectiveSubscription()};
  });
  app.get('/v1/portal/assinatura/faturas',async(request,reply)=>{await requireLocalSession(request,reply);return {simulado:true,faturas:[]};});
  // Recover/reset and storage aren't silently reported as working.
  app.get('/v1/local/ambiente',async()=>({modo:'local',auth:'simulado',banco:'fixture-json',cobranca:'simulada',arquivos:'indisponiveis',cadastroEquipe:'uma conta fictícia',conta:localCredentials.email}));
  return app;
}
