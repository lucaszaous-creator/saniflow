import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Treinamentos (docs/plano-ondas-1-4.md, item 12). A pessoa manda só as
// respostas; quem decide nota, aprovação e validade é o servidor.
const origin='http://localhost:4173';
const conteudo=JSON.parse(await readFile(new URL('../../site/portal/dados/treinamentos.json',import.meta.url),'utf8'));
const curso=conteudo.cursos.find(c=>c.id==='temperaturas-seguras');
const certas=c=>Object.fromEntries(c.questionario.perguntas.map(q=>[q.id,q.correta]));
const erradas=c=>Object.fromEntries(c.questionario.perguntas.map(q=>[q.id,(q.correta+1)%q.alternativas.length]));
const hojeSP=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
const maisDozeMeses=iso=>{const [a,m,d]=iso.split('-').map(Number),alvo=new Date(Date.UTC(a+1,m-1,1)),ultimo=new Date(Date.UTC(a+1,m,0)).getUTCDate();alvo.setUTCDate(Math.min(d,ultimo));return alvo.toISOString().slice(0,10);};

async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app,{plano:'profissional'});return app;}
async function login(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
async function membro(app,gestor,{nome,email,perfil='equipeCozinha',unidades=[localIds.unit]}){
  const senha='Treino-Equipe!123';
  const criado=await convidarEAceitar(app,{headers:gestor,payload:{operacaoId:randomUUID(),nome,email,senha,perfil,unidades:unidades.map(unidadeId=>({unidadeId,modulos:['temperaturas']}))}});
  assert.equal(criado.statusCode,200,criado.body);
  await trocarSenhaProvisoria(app,{email,senha});
  return {headers:await login(app,{email,senha}),credenciais:{email,senha}};
}
const enviar=(app,headers,payload)=>app.inject({method:'POST',url:'/v1/portal/treinamentos/tentativas',headers,payload});
const meus=async(app,headers)=>{const r=await app.inject({url:'/v1/portal/treinamentos/meus',headers});assert.equal(r.statusCode,200,r.body);return r.json().treinamentos;};
const painel=async(app,headers)=>{const r=await app.inject({url:'/v1/portal/treinamentos',headers});assert.equal(r.statusCode,200,r.body);return r.json().treinamentos;};
const atribuir=(app,headers,id,versaoBase,dados)=>app.inject({method:'POST',url:'/v1/portal/treinamentos/atribuicoes',headers,payload:{id,versaoBase,dados}});

test('a nota é do servidor: nota enviada não entra, errar reprova e acertar vale 12 meses',async t=>{
  const app=await setup(t),gestor=await login(app);
  const {headers:equipe}=await membro(app,gestor,{nome:'Rita Souza',email:'rita@example.invalid'});
  const inicio=await meus(app,equipe);
  assert.equal(inicio.cursos.length,conteudo.cursos.length);
  assert.ok(inicio.situacoes.every(s=>s.situacao==='disponivel'));
  const base={cursoId:curso.id,cursoVersao:curso.versao};
  // Nota, aprovação e validade forjadas pelo cliente são recusadas e nada é gravado.
  const forjada=await enviar(app,equipe,{id:randomUUID(),...base,respostas:erradas(curso),nota:100,aprovado:true,validoAte:'2099-12-31'});
  assert.equal(forjada.statusCode,400);
  assert.equal((await meus(app,equipe)).conclusoes.length,0);
  const reprovado=await enviar(app,equipe,{id:randomUUID(),...base,respostas:erradas(curso)});
  assert.equal(reprovado.statusCode,200,reprovado.body);
  assert.deepEqual([reprovado.json().resultado.nota,reprovado.json().resultado.aprovado,reprovado.json().resultado.validoAte],[0,false,null]);
  assert.equal(reprovado.json().resultado.erradas.length,curso.questionario.perguntas.length);
  const id=randomUUID();
  const aprovado=await enviar(app,equipe,{id,...base,respostas:certas(curso)});
  assert.equal(aprovado.statusCode,200,aprovado.body);
  const r=aprovado.json().resultado;
  assert.deepEqual([r.nota,r.aprovado,r.acertos,r.total,r.notaMinima],[100,true,5,5,80]);
  assert.equal(r.validoAte,maisDozeMeses(hojeSP()));
  assert.deepEqual(r.erradas,[]);
  // Rede caiu depois de gravar: a mesma tentativa devolve o que já está gravado.
  const repetida=await enviar(app,equipe,{id,...base,respostas:certas(curso)});
  assert.equal(repetida.statusCode,200);assert.equal(repetida.json().resultado.jaRegistrada,true);
  assert.equal((await enviar(app,equipe,{id,...base,respostas:erradas(curso)})).statusCode,409);
  const incompleta={...certas(curso)};delete incompleta[curso.questionario.perguntas[0].id];
  const falta=await enviar(app,equipe,{id:randomUUID(),...base,respostas:incompleta});
  assert.equal(falta.statusCode,400);assert.match(falta.json().erro,/todas as perguntas/);
  assert.equal((await enviar(app,equipe,{id:randomUUID(),cursoId:curso.id,cursoVersao:99,respostas:certas(curso)})).statusCode,400);
  const depois=await meus(app,equipe);
  assert.equal(depois.situacoes.find(s=>s.cursoId===curso.id).situacao,'em-dia');
  assert.equal(depois.conclusoes.length,2);
});

test('a equipe grava só para si; a gestão atribui e vê quem está em dia; o cliente só lê',async t=>{
  const app=await setup(t),gestor=await login(app);
  const {headers:ana,credenciais}=await membro(app,gestor,{nome:'Ana Lima',email:'ana@example.invalid'});
  const {headers:bruno}=await membro(app,gestor,{nome:'Bruno Dias',email:'bruno@example.invalid'});
  const pessoas=(await painel(app,gestor)).pessoas;
  const idDe=nome=>pessoas.find(p=>p.nome===nome).id;
  // Não existe campo de pessoa: quem envia é quem fica registrado.
  assert.equal((await enviar(app,ana,{id:randomUUID(),cursoId:curso.id,cursoVersao:1,respostas:certas(curso),pessoaId:idDe('Bruno Dias')})).statusCode,400);
  assert.equal((await enviar(app,ana,{id:randomUUID(),cursoId:curso.id,cursoVersao:1,respostas:certas(curso)})).statusCode,200);
  let visao=await painel(app,gestor);
  assert.deepEqual(visao.conclusoes.map(c=>c.pessoaId),[idDe('Ana Lima')]);
  assert.equal(visao.situacoes.find(s=>s.pessoaId===idDe('Ana Lima')&&s.cursoId===curso.id).situacao,'em-dia');
  // Atribuição à unidade alcança toda a equipe que tem acesso a ela.
  const daUnidade=randomUUID();
  const r=await atribuir(app,gestor,daUnidade,0,{cursoId:'alergenicos',unidadeId:localIds.unit,prazo:null});
  assert.equal(r.statusCode,200,r.body);
  assert.equal((await meus(app,bruno)).situacoes.find(s=>s.cursoId==='alergenicos').situacao,'pendente');
  assert.equal((await atribuir(app,gestor,randomUUID(),0,{cursoId:'alergenicos',unidadeId:localIds.unit})).statusCode,400);
  assert.equal((await atribuir(app,gestor,randomUUID(),0,{cursoId:'alergenicos',pessoaId:idDe('Bruno Dias'),unidadeId:localIds.unit})).statusCode,400);
  assert.equal((await atribuir(app,gestor,randomUUID(),0,{cursoId:'alergenicos',pessoaId:idDe('Bruno Dias'),prazo:'2020-01-01'})).statusCode,400);
  assert.equal((await atribuir(app,gestor,randomUUID(),0,{cursoId:'nao-existe',pessoaId:idDe('Bruno Dias')})).statusCode,400);
  const prazo=await atribuir(app,gestor,daUnidade,1,{cursoId:'alergenicos',unidadeId:localIds.unit,prazo:'2099-01-31'});
  assert.equal(prazo.statusCode,200,prazo.body);assert.equal(prazo.json().atribuicao.versao,2);
  assert.equal((await atribuir(app,gestor,daUnidade,1,{cursoId:'alergenicos',unidadeId:localIds.unit,prazo:null})).statusCode,409);
  visao=await painel(app,gestor);
  assert.equal(visao.situacoes.filter(s=>s.cursoId==='alergenicos'&&s.situacao==='pendente').length,2);
  assert.equal(visao.situacoes.find(s=>s.cursoId==='alergenicos').prazo,'2099-01-31');
  // A equipe não vê o painel da gestão nem atribui.
  assert.equal((await app.inject({url:'/v1/portal/treinamentos',headers:ana})).statusCode,403);
  assert.equal((await atribuir(app,ana,randomUUID(),0,{cursoId:'alergenicos',pessoaId:idDe('Bruno Dias')})).statusCode,403);
  // O cliente da unidade lê a situação, sem atribuir.
  const {headers:cliente}=await membro(app,gestor,{nome:'Cliente Rede',email:'cliente@example.invalid',perfil:'cliente'});
  const doCliente=await painel(app,cliente);
  assert.equal(doCliente.podeAtribuir,false);
  assert.deepEqual(doCliente.pessoas.map(p=>p.nome).sort(),['Ana Lima','Bruno Dias']);
  assert.equal((await atribuir(app,cliente,randomUUID(),0,{cursoId:'alergenicos',pessoaId:idDe('Bruno Dias')})).statusCode,403);
  assert.equal((await app.inject({url:'/v1/portal/treinamentos/meus',headers:cliente})).statusCode,403);
  // Remover a atribuição confere a versão; a conclusão já feita continua.
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/treinamentos/atribuicoes/excluir',headers:gestor,payload:{id:daUnidade,versaoBase:1}})).statusCode,409);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/treinamentos/atribuicoes/excluir',headers:gestor,payload:{id:daUnidade,versaoBase:2}})).statusCode,200);
  assert.equal((await meus(app,bruno)).situacoes.find(s=>s.cursoId==='alergenicos').situacao,'disponivel');
  assert.equal((await painel(app,gestor)).conclusoes.length,1);
  // O app usa as mesmas regras com o token do aparelho.
  const movel=(await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:credenciais})).json();
  const bearer={authorization:'Bearer '+movel.token};
  const lista=await app.inject({url:'/v1/treinamentos',headers:bearer});
  assert.equal(lista.statusCode,200,lista.body);
  assert.equal(lista.json().treinamentos.situacoes.find(s=>s.cursoId===curso.id).situacao,'em-dia');
  const pelaApp=await app.inject({method:'POST',url:'/v1/treinamentos/tentativas',headers:bearer,payload:{id:randomUUID(),cursoId:'alergenicos',cursoVersao:1,respostas:erradas(conteudo.cursos.find(c=>c.id==='alergenicos'))}});
  assert.equal(pelaApp.statusCode,200,pelaApp.body);assert.equal(pelaApp.json().resultado.aprovado,false);
});

test('sem CSRF nada muda',async t=>{
  const app=await setup(t),gestor=await login(app);
  const semCsrf={...gestor};delete semCsrf['x-csrf-token'];
  assert.equal((await atribuir(app,semCsrf,randomUUID(),0,{cursoId:'alergenicos',unidadeId:localIds.unit})).statusCode,403);
  assert.equal((await enviar(app,semCsrf,{id:randomUUID(),cursoId:curso.id,cursoVersao:1,respostas:certas(curso)})).statusCode,403);
  assert.equal((await painel(app,gestor)).atribuicoes.length,0);
});
