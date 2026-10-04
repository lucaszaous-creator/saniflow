import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const source=await readFile(new URL('../../site/portal/portal-api.js',import.meta.url),'utf8');
const scope={accountId:randomUUID(),unidadeId:randomUUID(),data:'2026-10-03'};
const storage=()=>{
  const values=new Map();return {getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value),values};
};
const locks=()=>{
  const jobs=new Map();return {request:(key,action)=>{
    const job=(jobs.get(key)||Promise.resolve()).catch(()=>{}).then(action);jobs.set(key,job);
    return job.finally(()=>{if(jobs.get(key)===job)jobs.delete(key);});
  }};
};
const browser=({localStorage=storage(),sharedLocks,fetchImplementation})=>{
  const window={};
  runInNewContext(source,{window,location:{origin:'https://app.bopra.example'},localStorage,navigator:{locks:sharedLocks},crypto:{randomUUID},Headers,AbortSignal,Map,
    fetch:fetchImplementation});
  return window.SaniflowPortalApi;
};
const allocator=()=>{
  const requests=[],reservations=new Map();let next=1;
  const fetchImplementation=async(url,options)=>{
    assert.equal(url,'https://app.bopra.example/v1/portal/lotes/faixa');
    assert.equal(options.credentials,'include');assert.equal(new Headers(options.headers).get('authorization'),null);
    const body=JSON.parse(options.body);requests.push(body);
    if(!reservations.has(body.requestId)){
      reservations.set(body.requestId,{reservaId:randomUUID(),unidadeId:body.unidadeId,data:body.data,inicio:next,fim:next+98,timeZone:'America/Sao_Paulo'});next+=99;
    }
    await new Promise(resolve=>setTimeout(resolve,5));
    return Response.json(reservations.get(body.requestId));
  };
  return {requests,fetchImplementation};
};

test('portal consome uma faixa atomicamente entre abas e usa o próximo código após reload',async()=>{
  const localStorage=storage(),sharedLocks=locks(),allocation=allocator();
  const first=browser({localStorage,sharedLocks,...allocation}),second=browser({localStorage,sharedLocks,...allocation});
  const codes=await Promise.all([first.allocateLotCode(scope),second.allocateLotCode(scope),first.allocateLotCode(scope)]);
  assert.equal(new Set(codes.map(item=>item.codigo)).size,3);
  assert.equal(new Set(codes.map(item=>item.reservaId)).size,1);
  assert.equal(allocation.requests.length,1);
  const reloaded=browser({localStorage,sharedLocks,...allocation});
  assert.equal((await reloaded.allocateLotCode(scope)).codigo,'L-0310-04');
  assert.ok([...localStorage.values.values()].every(value=>!value.includes('access_token')&&!value.includes('refresh_token')));
});

test('portal mantém requestId após perder resposta, e isola faixa por usuário/unidade/data',async()=>{
  const localStorage=storage(),sharedLocks=locks(),allocation=allocator();let lose=true;
  const api=browser({localStorage,sharedLocks,fetchImplementation:async(...args)=>{
    const response=await allocation.fetchImplementation(...args);if(lose){lose=false;throw new Error('Lost fixture response');}return response;
  }});
  await assert.rejects(api.allocateLotCode(scope));
  assert.equal((await api.allocateLotCode(scope)).codigo,'L-0310-01');
  assert.equal(allocation.requests[0].requestId,allocation.requests[1].requestId);
  const own=await api.allocateLotCode(scope),other=await api.allocateLotCode({...scope,accountId:randomUUID()});
  assert.notEqual(own.reservaId,other.reservaId);
  const otherUnit=await api.allocateLotCode({...scope,unidadeId:randomUUID()});assert.notEqual(own.reservaId,otherUnit.reservaId);
});

test('sem Web Locks cada página reserva faixa separada e serializa pedidos dentro da página',async()=>{
  const allocation=allocator();
  const a=browser(allocation),b=browser(allocation);
  const results=await Promise.all([a.allocateLotCode(scope),a.allocateLotCode(scope),b.allocateLotCode(scope)]);
  assert.equal(new Set(results.map(item=>item.codigo)).size,3);
  assert.equal(allocation.requests.length,2);
  assert.equal(results[0].reservaId,results[1].reservaId);assert.notEqual(results[0].reservaId,results[2].reservaId);
});

test('portal falha fechada se não conseguir persistir o consumo compartilhado',async()=>{
  const allocation=allocator(),localStorage={getItem:()=>null,setItem:()=>{throw new Error('Fixture storage unavailable');}};
  const api=browser({localStorage,sharedLocks:locks(),...allocation});
  await assert.rejects(api.allocateLotCode(scope),/guardar a reserva/);
  assert.equal(allocation.requests.length,0);
});

test('portal não entrega código se a quota estourar após reservar e reload repete o requestId sem reutilizar código emitido',async()=>{
  const backing=storage(),allocation=allocator(),sharedLocks=locks();let writes=0,fail=true;
  const localStorage={getItem:backing.getItem,setItem:(key,value)=>{
    if(fail&&++writes===2)throw new Error('Fixture disk full after reservation');
    backing.setItem(key,value);
  }};
  const first=browser({localStorage,sharedLocks,...allocation});
  await assert.rejects(first.allocateLotCode(scope),/guardar a reserva/);
  assert.equal(allocation.requests.length,1);
  fail=false;
  const reloaded=browser({localStorage,sharedLocks,...allocation});
  const recovered=await reloaded.allocateLotCode(scope);
  assert.equal(recovered.codigo,'L-0310-01');
  assert.equal(allocation.requests[0].requestId,allocation.requests[1].requestId);
  const anotherReload=browser({localStorage,sharedLocks,...allocation});
  assert.equal((await anotherReload.allocateLotCode(scope)).codigo,'L-0310-02');
});

test('portal nunca usa cópia em memória atrasada se armazenamento compartilhado ficar indisponível ou for apagado',async()=>{
  const backing=storage(),allocation=allocator(),sharedLocks=locks();let unavailable=false;
  const localStorage={getItem:key=>{
    if(unavailable)throw new Error('Fixture read failure');
    return backing.getItem(key);
  },setItem:backing.setItem};
  const first=browser({localStorage,sharedLocks,...allocation}),second=browser({localStorage,sharedLocks,...allocation});
  assert.equal((await first.allocateLotCode(scope)).codigo,'L-0310-01');
  assert.equal((await second.allocateLotCode(scope)).codigo,'L-0310-02');
  unavailable=true;
  await assert.rejects(first.allocateLotCode(scope),/ler a reserva/);
  assert.equal(allocation.requests.length,1);
  unavailable=false;backing.values.clear();
  const next=await first.allocateLotCode(scope);
  assert.equal(next.codigo,'L-0310-100');
  assert.equal(allocation.requests.length,2);
});
