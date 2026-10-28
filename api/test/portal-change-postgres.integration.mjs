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

  // C1: a resposta da criação se perde e o portal salva de novo com o mesmo
  // registroId e o mesmo corpo, mas outro id de mudança. Duas ao mesmo tempo:
  // as duas respondem 200 com o próprio id em `aceitos`, e só uma tem efeito.
  const effects=async(entity,id)=>(await pool.query(`select
      (select count(*)::int from public.record_versions where entity=$1 and record_id=$2) as versions,
      (select count(*)::int from public.synced_records where entity=$1 and record_id=$2) as records,
      (select count(*)::int from public.audit_events where entity=$1 and record_id=$2) as audit`,[entity,id])).rows[0];
  const repeatedId=randomUUID(),repeatedBody={unidadeId:uid(12),nome:'Produto C1 repetido',ativo:true,regras:{}};
  const pair=[change('produto',repeatedId,repeatedBody),change('produto',repeatedId,repeatedBody)];
  const concurrent=await Promise.all(pair.map(save));
  const once=await effects('produto',repeatedId);
  check('Portal/PG C1 duas criações idênticas simultâneas: as duas 200 e aceitas, uma versão, um registro, uma auditoria',
    concurrent.every((response,index)=>response.status===200&&response.data.aceitos?.includes(pair[index].id)&&!response.data.recusados?.length)
    &&once.versions===1&&once.records===1&&once.audit===1);
  const lost=change('produto',repeatedId,repeatedBody),again=await save(lost);
  check('Portal/PG C1 reenvio idêntico depois da resposta perdida é "já aplicado" sem nova versão',
    again.status===200&&again.data.aceitos?.includes(lost.id)&&JSON.stringify(await effects('produto',repeatedId))===JSON.stringify(once));
  const differentChange=change('produto',repeatedId,{...repeatedBody,nome:'Produto C1 com outro corpo'}),different=await save(differentChange);
  const kept=(await pool.query("select body->>'nome' as nome from public.synced_records where entity='produto' and record_id=$1",[repeatedId])).rows[0];
  check('Portal/PG C1 mesmo registroId com corpo diferente continua recusado sem sobrescrever',
    different.status===422&&different.data.recusados?.some(row=>row.id===differentChange.id&&row.motivo==='REGISTRO_JA_EXISTE')
    &&kept?.nome==='Produto C1 repetido'&&JSON.stringify(await effects('produto',repeatedId))===JSON.stringify(once));

  // C1 na medição, que o servidor completa com a faixa do equipamento.
  const equipmentId=randomUUID(),equipment=change('equipamento',equipmentId,{id:equipmentId,unidadeId:uid(12),nome:'Câmara C1 PG',minimo:0,maximo:5,turnos:['MANHA'],ativo:true});
  const equipmentSaved=await save(equipment);
  check('Portal/PG C1 equipamento para a medição repetida é aceito',equipmentSaved.status===200&&equipmentSaved.data.aceitos?.includes(equipment.id));
  const readingId=randomUUID(),readingBody={id:readingId,unidadeId:uid(12),equipamentoId:equipmentId,nomeDoEquipamento:'Câmara C1 PG',minimo:0,maximo:5,
    leitura:3.3,turno:'MANHA',emMillis:Date.now(),dentroDaFaixa:true,autorId:uid(1),autorNome:'Fixture'};
  const readings=[change('medicao',readingId,readingBody),change('medicao',readingId,readingBody)];
  const readingResponses=await Promise.all(readings.map(save));
  const reading=await effects('medicao',readingId);
  check('Portal/PG C1 duas medições idênticas simultâneas: as duas aceitas, uma leitura gravada',
    readingResponses.every((response,index)=>response.status===200&&response.data.aceitos?.includes(readings[index].id))
    &&reading.versions===1&&reading.records===1&&reading.audit===1);
  const otherReading=change('medicao',readingId,{...readingBody,leitura:4.4}),otherSaved=await save(otherReading);
  check('Portal/PG C1 medição com o mesmo id e outra leitura continua recusada',otherSaved.status===422
    &&otherSaved.data.recusados?.some(row=>row.motivo==='REGISTRO_JA_EXISTE')&&JSON.stringify(await effects('medicao',readingId))===JSON.stringify(reading));

  // T1, T4 e T5 da rodada de 28/10/2026 pela rota HTTP do portal: a medição com
  // acaoCorretiva não escapa da faixa do servidor, a autoria da ação vem da
  // sessão e a validade do lote não é estendida.
  const equipmentIdT=randomUUID();
  const equipmentT=await save(change('equipamento',equipmentIdT,{unidadeId:uid(12),nome:'Câmara portal T1',ativo:true,turnos:['MANHA'],minimo:0,maximo:5}));
  check('Portal/PG gestora cadastra equipamento 0 a 5 °C',equipmentT.status===200);
  const readingT=(id,extra)=>change('medicao',id,{unidadeId:uid(12),equipamentoId:equipmentIdT,nomeDoEquipamento:'Câmara portal T1',leitura:20,
    turno:'MANHA',emMillis:Date.now(),acaoCorretiva:'Porta regulada',acaoCorretivaEmMillis:Date.now(),
    acaoAutorId:uid(4),acaoAutorNome:'Fiscal da Vigilância Sanitária',...extra});
  const forgedRange=await save(readingT(randomUUID(),{minimo:-100,maximo:300,dentroDaFaixa:true}));
  check('Portal/PG T1 recusa faixa inventada na medição com ação corretiva',forgedRange.status===422
    &&forgedRange.data.recusados?.some(row=>row.motivo==='MEDICAO_FAIXA_DIVERGENTE'));
  const readingIdT=randomUUID(),realRange=await save(readingT(readingIdT,{minimo:0,maximo:5,dentroDaFaixa:false}));
  const reading20=(await pool.query("select body from public.synced_records where record_id=$1 and entity='medicao'",[readingIdT])).rows[0]?.body;
  check('Portal/PG T1 e T4 aceitam a faixa real e gravam a autoria da ação pela sessão',realRange.status===200
    &&reading20?.dentroDaFaixa===false&&reading20.acaoAutorId===uid(1)&&reading20.acaoAutorNome!=='Fiscal da Vigilância Sanitária');
  const extended=await save(change('lote',lotId,{unidadeId:uid(12),venceEmIso:'2099-12-31'},'atualizacao',1));
  const lotAfter=(await pool.query("select body from public.synced_records where record_id=$1 and entity='lote'",[lotId])).rows[0]?.body;
  check('Portal/PG T5 recusa estender a validade do lote',extended.status===422
    &&extended.data.recusados?.some(row=>row.motivo==='LOTE_VALIDADE_IMUTAVEL')&&lotAfter?.venceEmIso===date);
  return cases;
}
