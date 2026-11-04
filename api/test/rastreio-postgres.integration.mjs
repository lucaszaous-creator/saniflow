import {randomUUID} from 'node:crypto';

// QR da etiqueta (20261104100000_rastreio_do_lote) no PostgreSQL de verdade:
// o resumo público só traz o que a etiqueta imprime e só o anon o chama; o
// histórico respeita can_read_record (unidade, módulo e organização). Tudo numa
// transação desfeita no fim, para não mexer nas contagens das outras checagens.
export async function runLotTracePostgresChecks({pool,uid}){
  const cases=[],check=(teste,condition,detalhe)=>cases.push({teste,passou:Boolean(condition),...(detalhe?{detalhe}:{})});
  const client=await pool.connect();
  const lote=uid(870001),movimento=uid(870002),filho=uid(870003);
  const como=async(role,actor,sql,params)=>{
    await client.query('reset role');
    if(actor)await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [actor,JSON.stringify({sub:actor,session_id:uid(Number(BigInt('0x'+actor.replaceAll('-','')))+500000)})]);
    await client.query(`set local role ${role}`);
    try{await client.query('savepoint consulta');const r=(await client.query(sql,params)).rows[0]?.value;await client.query('release savepoint consulta');return {value:r};}
    catch(error){await client.query('rollback to savepoint consulta');return {error};}
  };
  try{
    await client.query('begin');
    // A linha aponta para a versão que a criou (synced_records_last_change_fk), como a gravação faz.
    const insert=async(record,entity,body)=>{
      const change=randomUUID();
      await client.query(`insert into public.record_versions(organization_id,unit_id,entity,record_id,version,change_id,change_type,body,submitted_body,is_deleted,actor_id,client_created_at,request_hash)
        values($1,$2,$3,$4,1,$5,'criacao',$6,$6,false,$7,now(),repeat('a',64))`,[uid(10),uid(11),entity,record,change,body,uid(1)]);
      await client.query(`insert into public.synced_records(organization_id,unit_id,entity,record_id,version,body,last_change_id,updated_by)
        values($1,$2,$3,$4,1,$5,$6,$7)`,[uid(10),uid(11),entity,record,body,change,uid(1)]);
    };
    await insert(lote,'lote',{id:lote,unidadeId:uid(11),nomeDoProduto:'Molho fictício',codigo:'RASTREIO-PG-CONGELADO',conservacao:'CONGELADO',
      manipuladoEmIso:'2026-11-04T14:20',venceEmIso:'2027-02-02T23:59',autorNome:'Pessoa fictícia',quantidade:4,etiquetasImpressas:2});
    await insert(movimento,'movimento_de_lote',{id:movimento,loteId:lote,unidadeId:uid(11),tipo:'ETIQUETA_EMITIDA',detalhe:'Etiqueta em PDF · 2 cópias',autorNome:'Pessoa fictícia',emMillis:1793800000000});
    await insert(filho,'lote',{id:filho,unidadeId:uid(11),nomeDoProduto:'Molho fictício',codigo:'RASTREIO-PG-DESCONGELADO',conservacao:'DESCONGELAMENTO',
      manipuladoEmIso:'2026-11-10T08:00',venceEmIso:'2026-11-11T08:00',autorNome:'Pessoa fictícia',loteDeOrigemId:lote,congeladoEmIso:'2026-11-04T14:20'});

    const publico=await como('anon',null,'select public.public_lot_summary($1) as value',[lote]);
    check('Rastreio/PG resumo público traz produto, lote, unidade e validade',publico.value?.produto==='Molho fictício'&&publico.value?.codigo==='RASTREIO-PG-CONGELADO'
      &&String(publico.value?.unidade).startsWith('Unidade A')&&publico.value?.venceEmIso==='2027-02-02T23:59'&&publico.value?.baixado===false,JSON.stringify(publico.value??publico.error?.message));
    check('Rastreio/PG resumo público não traz nome de pessoa',publico.value&&!JSON.stringify(publico.value).includes('Pessoa'));
    check('Rastreio/PG resumo público de lote inexistente é nulo',(await como('anon',null,'select public.public_lot_summary($1) as value',[uid(870999)])).value===null);
    check('Rastreio/PG anon não lê o histórico',(await como('anon',null,'select public.portal_lot_history($1) as value',[lote])).error?.code==='42501');

    const rt=await como('authenticated',uid(1),'select public.portal_lot_history($1) as value',[lote]);
    check('Rastreio/PG RT vê quem etiquetou e o lote descongelado',rt.value?.autorNome==='Pessoa fictícia'
      &&rt.value?.movimentos?.length===1&&rt.value.movimentos[0].autorNome==='Pessoa fictícia'
      &&rt.value?.derivados?.[0]?.loteId===filho,JSON.stringify(rt.value??rt.error?.message));
    const origem=await como('authenticated',uid(1),'select public.portal_lot_history($1) as value',[filho]);
    check('Rastreio/PG lote descongelado aponta para a origem',origem.value?.origem?.loteId===lote);
    check('Rastreio/PG cozinha sem validades não lê o histórico',(await como('authenticated',uid(3),'select public.portal_lot_history($1) as value',[lote])).value===null);
    check('Rastreio/PG outra organização não lê o histórico',(await como('authenticated',uid(4),'select public.portal_lot_history($1) as value',[lote])).value===null);
  }catch(error){
    check('Rastreio/PG checagens executadas',false,error.message);
  }finally{
    await client.query('rollback').catch(()=>{});
    client.release();
  }
  return cases;
}
