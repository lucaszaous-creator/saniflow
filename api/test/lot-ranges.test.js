import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from './support/legacy-server.js';

const id=number=>`00000000-0000-0000-0000-${String(number).padStart(12,'0')}`;
const user={id:id(1),email:'fixture@example.invalid'};
const payload={unidadeId:id(2),deviceId:id(3),data:'2028-02-29',requestId:id(4)};
const bearer={authorization:'Bearer fixture-token-with-more-than-twenty-characters'};
async function setup(t,{sqlError,range,role='responsavelTecnica',authDenied=false}={}){
  const calls=[];
  const app=await buildApp({env:{NODE_ENV:'development',SUPABASE_URL:'http://127.0.0.1:54321',SUPABASE_PUBLIC_KEY:'sb_publishable_test'},logger:false,
    fetchImplementation:async(input,options)=>{
      const url=new URL(input instanceof Request?input.url:input);calls.push({path:url.pathname,body:options.body?JSON.parse(options.body):null});
      if(url.pathname==='/auth/v1/user')return new Response(JSON.stringify(authDenied?{code:'bad_jwt',message:'Invalid token'}:user),{status:authDenied?401:200,headers:{'content-type':'application/json'}});
      if(url.pathname==='/rest/v1/rpc/account_context')return Response.json({id:user.id,nome:'Fixture',perfil:role,organizacao:{id:id(10)}});
      assert.equal(url.pathname,'/rest/v1/rpc/reserve_lot_range');
      return new Response(JSON.stringify(sqlError?{code:sqlError,message:'PRIVATE_SQL_DETAIL'}:range||{reservaId:id(5),unidadeId:id(2),data:'2028-02-29',inicio:1,fim:99,timeZone:'America/Sao_Paulo'}),
        {status:sqlError?400:200,headers:{'content-type':'application/json'}});
    }});
  t.after(()=>app.close());
  return {app,calls};
}

test('reserva usa somente parâmetros permitidos e valida identidade antes do RPC',async t=>{
  const {app,calls}=await setup(t);
  const response=await app.inject({method:'POST',url:'/v1/lotes/faixa',headers:bearer,payload});
  assert.equal(response.statusCode,200);
  assert.deepEqual(response.json(),{reservaId:id(5),unidadeId:id(2),data:'2028-02-29',inicio:1,fim:99,timeZone:'America/Sao_Paulo'});
  assert.deepEqual(calls.map(call=>call.path),['/auth/v1/user','/rest/v1/rpc/account_context','/rest/v1/rpc/reserve_lot_range']);
  assert.deepEqual(calls[2].body,{p_unit_id:id(2),p_device_id:id(3),p_date:'2028-02-29',p_request_id:id(4)});
});

test('reserva normaliza UUID maiúsculo enviado pelo Swift',async t=>{
  const unit='AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA',device='BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',requestId='CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC';
  const {app,calls}=await setup(t,{range:{reservaId:id(5),unidadeId:unit.toLowerCase(),data:payload.data,inicio:1,fim:99,timeZone:'America/Sao_Paulo'}});
  const response=await app.inject({method:'POST',url:'/v1/lotes/faixa',headers:bearer,payload:{...payload,unidadeId:unit,deviceId:device,requestId}});
  assert.equal(response.statusCode,200);
  assert.deepEqual(calls[2].body,{p_unit_id:unit.toLowerCase(),p_device_id:device.toLowerCase(),p_date:payload.data,p_request_id:requestId.toLowerCase()});
});

test('reserva recusa sessão ausente ou inválida e cookie não substitui bearer',async t=>{
  for(const headers of [{},{cookie:'__Host-sf_access=fixture-session'}]){
    const {app,calls}=await setup(t);
    const response=await app.inject({method:'POST',url:'/v1/lotes/faixa',headers,payload});
    assert.equal(response.statusCode,401);assert.equal(calls.length,0);
  }
  const {app,calls}=await setup(t,{authDenied:true});
  assert.equal((await app.inject({method:'POST',url:'/v1/lotes/faixa',headers:bearer,payload})).statusCode,401);
  assert.equal(calls.length,1);
});

test('alias web exige origem, CSRF e cookies, e mantém a reserva fora do contrato bearer',async t=>{
  const {app,calls}=await setup(t);
  const token=[{alg:'HS256',typ:'JWT'},{sub:user.id,exp:Math.floor(Date.now()/1000)+3600},'fixture'].map(part=>
    Buffer.from(typeof part==='string'?part:JSON.stringify(part)).toString('base64url')).join('.');
  const headers={origin:'https://app.bopra.example',cookie:`__Host-sf_access=${token}; __Host-sf_refresh=012345abcdef; __Host-sf_csrf=fixture-csrf`,'x-csrf-token':'fixture-csrf'};
  for(const invalid of [{},{...headers,origin:'https://foreign.invalid'},{...headers,'x-csrf-token':'wrong'}]){
    assert.equal((await app.inject({method:'POST',url:'/v1/portal/lotes/faixa',headers:invalid,payload})).statusCode,403);
    assert.equal(calls.length,0);
  }
  const response=await app.inject({method:'POST',url:'/v1/portal/lotes/faixa',headers,payload});
  assert.equal(response.statusCode,200);assert.equal(response.json().reservaId,id(5));
  assert.equal(calls.at(-1).path,'/rest/v1/rpc/reserve_lot_range');
  assert.equal((await app.inject({method:'POST',url:'/v1/lotes/faixa',headers,payload})).statusCode,401);
});

test('reserva recusa calendário impossível, UUID inválido e campos de tenant/ator fornecidos pelo cliente',async t=>{
  const {app,calls}=await setup(t);
  for(const invalid of [{...payload,data:'2026-02-29'},{...payload,data:'2026-04-31'},{...payload,data:'0000-01-01'},
    {...payload,data:'2026-2-01'},{...payload,deviceId:'device-label'},{...payload,requestId:'request-label'},
    {...payload,organizationId:id(10)},{...payload,actorId:user.id}]){
    const response=await app.inject({method:'POST',url:'/v1/lotes/faixa',headers:bearer,payload:invalid});
    assert.equal(response.statusCode,400);assert.equal(calls.length,0);
  }
});

test('reserva preserva erros SQL seguros para sessão/escopo/esgotamento e falha fechada na infraestrutura',async t=>{
  for(const [sqlError,status] of [['28000',401],['42501',403],['54000',409],['40001',409],['23505',409],['22023',400],['XX000',503]]){
    const {app}=await setup(t,{sqlError,role:'cliente'});
    const response=await app.inject({method:'POST',url:'/v1/lotes/faixa',headers:bearer,payload});
    assert.equal(response.statusCode,status,sqlError);
    assert.ok(!response.body.includes('PRIVATE_SQL_DETAIL'));
  }
});

test('reserva falha fechada se resposta SQL trocar unidade/data ou exceder tamanho da faixa',async t=>{
  const valid={reservaId:id(5),unidadeId:id(2),data:'2028-02-29',inicio:1,fim:99,timeZone:'America/Sao_Paulo'};
  for(const range of [{...valid,unidadeId:id(22)},{...valid,data:'2028-03-01'},{...valid,inicio:0},
    {...valid,fim:100},{...valid,inicio:100,fim:99},{...valid,inicio:901,fim:1000},{...valid,reservaId:'not-a-uuid'},
    {...valid,timeZone:null},{...valid,timeZone:'invalid/Fixture'}]){
    const {app}=await setup(t,{range});
    assert.equal((await app.inject({method:'POST',url:'/v1/lotes/faixa',headers:bearer,payload})).statusCode,503);
  }
  const {app}=await setup(t,{range:{...valid,inicio:991,fim:999}});
  assert.equal((await app.inject({method:'POST',url:'/v1/lotes/faixa',headers:bearer,payload})).statusCode,200);
});
