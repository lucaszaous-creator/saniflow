import {randomUUID} from 'node:crypto';

// Auth is the explicit runner fixture; HTTP, cookie/CSRF handlers and every
// portal mutation below execute the real PostgreSQL RPC and its strict schema.
export async function runPortalChangePostgresChecks({base,origin,pool,uid}){
  const cases=[],check=(teste,condition)=>cases.push({teste,passou:Boolean(condition)});
  const login=await fetch(base+'/v1/web/acesso/entrar',{method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({email:'test1@example.invalid',senha:'LocalFixture123!'})});
  const logged=await login.json();
  const cookies=login.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
  check('Portal/PG login fornece cookie e CSRF sem JWT no corpo',login.status===200&&Boolean(logged.csrfToken)&&!logged.token);
  if(login.status!==200)return cases;
  const headers={origin,cookie:cookies,'x-csrf-token':logged.csrfToken,'content-type':'application/json'};
  const post=async(path,body,override={})=>{
    const response=await fetch(base+path,{method:'POST',headers:{...headers,...override},body:JSON.stringify(body)});
    return {status:response.status,data:await response.json()};
  };
  const change=(entity,id,body,type='criacao',version=0)=>({id:randomUUID(),entidade:entity,registroId:id,tipo:type,
    corpo:JSON.stringify(body),criadaEmMillis:Date.now(),versaoBase:version});
  const save=payload=>post('/v1/portal/alteracao',payload);
  const productId=randomUUID();
  const productBody={unidadeId:uid(12),nome:'Produto manual portal fictício',ativo:true,regras:{}};
  const product=change('produto',productId,productBody),created=await save(product);
  check('Portal/PG cria produto com schema estrito e ator derivado da sessão',created.status===200&&created.data.aceitos?.includes(product.id));
  if(!created.data.aceitos?.includes(product.id))return cases;
  const productRow=(await pool.query("select updated_by from public.synced_records where record_id=$1 and entity='produto'",[productId])).rows[0];
  check('Portal/PG persistência usa usuário verificado',productRow?.updated_by===uid(1));
  const replay=await save(product);
  const versions=(await pool.query('select count(*)::int as count from public.record_versions where record_id=$1',[productId])).rows[0].count;
  check('Portal/PG replay mantém uma única versão',replay.status===200&&replay.data.aceitos?.includes(product.id)&&versions===1);
  const update=change('produto',productId,{...productBody,nome:'Produto manual atualizado'},'atualizacao',1);
  const updated=await save(update);
  check('Portal/PG atualização usa versão base sem perder o contrato',updated.status===200&&updated.data.aceitos?.includes(update.id));
  const stale=await save(change('produto',productId,{...productBody,nome:'Stale fixture'},'atualizacao',1));
  check('Portal/PG versão antiga retorna conflito sem sobrescrever',stale.status===409&&stale.data.recusados?.some(row=>row.motivo==='VERSAO_CONFLITANTE'));
  const audit=(await pool.query('select count(*)::int as count,bool_and(actor_id=$2::uuid) as own from public.audit_events where record_id=$1',[productId,uid(1)])).rows[0];
  check('Portal/PG criação e atualização mantêm auditoria idempotente do ator verificado',audit.count===2&&audit.own===true);
  const injected=await save({...product,id:randomUUID(),autorId:uid(4)});
  const csrf=await post('/v1/portal/alteracao',{...product,id:randomUUID()},{'x-csrf-token':'different-fixture'});
  check('Portal/PG rejeita ator externo e CSRF incorreto',injected.status===400&&csrf.status===403);
  const foreign=await save(change('produto',randomUUID(),{...productBody,unidadeId:uid(21)}));
  check('Portal/PG criação não alcança unidade de outra empresa',foreign.status===403&&foreign.data.recusados?.some(row=>row.motivo==='SEM_PERMISSAO'));
  const date=(await pool.query('select ((statement_timestamp() at time zone time_zone)::date+5)::text as date from public.units where id=$1',[uid(12)])).rows[0].date;
  const range=await post('/v1/portal/lotes/faixa',{unidadeId:uid(12),deviceId:randomUUID(),data:date,requestId:randomUUID()});
  check('Portal/PG reserva usa cookie e fuso autoritativo',range.status===200&&range.data.timeZone==='America/Sao_Paulo');
  if(range.status!==200)return cases;
  const lotId=randomUUID();
  const lotBody={id:lotId,unidadeId:uid(12),produtoId:productId,nomeDoProduto:'Produto manual atualizado',
    codigo:`L-${date.slice(8,10)}${date.slice(5,7)}-${String(range.data.inicio).padStart(range.data.inicio>99?3:2,'0')}`,
    reservaId:range.data.reservaId,manipuladoEmIso:date,venceEmIso:date,conservacao:'RESFRIADO',regra:{},regraSugerida:false,
    quantidade:1,unidadeDeMedida:'UNIDADE',autorId:uid(4),autorNome:'Foreign fixture author',etiquetasImpressas:0,criadoEmMillis:Date.now()};
  const lot=change('lote',lotId,lotBody),issued=await save(lot);
  check('Portal/PG lote manual com prova de faixa é aceito',issued.status===200&&issued.data.aceitos?.includes(lot.id));
  const stored=(await pool.query("select body,updated_by from public.synced_records where record_id=$1 and entity='lote'",[lotId])).rows[0];
  check('Portal/PG lote preserva datas e regra vazia, com autoria verificada',stored?.updated_by===uid(1)
    &&stored.body.autorId===uid(1)&&stored.body.autorNome!=='Foreign fixture author'
    &&stored.body.manipuladoEmIso===date&&stored.body.venceEmIso===date&&Object.keys(stored.body.regra).length===0);
  const snapshot=await fetch(base+'/v1/portal/snapshot',{headers:{origin,cookie:cookies}});
  const snapshotData=await snapshot.json(),projected=snapshotData.dados?.lots?.find(row=>row._recordId===lotId);
  check('Portal/PG consulta não inventa regra nem altera a validade manual',snapshot.status===200&&projected?.validityOrigin==='ORIGEM_INDISPONIVEL'
    &&projected.prepared===date&&projected.expires===date&&projected.timeZone===range.data.timeZone);
  return cases;
}
