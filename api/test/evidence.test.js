import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import jpeg from 'jpeg-js';
import { buildApp } from './support/legacy-server.js';
import { validatedJpeg } from '../src/image-validation.js';
import { evidenceStoreConfiguration, postgresEvidenceStore } from '../src/evidence-store.js';

const uid=n=>`00000000-0000-0000-0000-${Number(n).toString(16).padStart(12,'0')}`;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const bytes=Buffer.from(jpeg.encode({width:8,height:8,data:Buffer.alloc(8*8*4,180)},80).data);
const expires=Math.floor(Date.now()/1000)+3600;
const token=n=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:uid(n),session_id:uid(500+n),exp:expires})).toString('base64url')+'.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const env={NODE_ENV:'production',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLIC_KEY:'sb_publishable_test',WEB_ORIGINS:'https://app.bopra.example'};
const body={unidadeId:uid(11),visitaId:uid(101),tipo:'image/jpeg',capturadoEmMillis:1780000000000,sha256:hash(bytes),conteudo:bytes.toString('base64')};

async function fixture(t,{disabled=false,uploadError=false,approvalError=false,reserveCode,approvalCode}={}){
  let reservation,uploads=0,approvals=0,reservations=0,authRequests=0,content;
  const store={
    async reserve(args){
      reservations++;
      if(reserveCode)throw Object.assign(new Error('private database text'),{code:reserveCode});
      if(args.actorId!==uid(1)||args.unitId!==uid(11)||args.visitId!==uid(101))throw Object.assign(new Error('private database text'),{code:'42501'});
      if(reservation&&reservation.sha256!==args.sha256)throw Object.assign(new Error('private database text'),{code:'23505'});
      reservation??={organizationId:uid(10),unitId:args.unitId,visitId:args.visitId,id:args.id,path:`${uid(10)}/${args.unitId}/${args.visitId}/${'a'.repeat(32)}.jpg`,sha256:args.sha256,size:args.size,approved:false};
      return {...reservation};
    },
    async approve(args){approvals++;assert.equal(args.path,reservation.path);if(approvalCode)throw Object.assign(new Error('private database text'),{code:approvalCode});if(approvalError)throw new Error('private database text');reservation.approved=true;}
  };
  const fetchImplementation=async(input,options={})=>{
    const url=new URL(input instanceof Request?input.url:input);
    const headers=new Headers(options.headers);
    const actor=headers.get('authorization')===`Bearer ${token(1)}`?1:headers.get('authorization')===`Bearer ${token(4)}`?4:null;
    const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
    if(url.pathname==='/auth/v1/user'){authRequests++;return actor?json({id:uid(actor),email:`test${actor}@example.invalid`}):json({message:'invalid'},401);}
    if(url.pathname==='/rest/v1/rpc/evidence_metadata')return json(actor===1&&reservation?.approved?reservation:null);
    if(url.pathname.startsWith('/storage/v1/object/')){
      if(options.method==='POST'){uploads++;if(uploadError)return json({statusCode:403,message:'denied'},403);content=Buffer.from(options.body);return json({Key:reservation.path});}
      return content?new Response(content,{headers:{'content-type':'image/jpeg'}}):json({message:'not found'},404);
    }
    return json({message:'unavailable'},503);
  };
  const app=await buildApp({env,logger:false,fetchImplementation,evidenceStoreImplementation:disabled?null:store});
  t.after(()=>app.close());
  const send=(n=1,payload=body,id=uid(201))=>app.inject({method:'POST',url:`/v1/anexos/${id}/arquivo`,headers:{authorization:`Bearer ${token(n)}`},payload});
  const get=(n=1)=>app.inject({method:'GET',url:`/v1/anexos/${uid(201)}/arquivo`,headers:{authorization:`Bearer ${token(n)}`}});
  return {app,send,get,counts:()=>({uploads,approvals}),reserveCount:()=>reservations,authCount:()=>authRequests,tamper:()=>{content=Buffer.from(content);content[10]^=1;}};
}

test('JPEG decoder verifies every byte and rejects fake JPEG, mismatch, truncation and oversized dimensions',async()=>{
  assert.deepEqual(await validatedJpeg(body.conteudo,body.sha256),bytes);
  const fake=Buffer.from([255,216,1,2,3,255,217]);
  await assert.rejects(validatedJpeg(fake.toString('base64'),hash(fake)),{statusCode:400});
  await assert.rejects(validatedJpeg(body.conteudo,'f'.repeat(64)),{statusCode:400});
  await assert.rejects(validatedJpeg(bytes.subarray(0,-2).toString('base64'),hash(bytes.subarray(0,-2))),{statusCode:400});
  const bomb=Buffer.from(bytes),frame=bomb.indexOf(Buffer.from([255,192]));assert.ok(frame>0);bomb.writeUInt16BE(65535,frame+5);bomb.writeUInt16BE(65535,frame+7);
  await assert.rejects(validatedJpeg(bomb.toString('base64'),hash(bomb)),{statusCode:400});
});

test('evidence worker rejects universal roles and binds every parameter with verified TLS',async()=>{
  assert.equal(evidenceStoreConfiguration({}),null);
  assert.throws(()=>evidenceStoreConfiguration({EVIDENCE_DATABASE_URL:'postgresql://postgres:fake@localhost/test'}));
  assert.throws(()=>evidenceStoreConfiguration({EVIDENCE_DATABASE_URL:'postgresql://saniflow_evidence_validator:fake@remote.example/test'}));
  const queries=[];let config;
  class Pool{constructor(value){config=value;}on(){}async query(sql,values){queries.push({sql,values});return {rows:[{reservation:{id:uid(201)},approved:{approved:true}}]};}async end(){}}
  const store=postgresEvidenceStore({NODE_ENV:'production',EVIDENCE_DATABASE_URL:'postgresql://saniflow_evidence_validator:fake@db.example/test'},{Pool});
  const args={actorId:uid(1),sessionId:uid(501),unitId:uid(11),visitId:uid(101),id:uid(201),sha256:body.sha256,size:bytes.length,capturedMillis:body.capturadoEmMillis,path:`${uid(10)}/${uid(11)}/${uid(101)}/${'a'.repeat(32)}.jpg`};
  await store.reserve(args);await store.approve(args);
  assert.equal(config.ssl.rejectUnauthorized,true);assert.equal(config.max,3);
  assert.deepEqual(queries[0].values,[args.actorId,args.sessionId,args.unitId,args.visitId,args.id,args.sha256,args.size,args.capturedMillis]);
  assert.deepEqual(queries[1].values,[args.id,args.actorId,args.sessionId,args.sha256,args.size,args.path]);assert.ok(queries.every(q=>!q.sql.includes(args.sha256)&&!q.sql.includes(args.path)));
  await store.close();
});

test('evidence upload confirms identity/hash, serves exact bytes and replays without another upload',async t=>{
  const f=await fixture(t),uploaded=await f.send();assert.equal(uploaded.statusCode,201,uploaded.body);assert.equal(uploaded.json().id,uid(201));assert.equal(uploaded.json().sha256,body.sha256);
  const read=await f.get();assert.equal(read.statusCode,200,read.body);assert.deepEqual(read.rawPayload,bytes);assert.equal(read.headers['x-saniflow-file-revision'],body.sha256);assert.equal(read.headers['cache-control'],'no-store');
  assert.equal((await f.send()).statusCode,200);assert.deepEqual(f.counts(),{uploads:1,approvals:1});
});

test('evidence refuses foreign actor, malformed contracts and unauthenticated or unprotected web upload',async t=>{
  const f=await fixture(t);
  assert.equal((await f.send(4)).statusCode,403);
  assert.equal((await f.app.inject({method:'GET',url:`/v1/anexos/${uid(201)}/arquivo`})).statusCode,401);
  assert.equal((await f.app.inject({method:'POST',url:`/v1/anexos/${uid(201)}/arquivo`,headers:{origin:'https://app.bopra.example'},payload:body})).statusCode,403);
  assert.equal((await f.send(1,{...body,organizationId:uid(10)})).statusCode,400);
  assert.equal((await f.send(1,{...body,tipo:'image/svg+xml'})).statusCode,400);
  assert.equal((await f.send(1,{...body,capturadoEmMillis:'1780000000000'})).statusCode,400);
  assert.equal((await f.get(4)).statusCode,404);assert.deepEqual(f.counts(),{uploads:0,approvals:0});
});

test('upload and approval failures preserve quarantine and never confirm success',async t=>{
  const upload=await fixture(t,{uploadError:true}),response=await upload.send();assert.equal(response.statusCode,409);assert.equal(upload.counts().approvals,0);
  const approval=await fixture(t,{approvalError:true}),failed=await approval.send();assert.equal(failed.statusCode,503);assert.ok(!failed.body.includes('private'));assert.equal((await approval.get()).statusCode,404);
});

test('evidence rejects changed bytes on download and disabled storage fails closed',async t=>{
  const f=await fixture(t);await f.send();f.tamper();assert.equal((await f.get()).statusCode,503);
  const disabled=await fixture(t,{disabled:true});assert.equal((await disabled.send()).statusCode,503);
});

test('evidence canonicalizes uppercase UUIDs and checks session once before reading the body',async t=>{
  const f=await fixture(t);
  const response=await f.send(1,{...body,unidadeId:body.unidadeId.toUpperCase(),visitaId:body.visitaId.toUpperCase()},uid(201).toUpperCase());
  assert.equal(response.statusCode,201,response.body);assert.equal(response.json().id,uid(201));assert.equal(f.authCount(),1);
});

test('unauthenticated malformed body is rejected before JSON parsing and reserving upload capacity',async t=>{
  const f=await fixture(t);
  const response=await f.app.inject({method:'POST',url:`/v1/anexos/${uid(201)}/arquivo`,headers:{'content-type':'application/json'},payload:'malformed json'});
  assert.equal(response.statusCode,403);assert.equal(f.authCount(),0);assert.equal(f.reserveCount(),0);
  assert.equal((await f.send()).statusCode,201);
});

test('foreign tenant is rejected before image decode and invalid JPEG never uploads or approves',async t=>{
  const f=await fixture(t),fake=Buffer.from([255,216,1,2,3,255,217]),payload={...body,sha256:hash(fake),conteudo:fake.toString('base64')};
  // Decoding these bytes would be 400. The authoritative parent check comes first.
  assert.equal((await f.send(4,payload)).statusCode,403);
  assert.equal((await f.send(1,payload)).statusCode,400);
  assert.deepEqual(f.counts(),{uploads:0,approvals:0});
});

test('metadata reuse, quota and path races produce conflict, and capture date follows SQL bounds',async t=>{
  for(const reserveCode of ['22023','54000']){
    const f=await fixture(t,{reserveCode});assert.equal((await f.send()).statusCode,409);assert.deepEqual(f.counts(),{uploads:0,approvals:0});
  }
  const race=await fixture(t,{approvalCode:'40001'});assert.equal((await race.send()).statusCode,409);assert.equal((await race.get()).statusCode,404);
  const invalid=await fixture(t);assert.equal((await invalid.send(1,{...body,capturadoEmMillis:4102444800001})).statusCode,400);assert.equal(invalid.reserveCount(),0);
});
