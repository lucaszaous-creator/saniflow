import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFDict, PDFName, PDFString } from 'pdf-lib';
import { scopedFetch } from '../src/network.js';
import { accountLimiter } from '../src/account-limit.js';
import { validatedPdf } from '../src/pdf-validation.js';
import { buildApp } from './support/legacy-server.js';

test('fetch aceita somente destino fixo e proíbe redirects',async()=>{
  let calls=0;
  const fetch=scopedFetch('https://example.supabase.co',async(_input,options)=>{calls++;assert.equal(options.redirect,'error');return new Response('{}');});
  await fetch('https://example.supabase.co/auth/v1/user');
  for(const url of ['http://127.0.0.1/latest/meta-data','https://evil.example','https://user:password@example.supabase.co'])await assert.rejects(fetch(url));
  assert.equal(calls,1);
});

test('fetch cancela chamada demorada e respeita cancelamento do cliente',async()=>{
  const stalled=async(_input,{signal})=>new Promise((_resolve,reject)=>{
    if(signal.aborted)return reject(signal.reason);
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  });
  const hold=setTimeout(()=>{},1000);
  try{
    await assert.rejects(scopedFetch('https://example.supabase.co',stalled,{timeout:20})('https://example.supabase.co/rest/v1/units'),{name:'TimeoutError'});
    await assert.rejects(scopedFetch('https://example.supabase.co',stalled,{signal:AbortSignal.abort()})('https://example.supabase.co/rest/v1/units'),{name:'AbortError'});
  }finally{clearTimeout(hold);}
});

test('limite por conta compartilha caixa/espaços e libera após a janela',()=>{
  let clock=0;const headers={};
  const check=accountLimiter({max:2,windowMs:1000,capacity:3,now:()=>clock});
  const reply={header:(name,value)=>{headers[name]=value;}};
  check({body:{email:' pessoa@example.invalid '}},reply);
  check({body:{email:'PESSOA@example.invalid'}},reply);
  assert.throws(()=>check({body:{email:'pessoa@example.invalid'}},reply),{statusCode:429});
  assert.equal(headers['Retry-After'],'1');
  clock=1001;assert.doesNotThrow(()=>check({body:{email:'pessoa@example.invalid'}},reply));
});

test('rotas web e mobile compartilham as falhas da conta entre IPs, com espera progressiva',async t=>{
  let calls=0;
  const app=await buildApp({env:{NODE_ENV:'production',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLIC_KEY:'sb_publishable_test',WEB_ORIGINS:'https://app.bopra.example'},logger:false,
    fetchImplementation:async()=>{calls++;return new Response(JSON.stringify({msg:'Invalid credentials'}),{status:400,headers:{'content-type':'application/json'}});}});
  t.after(()=>app.close());
  const statuses=[];
  for(let i=0;i<8;i++){
    const response=await app.inject({method:'POST',url:i%2?'/v1/acesso/entrar':'/v1/web/acesso/entrar',remoteAddress:`192.0.2.${i+1}`,
      headers:{origin:'https://app.bopra.example'},payload:{email:'test@example.invalid',senha:'FakePassword123!'}});
    statuses.push(response.statusCode);
    if(response.statusCode===429){assert.equal(response.json().codigo,'AGUARDE');assert.ok(Number(response.headers['retry-after'])<=60);}
  }
  // Cinco falhas livres; a sexta liga a espera, e as seguintes (em sequência) esperam.
  assert.deepEqual(statuses,[401,401,401,401,401,401,429,429]);
  assert.equal(calls,6);
});

test('PDF válido é aceito; assinatura falsa, corrupção, extensão e base64 são recusadas',async()=>{
  const doc=await PDFDocument.create();doc.addPage();const bytes=Buffer.from(await doc.save());
  assert.equal((await validatedPdf(bytes.toString('base64'),'arquivo.PDF')).length,bytes.length);
  for(const [encoded,name] of [[Buffer.from('%PDF-1.7\n%%EOF').toString('base64'),'arquivo.pdf'],[bytes.toString('base64'),'arquivo.html'],[bytes.subarray(0,200).toString('base64'),'arquivo.pdf'],[bytes.toString('base64')+'!','arquivo.pdf']])await assert.rejects(validatedPdf(encoded,name),{statusCode:400});
});

test('PDF com JavaScript ou ação de abertura é recusado mesmo em objetos comprimidos',async()=>{
  for(const action of ['javascript','openAction']){
    const doc=await PDFDocument.create();doc.addPage();
    if(action==='javascript')doc.addJavaScript('script','app.alert("test")');
    else doc.catalog.set(PDFName.of('OpenAction'),PDFDict.withContext(doc.context));
    const bytes=Buffer.from(await doc.save({useObjectStreams:true}));
    await assert.rejects(validatedPdf(bytes.toString('base64'),'arquivo.pdf'),{statusCode:400});
  }
});

test('PDF recusa anexo de página sem catálogo EmbeddedFiles',async()=>{
  const doc=await PDFDocument.create(),page=doc.addPage();
  const embedded=doc.context.register(doc.context.flateStream(Buffer.from('arquivo interno'),{Type:PDFName.of('EmbeddedFile')}));
  const file=doc.context.register(doc.context.obj({Type:PDFName.of('Filespec'),F:PDFString.of('arquivo.txt'),EF:doc.context.obj({F:embedded})}));
  const annotation=doc.context.register(doc.context.obj({Type:PDFName.of('Annot'),Subtype:PDFName.of('FileAttachment'),Rect:doc.context.obj([0,0,20,20]),FS:file}));
  page.node.set(PDFName.of('Annots'),doc.context.obj([annotation]));
  const bytes=Buffer.from(await doc.save({useObjectStreams:true}));
  await assert.rejects(validatedPdf(bytes.toString('base64'),'arquivo.pdf'),{statusCode:400});
});
