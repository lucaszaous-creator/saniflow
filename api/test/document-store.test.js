import test from 'node:test';
import assert from 'node:assert/strict';
import { documentStoreConfiguration,postgresDocumentStore } from '../src/document-store.js';

const local={NODE_ENV:'test',DOCUMENT_DATABASE_URL:'postgres://saniflow_document_validator:fixture@127.0.0.1/test'};
test('document approval is disabled without a dedicated DSN and never accepts another DB role',()=>{
  assert.equal(documentStoreConfiguration({}),null);
  assert.equal(postgresDocumentStore({}),null);
  for(const value of ['sensitive-raw-value','postgres://postgres:fixture@localhost/db',
    local.DOCUMENT_DATABASE_URL+'?user=postgres',local.DOCUMENT_DATABASE_URL+'?sslmode=disable',
    'postgres://saniflow_document_validator:fixture@remote.invalid/db']){
    assert.throws(()=>documentStoreConfiguration({...local,DOCUMENT_DATABASE_URL:value}),error=>!error.message.includes(value));
  }
});
test('document approval uses bound parameters and verifies TLS in production',async()=>{
  const calls=[];
  class Pool{
    constructor(options){calls.push({options});}
    on(){}
    async query(sql,parameters){calls.push({sql,parameters});return {rows:[{approved:true}]};}
    async end(){calls.push({closed:true});}
  }
  const store=postgresDocumentStore({...local,NODE_ENV:'production',DOCUMENT_DATABASE_CA_PEM:'fixture CA'},{Pool});
  const approval={actorId:'actor',organizationId:'organization',unitId:'unit',recordId:'record',
    path:"object'; DROP TABLE users;--",sha256:'0'.repeat(64),sessionId:'session'};
  await store.approve(approval);await store.close();
  assert.deepEqual(calls[0].options.ssl,{rejectUnauthorized:true,ca:'fixture CA'});
  assert.equal(calls[0].options.statement_timeout,8000);
  assert.equal(calls[0].options.max,3);
  assert.equal(calls[1].sql.includes(approval.path),false);
  assert.deepEqual(calls[1].parameters,Object.values(approval));
  assert.equal(calls[2].closed,true);
});
test('document approval fails closed on missing confirmation and invalid digest',async()=>{
  class Pool{on(){}async query(){return {rows:[{approved:false}]};}}
  const store=postgresDocumentStore(local,{Pool});
  await assert.rejects(store.approve({sha256:'bad'}),/Hash/);
  await assert.rejects(store.approve({sha256:'0'.repeat(64)}),/Sessão/);
  await assert.rejects(store.approve({sha256:'0'.repeat(64),sessionId:'session'}),/aprovação/);
});
