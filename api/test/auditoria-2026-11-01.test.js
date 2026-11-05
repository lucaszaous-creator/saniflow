// Achados da API em docs/auditoria-pre-cadastro-2026-11-01.md (A1 a A5, B1,
// PDF repetido, P5 e o pedido de acesso da landing). O simulador local roda as
// rotas reais da API; o Auth e o banco nativos estão em native-postgres.integration.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { failureLimiter } from '../src/account-limit.js';
import { emailPattern,strongPassword } from '../src/member-contracts.js';
import { renderizar } from '../src/notificacoes/modelos.js';
import { buildApp } from './support/legacy-server.js';
import { startLocalTrial } from './local-trial.mjs';
import { convidarEAceitar,aceitarConvite,linkDoConvite,tokenDoLink } from './support/convite.js';

const origin='http://localhost:4173';
const reply=()=>{const headers={};return {headers,header:(name,value)=>{headers[name]=value;}};};
async function setup(t,options={}){const app=await buildLocalApp(options);t.after(()=>app.close());await startLocalTrial(app);return app;}
async function webLogin(app,credentials=localCredentials,remoteAddress='127.0.0.1'){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',remoteAddress,headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {response,headers:{origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken}};
}
const member=(overrides={})=>({operacaoId:randomUUID(),nome:'Membro da auditoria',email:'auditoria@example.invalid',senha:'Provisoria-123!',perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}],...overrides});

test('A1: falhas de muitos IPs não trancam a dona; a espera é curta e o acerto zera a contagem',async t=>{
  let clock=Date.now();
  const app=await setup(t,{now:()=>clock,loginRateLimitMax:100});
  // Onze senhas erradas, cada uma de um IP, contra a mesma conta.
  const statuses=[];
  for(let i=0;i<11;i++){
    const r=await app.inject({method:'POST',url:i%2?'/v1/acesso/entrar':'/v1/web/acesso/entrar',remoteAddress:`192.0.2.${i+1}`,headers:{origin},payload:{email:localCredentials.email,senha:'Errada-Senha-123!'}});
    statuses.push(r.statusCode);
    if(r.statusCode===429){assert.equal(r.json().codigo,'AGUARDE');assert.ok(Number(r.headers['retry-after'])<=60,'nunca 15 minutos');}
    clock+=500;
  }
  assert.deepEqual(statuses.slice(0,6),[401,401,401,401,401,401]);
  assert.ok(statuses.slice(6).every(code=>[401,429].includes(code)));
  // A dona, com a senha certa, entra assim que a espera (no máximo 60 s) passa.
  clock+=61_000;
  const owner=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',remoteAddress:'203.0.113.9',headers:{origin},payload:localCredentials});
  assert.equal(owner.statusCode,200,owner.body);
  // O acerto zerou: cinco novas falhas seguidas não esperam.
  for(let i=0;i<5;i++)assert.equal((await app.inject({method:'POST',url:'/v1/acesso/entrar',remoteAddress:`198.51.100.${i+1}`,payload:{email:localCredentials.email,senha:'Errada-Senha-123!'}})).statusCode,401);
});

test('A1: o limitador conta só falhas, dobra a espera até o teto e não deixa rajada paralela passar',()=>{
  let clock=0;const limiter=failureLimiter({free:2,baseMs:1000,maxMs:4000,windowMs:60_000,now:()=>clock});
  const attempt=()=>({body:{email:' Pessoa@Example.invalid '}});
  // Sucesso não consome nada.
  for(let i=0;i<10;i++){const r=attempt();limiter.check(r,reply());limiter.success(r);}
  for(let i=0;i<2;i++){const r=attempt();limiter.check(r,reply());limiter.failure(r);}
  const third=attempt();limiter.check(third,reply());limiter.failure(third);
  const waiting=reply();assert.throws(()=>limiter.check(attempt(),waiting),{statusCode:429,codigo:'AGUARDE'});
  assert.equal(waiting.headers['Retry-After'],'1');
  const waits=[];
  for(let i=0;i<5;i++){clock+=10_000;const r=attempt();limiter.check(r,reply());limiter.failure(r);const w=reply();try{limiter.check(attempt(),w);}catch{}waits.push(Number(w.headers['Retry-After']));}
  assert.deepEqual(waits,[2,4,4,4,4]);
  // Passada a espera, uma tentativa por vez: a segunda simultânea espera.
  clock+=10_000;const first=attempt();limiter.check(first,reply());
  assert.throws(()=>limiter.check(attempt(),reply()),{statusCode:429});
  limiter.success(first);
  assert.doesNotThrow(()=>{const r=attempt();limiter.check(r,reply());limiter.release(r);});
  // A janela vence: a conta volta ao zero sozinha.
  for(let i=0;i<3;i++){const r=attempt();limiter.check(r,reply());limiter.failure(r);}
  clock+=61_000;assert.doesNotThrow(()=>limiter.check(attempt(),reply()));
});

test('A2: nenhum pacote vulnerável conhecido nas versões fixadas e e-mail sem ; > aspas nem espaço',async t=>{
  const lock=JSON.parse(await readFile(new URL('../package-lock.json',import.meta.url),'utf8')).packages;
  const version=name=>lock['node_modules/'+name].version.split('.').map(Number);
  const atLeast=(name,minimum)=>{const v=version(name);for(let i=0;i<3;i++){if(v[i]!==minimum[i])return v[i]>minimum[i];}return true;};
  assert.ok(atLeast('nodemailer',[10,1,4]),'nodemailer acima de 10.1.3');
  assert.ok(atLeast('fastify',[5,12,6]),'fastify fora de 5.12.2–5.12.5');
  assert.ok(atLeast('fast-uri',[3,1,1]));
  const pattern=new RegExp(emailPattern);
  for(const ok of ['pessoa@example.invalid','a.b+c@sub-dominio.example.com.br'])assert.ok(pattern.test(ok),ok);
  for(const bad of ['a;b@example.com','a>b@example.com','"a"@example.com',"o'a@example.com",'a b@example.com','a@b','a@example.com>x','a,b@example.com','(a)@example.com','a<b@example.com'])assert.equal(pattern.test(bad),false,bad);
  const app=await setup(t);
  const admin=await webLogin(app);
  for(const [url,payload,headers] of [
    ['/v1/web/acesso/entrar',{email:'a;b@example.com',senha:'Qualquer-123!'},{origin}],
    ['/v1/acesso/recuperar',{email:'"x"@example.com'},{}],
    ['/v1/portal/convites',(({senha,...convite})=>convite)(member({email:'pessoa>outra@example.com'})),admin.headers]
  ]){
    const r=await app.inject({method:'POST',url,headers,payload});
    assert.equal(r.statusCode,400,url+' '+r.body);assert.equal(r.json().codigo,'DADOS_INVALIDOS');
  }
});

test('B1: senha sem maiúscula, número ou símbolo dá 400 SENHA_FRACA no aceite do convite, redefinir e trocar',async t=>{
  for(const weak of ['minusculasapenas','SemNumeroNemSimbolo','semmaiuscula123!','Curta-1!'])assert.equal(strongPassword(weak),false,weak);
  assert.equal(strongPassword('Forte-Senha-123'),true);
  const app=await setup(t),admin=await webLogin(app);
  const created=await convidarEAceitar(app,{headers:admin.headers,payload:member({senha:'minusculasapenas'})});
  assert.equal(created.statusCode,400,created.body);
  assert.deepEqual(created.json(),{erro:'Use uma senha de 12 a 128 caracteres com maiúscula, minúscula, número e símbolo.',codigo:'SENHA_FRACA'});
  // A senha fraca não gasta o convite: a senha forte entra depois.
  const forte=await aceitarConvite(app,{token:tokenDoLink(linkDoConvite(app,'auditoria@example.invalid')),senha:'Forte-Senha-123'});
  assert.equal(forte.statusCode,200,forte.body);
  for(const [url,payload,headers] of [
    ['/v1/web/acesso/redefinir',{tokenHash:'a'.repeat(43),senha:'minusculasapenas'},{origin}],
    ['/v1/acesso/redefinir',{tokenHash:'a'.repeat(43),senha:'semsimbolo12345A'},{}],
    ['/v1/web/acesso/trocar-senha',{senhaAtual:localCredentials.senha,novaSenha:'minusculasapenas'},admin.headers]
  ]){
    const r=await app.inject({method:'POST',url,headers,payload});
    assert.equal(r.statusCode,400,url);assert.equal(r.json().codigo,'SENHA_FRACA',url);
  }
  // A mesma regra no servidor de produção (rotas de membros reais), antes de qualquer acesso ao Auth.
  let calls=0;
  const production=await buildApp({env:{NODE_ENV:'production',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLIC_KEY:'sb_publishable_test',WEB_ORIGINS:'https://app.bopra.example'},logger:false,fetchImplementation:async()=>{calls++;return new Response('{}');}});
  t.after(()=>production.close());
  const real=await production.inject({method:'POST',url:'/v1/web/convites/aceitar',headers:{origin:'https://app.bopra.example'},payload:{token:'a'.repeat(43),senha:'minusculasapenas'}});
  assert.equal(real.json().codigo,'SENHA_FRACA');assert.equal(calls,0);
  // Login com senha antiga curta continua sendo login, não "senha fraca".
  const login=await production.inject({method:'POST',url:'/v1/acesso/entrar',payload:{email:'a@example.com',senha:'curta'}});
  assert.equal(login.json().codigo,'DADOS_INVALIDOS');
});

test('A3: conta antiga com senha provisória: dados fechados com 403 até a troca, na web e no app; o convite nasce sem a marca',async t=>{
  // Desde 02/11/2026 o cadastro é só por convite e a pessoa escolhe a senha.
  // Contas criadas antes, com a senha definida pelo gestor, mantêm a marca até a troca.
  const body={email:'provisoria@example.invalid',senha:'Provisoria-123!'};
  const app=await setup(t,{additionalOrganizations:[{id:randomUUID(),userId:randomUUID(),email:body.email,senha:body.senha,nome:'Empresa antiga',senhaProvisoria:true}]});
  const admin=await webLogin(app);
  const convidado=member({email:'convidado@example.invalid'});
  assert.equal((await convidarEAceitar(app,{headers:admin.headers,payload:convidado})).statusCode,200);
  const doConvite=await webLogin(app,{email:convidado.email,senha:convidado.senha},'198.51.100.69');
  assert.equal(doConvite.response.json().trocaDeSenhaObrigatoria,false,'a senha do convite é da própria pessoa');
  // Web.
  const web=await webLogin(app,{email:body.email,senha:body.senha},'198.51.100.70');
  assert.equal(web.response.json().trocaDeSenhaObrigatoria,true);
  assert.equal(web.response.json().usuario.trocaDeSenhaObrigatoria,true);
  for(const url of ['/v1/portal/snapshot','/v1/portal/membros','/v1/portal/avisos']){
    const r=await app.inject({url,headers:web.headers});
    assert.equal(r.statusCode,403,url);assert.equal(r.json().codigo,'TROCA_DE_SENHA_OBRIGATORIA',url);
  }
  const session=await app.inject({url:'/v1/web/acesso/sessao',headers:web.headers});
  assert.equal(session.statusCode,200);assert.equal(session.json().usuario.trocaDeSenhaObrigatoria,true);
  // App.
  const mobile=await app.inject({method:'POST',url:'/v1/acesso/entrar',remoteAddress:'198.51.100.71',payload:{email:body.email,senha:body.senha}});
  assert.equal(mobile.statusCode,200);assert.equal(mobile.json().trocaDeSenhaObrigatoria,true);
  const bearer={authorization:'Bearer '+mobile.json().token};
  const blocked=await app.inject({url:'/v1/sincronizacao/snapshot',headers:bearer});
  assert.equal(blocked.statusCode,403);assert.equal(blocked.json().codigo,'TROCA_DE_SENHA_OBRIGATORIA');
  // A troca confere a senha atual e recusa repetir a mesma.
  const change=payload=>app.inject({method:'POST',url:'/v1/web/acesso/trocar-senha',remoteAddress:'198.51.100.70',headers:web.headers,payload});
  assert.equal((await change({senhaAtual:'Errada-Senha-123!',novaSenha:'Minha-Senha-456!'})).json().codigo,'SENHA_ATUAL_INCORRETA');
  assert.equal((await change({senhaAtual:body.senha,novaSenha:body.senha})).json().codigo,'SENHA_IGUAL_A_ATUAL');
  assert.equal((await app.inject({method:'POST',url:'/v1/web/acesso/trocar-senha',headers:{...web.headers,'x-csrf-token':'x'},payload:{senhaAtual:body.senha,novaSenha:'Minha-Senha-456!'}})).statusCode,403,'exige CSRF');
  const done=await change({senhaAtual:body.senha,novaSenha:'Minha-Senha-456!'});
  assert.equal(done.statusCode,200,done.body);assert.equal(done.json().trocaDeSenhaObrigatoria,false);
  // A sessão da troca segue; a do app (outra sessão) caiu.
  assert.equal((await app.inject({url:'/v1/portal/snapshot',headers:web.headers})).statusCode,200);
  assert.equal((await app.inject({url:'/v1/sincronizacao/snapshot',headers:bearer})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:'/v1/acesso/entrar',remoteAddress:'198.51.100.72',payload:{email:body.email,senha:body.senha}})).statusCode,401);
  const fresh=await app.inject({method:'POST',url:'/v1/acesso/entrar',remoteAddress:'198.51.100.72',payload:{email:body.email,senha:'Minha-Senha-456!'}});
  assert.equal(fresh.json().trocaDeSenhaObrigatoria,false);
  assert.equal((await app.inject({url:'/v1/sincronizacao/snapshot',headers:{authorization:'Bearer '+fresh.json().token}})).statusCode,200);
  // O app troca com o próprio token.
  const appChange=await app.inject({method:'POST',url:'/v1/acesso/trocar-senha',remoteAddress:'198.51.100.72',headers:{authorization:'Bearer '+fresh.json().token},payload:{senhaAtual:'Minha-Senha-456!',novaSenha:'Outra-Senha-789!'}});
  assert.equal(appChange.statusCode,200,appChange.body);
  // A gestão (senha própria) não é afetada.
  assert.equal(admin.response.json().trocaDeSenhaObrigatoria,false);
  // Uma carta de boas-vindas antiga que ainda esteja na fila continua legível.
  assert.match(renderizar({tipo:'boas_vindas',nome:'X',organizacao:'Y',email:'x@example.invalid',url:'https://app.bopra.example/'}).texto,/senha provisória.*primeiro acesso/);
});

test('A4: recuperação tem limite por conta, com a mesma resposta 202 de sempre',async t=>{
  const app=await setup(t);
  const answers=[];
  for(let i=0;i<5;i++){
    const r=await app.inject({method:'POST',url:'/v1/web/acesso/recuperar',remoteAddress:`192.0.2.${40+i}`,headers:{origin},payload:{email:localCredentials.email}});
    answers.push([r.statusCode,r.body]);
  }
  assert.ok(answers.every(([status,body])=>status===202&&body===answers[0][1]));
  assert.equal(app.localMailRecovery.list().filter(message=>message.destinatario===localCredentials.email).length,3);
  // Conta inexistente recebe exatamente a mesma resposta, antes e depois do limite.
  for(let i=0;i<5;i++){
    const r=await app.inject({method:'POST',url:'/v1/acesso/recuperar',remoteAddress:`192.0.2.${60+i}`,payload:{email:'ninguem@example.invalid'}});
    assert.deepEqual([r.statusCode,r.body],answers[0]);
  }
});

test('A5: upload de PDF confere a sessão antes de ler o corpo',async t=>{
  const app=await setup(t),admin=await webLogin(app);
  const doc=randomUUID();
  // Corpo quebrado: sem sessão, a recusa vem da sessão (não do parser, que leria o corpo).
  const web=await app.inject({method:'POST',url:`/v1/portal/documentos/${doc}/arquivo`,headers:{origin,'content-type':'application/json'},payload:'{quebrado'});
  assert.equal(web.statusCode,403,web.body);
  const noCookie=await app.inject({method:'POST',url:`/v1/portal/documentos/${doc}/arquivo`,headers:{origin,'content-type':'application/json','x-csrf-token':admin.headers['x-csrf-token'],cookie:'__Host-sf_csrf='+admin.headers['x-csrf-token']},payload:'{quebrado'});
  assert.equal(noCookie.statusCode,401,noCookie.body);
  const mobile=await app.inject({method:'POST',url:`/v1/documentos/${doc}/arquivo`,headers:{'content-type':'application/json'},payload:'{quebrado'});
  assert.equal(mobile.statusCode,401,mobile.body);
  // Com sessão, o mesmo corpo chega ao parser (400).
  assert.equal((await app.inject({method:'POST',url:`/v1/portal/documentos/${doc}/arquivo`,headers:{...admin.headers,'content-type':'application/json'},payload:'{quebrado'})).statusCode,400);
});

test('PDF repetido: o mesmo hash para o mesmo documento reaproveita o objeto aprovado',async t=>{
  const {PDFDocument}=await import('pdf-lib');
  const pdf=await PDFDocument.create();pdf.addPage();const bytes=Buffer.from(await pdf.save());
  const org='00000000-0000-0000-0000-0000000000a1',unit='00000000-0000-0000-0000-0000000000a2',doc='00000000-0000-0000-0000-0000000000a3',user='00000000-0000-0000-0000-0000000000a4';
  const uploads=[],approvals=[],queries=[];
  const supabase={
    auth:{getUser:async()=>({data:{user:{id:user,email:'rt@example.invalid',app_metadata:{}},sessionId:'00000000-0000-0000-0000-0000000000a5'},error:null})},
    rpc:async()=>({data:{id:user,nome:'RT',perfil:'responsavelTecnica',organizacao:{id:org,nome:'Org'}},error:null}),
    from:()=>{const q={select:()=>q,eq:()=>q,maybeSingle:()=>q,then:(resolve)=>resolve({data:{record_id:doc,organization_id:org,unit_id:unit,body:{},version:1},error:null})};return q;},
    storage:{from:()=>({upload:async(path)=>{uploads.push(path);return {data:{path},error:null};}})}
  };
  const store={
    approve:async approval=>{approvals.push(approval);},
    existing:async approval=>{queries.push(approval);return approvals.find(item=>item.sha256===approval.sha256&&item.recordId===approval.recordId)?.path||null;}
  };
  // Backend mínimo: só o que a rota de PDF do app usa.
  const {buildApp:production}=await import('../src/server.js');
  const direct=await production({env:{NODE_ENV:'test',WEB_ORIGINS:'https://app.bopra.example'},logger:false,environmentValidator:()=>{},documentStoreImplementation:store,
    backendImplementation:{createClient:()=>supabase,ready:async()=>true}});
  t.after(()=>direct.close());
  const post=()=>direct.inject({method:'POST',url:`/v1/documentos/${doc}/arquivo`,headers:{authorization:'Bearer '+'t'.repeat(40)},payload:{nome:'manual.pdf',conteudo:bytes.toString('base64')}});
  const first=await post();assert.equal(first.statusCode,201,first.body);
  const second=await post();assert.equal(second.statusCode,200,second.body);
  assert.equal(second.json().caminho,first.json().caminho);assert.equal(second.json().reaproveitado,true);
  assert.equal(uploads.length,1,'um objeto só');assert.equal(approvals.length,1);
  assert.equal(queries[1].sessionId,'00000000-0000-0000-0000-0000000000a5','a busca confere a sessão, como a aprovação');
});

test('P5: 404 próprio, em JSON, sem repetir o caminho pedido',async t=>{
  const app=await setup(t);
  const r=await app.inject({url:'/v1/nao-existe/segredo'});
  assert.equal(r.statusCode,404);
  assert.deepEqual(r.json(),{erro:'Recurso não encontrado.',codigo:'NAO_ENCONTRADO'});
  assert.equal(r.body.includes('segredo'),false);assert.equal(r.body.includes('Route'),false);
});

test('pedido de acesso: 202 sem devolver dados, honeypot, origem, limite por IP e caixa local',async t=>{
  const app=await setup(t);
  const send=(payload,{remoteAddress='192.0.2.90',headers={origin}}={})=>app.inject({method:'POST',url:'/v1/web/pedido-acesso',remoteAddress,headers,payload});
  const body={nome:'Ana Souza',email:'ana@example.invalid',empresa:'Cozinha da Ana',telefone:'(11) 99999-0000',mensagem:'Quero conhecer o Bopra.',site:''};
  const ok=await send(body);
  assert.equal(ok.statusCode,202,ok.body);assert.deepEqual(ok.json(),{ok:true});
  const mail=app.localMailRecovery.list().find(message=>message.assunto==='Pedido de acesso ao Bopra: Cozinha da Ana');
  assert.ok(mail);assert.equal(mail.destinatario,'contato@bopra.example');
  assert.match(app.localMailRecovery.read(mail.id).texto,/ana@example\.invalid/);
  // Honeypot: mesma resposta, nada enfileirado.
  const before=app.localMailRecovery.list().length;
  const bot=await send({...body,empresa:'Robô',site:'https://spam.example'},{remoteAddress:'192.0.2.91'});
  assert.equal(bot.statusCode,202);assert.deepEqual(bot.json(),{ok:true});
  assert.equal(app.localMailRecovery.list().length,before);
  // Origem estranha e corpo fora do contrato.
  assert.equal((await send(body,{remoteAddress:'192.0.2.92',headers:{origin:'https://evil.example'}})).statusCode,403);
  assert.equal((await send(body,{remoteAddress:'192.0.2.92',headers:{}})).statusCode,403);
  const invalid=await send({...body,email:'ana;bcc@example.invalid'},{remoteAddress:'192.0.2.93'});
  assert.equal(invalid.statusCode,400);assert.equal(invalid.json().codigo,'DADOS_INVALIDOS');
  assert.equal((await send({...body,extra:'x'},{remoteAddress:'192.0.2.93'})).statusCode,400);
  // Limite por IP: 5 a cada 15 minutos.
  const statuses=[];for(let i=0;i<6;i++)statuses.push((await send(body,{remoteAddress:'192.0.2.94'})).statusCode);
  assert.deepEqual(statuses,[202,202,202,202,202,429]);
  // O modelo do e-mail escapa o que veio da pessoa.
  const html=renderizar({tipo:'pedido_acesso',nome:'<b>x</b>',empresa:'E',contato:'a@example.invalid',mensagem:'<script>',recebidoEm:new Date().toISOString()}).html;
  assert.equal(html.includes('<script>'),false);assert.equal(html.includes('<b>x</b>'),false);
});

test('pedido de conversa: o motivo muda o assunto e leva o melhor horário; motivo fora da lista é recusado',async t=>{
  const app=await setup(t);
  const send=(payload,remoteAddress)=>app.inject({method:'POST',url:'/v1/web/pedido-acesso',remoteAddress,headers:{origin},payload});
  const body={nome:'Bia Rocha',email:'bia@example.invalid',empresa:'Consultoria Bia',motivo:'conversa',horario:'Terça à tarde, depois das 14h'};
  const ok=await send(body,'192.0.2.95');
  assert.equal(ok.statusCode,202,ok.body);assert.deepEqual(ok.json(),{ok:true});
  const mail=app.localMailRecovery.list().find(message=>message.assunto==='Agendar uma conversa sobre o Bopra: Consultoria Bia');
  assert.ok(mail);assert.equal(mail.destinatario,'contato@bopra.example');
  assert.match(app.localMailRecovery.read(mail.id).texto,/Melhor horário: Terça à tarde, depois das 14h/);
  assert.equal((await send({...body,motivo:'demonstracao'},'192.0.2.96')).statusCode,400);
  const modelo=renderizar({tipo:'pedido_acesso',motivo:'conversa',horario:'<i>manhã</i>',nome:'Bia',empresa:'Consultoria Bia',contato:'bia@example.invalid',recebidoEm:new Date().toISOString()});
  assert.equal(modelo.assunto,'Agendar uma conversa sobre o Bopra: Consultoria Bia');
  assert.match(modelo.texto,/Melhor horário: <i>manhã<\/i>/);assert.equal(modelo.html.includes('<i>manhã</i>'),false);
  assert.equal(renderizar({tipo:'pedido_acesso',nome:'Ana',empresa:'E',contato:'a@example.invalid',recebidoEm:new Date().toISOString()}).assunto,'Pedido de acesso ao Bopra: E');
});

test('pedido de acesso no servidor real: SITE_ORIGIN sem CORS, fila de e-mail e 503 sem destino',async t=>{
  const queued=[];
  const env={NODE_ENV:'production',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLIC_KEY:'sb_publishable_test',WEB_ORIGINS:'https://app.bopra.example',SITE_ORIGIN:'https://bopra.example',CONTATO_EMAIL:'Contato@Bopra.example'};
  const app=await buildApp({env,logger:false,notifyImplementation:async message=>{queued.push(message);return true;}});
  t.after(()=>app.close());
  const r=await app.inject({method:'POST',url:'/v1/web/pedido-acesso',headers:{origin:'https://bopra.example'},payload:{nome:'Ana',email:'ana@example.invalid',empresa:'Cozinha'}});
  assert.equal(r.statusCode,202,r.body);assert.equal(r.headers['access-control-allow-origin'],undefined);
  assert.equal(queued.length,1);assert.equal(queued[0].tipo,'pedido_acesso');assert.equal(queued[0].email,'contato@bopra.example');assert.equal(queued[0].responderPara,'ana@example.invalid');
  // A origem do site não abre as outras rotas.
  assert.equal((await app.inject({url:'/v1/web/acesso/sessao',headers:{origin:'https://bopra.example'}})).statusCode,403);
  const none=await buildApp({env:{...env,CONTATO_EMAIL:''},logger:false,notifyImplementation:async()=>true});t.after(()=>none.close());
  const off=await none.inject({method:'POST',url:'/v1/web/pedido-acesso',headers:{origin:'https://bopra.example'},payload:{nome:'Ana',email:'ana@example.invalid',empresa:'Cozinha'}});
  assert.equal(off.statusCode,503);assert.equal(off.json().codigo,'PEDIDO_INDISPONIVEL');
  await assert.rejects(buildApp({env:{...env,SITE_ORIGIN:'http://bopra.example/caminho'},logger:false}));
});

test('A3: o limite por IP da troca de senha segue o limite local configurado, como login e membros',async t=>{
  const app=await setup(t,{passwordChangeRateLimitMax:30}),admin=await webLogin(app);
  const statuses=[];
  for(let i=0;i<12;i++)statuses.push((await app.inject({method:'POST',url:'/v1/web/acesso/trocar-senha',headers:admin.headers,payload:{senhaAtual:'x',novaSenha:'minusculasapenas'}})).statusCode);
  assert.deepEqual(statuses,Array(12).fill(400),'com limite local de 30, o IP passa do padrão de 10');
  const standard=await setup(t),gestor=await webLogin(standard),codes=[];
  for(let i=0;i<11;i++)codes.push((await standard.inject({method:'POST',url:'/v1/web/acesso/trocar-senha',headers:gestor.headers,payload:{senhaAtual:'x',novaSenha:'minusculasapenas'}})).statusCode);
  assert.deepEqual(codes,[...Array(10).fill(400),429],'padrão de 10 por IP a cada 15 minutos');
});
