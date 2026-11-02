import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildLocalApp,localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { startLocalTrial } from './local-trial.mjs';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { convidarEAceitar } from './support/convite.js';

// Gestão da consultoria: clientes, contratos, horas e fornecedores
// (docs/plano-ondas-1-4.md, itens 5, 6 e 7).
const origin='http://localhost:4173';
async function setup(t){const app=await buildLocalApp();t.after(()=>app.close());await startLocalTrial(app);return app;}
async function login(app,credentials=localCredentials){
  const response=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:credentials});
  assert.equal(response.statusCode,200,response.body);
  return {origin,cookie:response.headers['set-cookie'].map(value=>value.split(';')[0]).join('; '),'x-csrf-token':response.json().csrfToken};
}
const salvar=(app,headers,tipo,id,versaoBase,dados)=>app.inject({method:'POST',url:`/v1/portal/gestao/${tipo}`,headers,payload:{id,versaoBase,dados}});
const ler=async(app,headers)=>{const r=await app.inject({url:'/v1/portal/gestao',headers});assert.equal(r.statusCode,200,r.body);return r.json().gestao;};

test('cliente agrupa unidades e a versão impede gravar por cima de outra pessoa',async t=>{
  const app=await setup(t),headers=await login(app),id=randomUUID();
  const criado=await salvar(app,headers,'clientes',id,0,{nome:'  Rede Sabor  ',documento:'12.345.678/0001-90',contatoEmail:'compras@sabor.example',unidades:[localIds.unit]});
  assert.equal(criado.statusCode,200,criado.body);
  assert.equal(criado.json().registro.nome,'Rede Sabor');
  assert.equal(criado.json().registro.documento,'12345678000190');
  assert.deepEqual(criado.json().registro.unidades,[localIds.unit]);
  assert.equal((await salvar(app,headers,'clientes',id,0,{nome:'Outro nome'})).statusCode,409);
  const semNome=await salvar(app,headers,'clientes',randomUUID(),0,{nome:'R'});
  assert.equal(semNome.statusCode,400);assert.match(semNome.json().erro,/nome/i);
  assert.equal((await salvar(app,headers,'clientes',randomUUID(),0,{nome:'Rede X',documento:'123'})).statusCode,400);
  assert.equal((await salvar(app,headers,'clientes',randomUUID(),0,{nome:'Rede X',unidades:[randomUUID()]})).statusCode,400);
});

test('contrato pede cliente e datas coerentes; horas lançadas e visitas aparecem no resumo',async t=>{
  const app=await setup(t),headers=await login(app),cliente=randomUUID();
  await salvar(app,headers,'clientes',cliente,0,{nome:'Hospital Norte',unidades:[localIds.unit]});
  const contrato=await salvar(app,headers,'contratos',randomUUID(),0,{clienteId:cliente,titulo:'Assessoria mensal',inicio:'2026-01-01',fim:'2026-12-31',valorMensalCentavos:350000,visitasPorMes:4,horasPorMes:12,renovacaoAutomatica:true});
  assert.equal(contrato.statusCode,200,contrato.body);
  assert.equal(contrato.json().registro.valorMensalCentavos,350000);
  assert.equal((await salvar(app,headers,'contratos',randomUUID(),0,{clienteId:cliente,titulo:'Errado',inicio:'2026-05-01',fim:'2026-04-01'})).statusCode,400);
  assert.equal((await salvar(app,headers,'contratos',randomUUID(),0,{clienteId:randomUUID(),titulo:'Sem cliente',inicio:'2026-05-01'})).statusCode,400);
  const hoje=new Date().toISOString().slice(0,10);
  const horas=await salvar(app,headers,'horas',randomUUID(),0,{clienteId:cliente,unidadeId:localIds.unit,data:hoje,minutos:90,tipo:'documentacao',descricao:'Revisão do manual de boas práticas'});
  assert.equal(horas.statusCode,200,horas.body);
  assert.equal((await salvar(app,headers,'horas',randomUUID(),0,{clienteId:cliente,data:'2099-01-01',minutos:30})).statusCode,400);
  assert.equal((await salvar(app,headers,'horas',randomUUID(),0,{clienteId:cliente,data:hoje,minutos:0})).statusCode,400);
  const g=await ler(app,headers);
  assert.equal(g.contratos.length,1);
  assert.equal(g.horas[0].minutos,90);
  assert.ok(Array.isArray(g.visitasPorMes));
  // Com contrato, o cliente não sai: arquiva-se.
  const excluir=await app.inject({method:'POST',url:'/v1/portal/gestao/excluir',headers,payload:{tipo:'cliente',id:cliente,versaoBase:1}});
  assert.equal(excluir.statusCode,400);assert.match(excluir.json().erro,/inativo/);
});

test('fornecedor guarda documentos com validade; a equipe vê só os ativos e sem observações',async t=>{
  const app=await setup(t),gestor=await login(app),id=randomUUID();
  const salvo=await salvar(app,gestor,'fornecedores',id,0,{nome:'Laticínios Serra',cnpj:'11.222.333/0001-44',contato:'(11) 3000-0000',categorias:['Laticínios','Refrigerados'],
    documentos:[{tipo:'Licença sanitária',numero:'LS-123',validade:'2027-03-31'},{tipo:'Certificado de controle de pragas',numero:'',validade:null}],observacoes:'Negociar prazo'});
  assert.equal(salvo.statusCode,200,salvo.body);
  assert.equal(salvo.json().registro.documentos.length,2);
  assert.equal((await salvar(app,gestor,'fornecedores',randomUUID(),0,{nome:'Sem tipo',documentos:[{numero:'1'}]})).statusCode,400);
  assert.equal((await salvar(app,gestor,'fornecedores',randomUUID(),0,{nome:'Data errada',documentos:[{tipo:'Alvará',validade:'31/03/2027'}]})).statusCode,400);
  await salvar(app,gestor,'fornecedores',randomUUID(),0,{nome:'Antigo Ltda',ativo:false});
  const senha='Equipe-Gestao!123';
  const criado=await convidarEAceitar(app,{headers:gestor,payload:{operacaoId:randomUUID(),nome:'Equipe',email:'equipe@example.invalid',senha,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}]}});
  assert.equal(criado.statusCode,200,criado.body);
  await trocarSenhaProvisoria(app,{email:'equipe@example.invalid',senha});
  const equipe=await login(app,{email:'equipe@example.invalid',senha});
  const lista=(await app.inject({url:'/v1/portal/fornecedores',headers:equipe})).json().fornecedores;
  assert.deepEqual(lista.map(f=>f.nome),['Laticínios Serra']);
  assert.equal('observacoes' in lista[0],false);
  assert.equal((await app.inject({url:'/v1/portal/gestao',headers:equipe})).statusCode,403);
  assert.equal((await salvar(app,equipe,'fornecedores',randomUUID(),0,{nome:'Invasão'})).statusCode,403);
  const movel=(await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:localCredentials})).json();
  assert.equal((await app.inject({url:'/v1/fornecedores',headers:{authorization:'Bearer '+movel.token}})).json().fornecedores.length,1);
});

test('sem CSRF nada muda e exclusão confere a versão',async t=>{
  const app=await setup(t),headers=await login(app),id=randomUUID();
  const semCsrf={...headers};delete semCsrf['x-csrf-token'];
  assert.equal((await salvar(app,semCsrf,'fornecedores',id,0,{nome:'Sem token'})).statusCode,403);
  await salvar(app,headers,'fornecedores',id,0,{nome:'Hortifruti Vale'});
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/excluir',headers,payload:{tipo:'fornecedor',id,versaoBase:2}})).statusCode,409);
  assert.equal((await app.inject({method:'POST',url:'/v1/portal/gestao/excluir',headers,payload:{tipo:'fornecedor',id,versaoBase:1}})).statusCode,200);
  assert.equal((await ler(app,headers)).fornecedores.length,0);
});
