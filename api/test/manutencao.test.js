import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { localCredentials,localIds } from '../scripts/localhost-app.mjs';
import { contaLocal } from './lotes-locais.mjs';
import { trocarSenhaProvisoria } from './support/troca-de-senha.js';
import { MENSAGENS,proximaPreventiva,prazo,dentroDaTolerancia,proximaCalibracao,graus,erroNaAbertura,erroNaTransicao,proximasSituacoes,
  pendencias,projetarManutencao,hojeEmSaoPaulo,somarMeses } from '../src/manutencao.js';

// Manutenção, chamados e calibração (G9, docs/varredura-concorrentes-2026-10-28.md).
// 1) api/src/manutencao.js segue os casos do núcleo (core/src/test/resources/manutencao-casos.json).
// 2) O servidor local espelha o banco (20261030130000_manutencao_e_calibracao.sql):
//    equipe com temperaturas abre chamado, só a gestão move e resolve, autoria da
//    sessão, leitura fora da faixa do mesmo equipamento, C1, calibração imutável.

const casos=async()=>JSON.parse(await readFile(new URL('../../core/src/test/resources/manutencao-casos.json',import.meta.url),'utf8'));
const EQUIPAMENTO='00000000-0000-0000-0000-000000000021',password='MembroLocal123!';

test('regras iguais às do núcleo: prazos, tolerância, chamados, pendências e frases',async()=>{
  const c=await casos();
  assert.equal(c.proximasPreventivas.length,8);
  for(const caso of c.proximasPreventivas)assert.equal(proximaPreventiva(caso.inicio,caso.ultima,caso.periodicidade),caso.proxima,caso.nome);
  for(const caso of c.prazos){const p=prazo(caso.vencimento,c.hoje,caso.aviso);assert.equal(p.codigo,caso.codigo,caso.vencimento);assert.equal(p.texto,caso.texto,caso.vencimento);}
  for(const caso of c.tolerancias)assert.equal(dentroDaTolerancia(caso.desvio,caso.tolerancia),caso.dentro,JSON.stringify(caso));
  for(const caso of c.proximasCalibracoes)assert.equal(proximaCalibracao(caso.calibradoEm,caso.meses),caso.proxima);
  for(const caso of c.graus)assert.equal(graus(caso.valor),caso.texto);
  for(const caso of c.aberturas)assert.equal(erroNaAbertura(caso.descricao,caso.urgencia),caso.motivo,caso.descricao);
  for(const caso of c.transicoes)assert.equal(erroNaTransicao(caso.antes,caso.depois,caso.gestao,caso.resolucao),caso.motivo,JSON.stringify(caso));
  for(const caso of c.proximasSituacoes)assert.deepEqual(proximasSituacoes(caso.atual,caso.gestao),caso.situacoes);
  const obtido=pendencias(c.pendencias,c.hoje).map(p=>({tipo:p.tipo,equipamentoId:p.equipamentoId,titulo:p.titulo,detalhe:p.detalhe,critica:p.critica}));
  assert.deepEqual(obtido,c.pendencias.esperado);
  assert.deepEqual(MENSAGENS,c.mensagens);
  // Mesma conta do Postgres (date + interval 'n months') para a validade de 12 meses de um 29/02.
  assert.equal(somarMeses('2028-02-29',12),'2029-02-28');
});

test('projeção marca a calibração vigente e dá o prazo pronto ao portal',()=>{
  const p=projetarManutencao({planos:[{id:'p',equipamentoId:'e',equipamentoNome:'Câmara',titulo:'Limpeza',periodicidade:'MENSAL',inicio:'2026-01-01',ultimaRealizacao:'2026-10-01',ativo:true}],
    calibracoes:[{id:'a',equipamentoId:'e',equipamentoNome:'Câmara',calibradoEm:'2026-01-10',desvioC:'0.20',toleranciaC:'1.00',validadeMeses:12,proximaEm:'2027-01-10',registradaEmMillis:1},
      {id:'b',equipamentoId:'e',equipamentoNome:'Câmara',calibradoEm:'2025-01-10',desvioC:'0.20',toleranciaC:'1.00',validadeMeses:12,proximaEm:'2026-01-10',registradaEmMillis:0}],chamados:[]},'2026-10-29');
  assert.equal(p.planos[0].proximaEm,'2026-11-01');assert.equal(p.planos[0].prazo.texto,'Vence em 3 dias');
  assert.deepEqual(p.calibracoes.map(c=>[c.id,c.vigente,c.prazo?.codigo??null]),[['a',true,'EM_DIA'],['b',false,null]]);
  assert.equal(p.calibracoes[0].desvioC,0.2);assert.deepEqual(p.pendencias,[]);
});

async function cenario(){
  const conta=await contaLocal();
  const {app,headers:admin}=conta;
  const membro=await app.inject({method:'POST',url:'/v1/portal/membros',headers:admin,payload:{operacaoId:randomUUID(),nome:'Rui Cozinha',email:'rui@example.invalid',senha:password,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['temperaturas']}]}});
  assert.equal(membro.statusCode,200,membro.body);
  const semModulo=await app.inject({method:'POST',url:'/v1/portal/membros',headers:admin,payload:{operacaoId:randomUUID(),nome:'Bia Validades',email:'bia@example.invalid',senha:password,perfil:'equipeCozinha',unidades:[{unidadeId:localIds.unit,modulos:['validades']}]}});
  assert.equal(semModulo.statusCode,200,semModulo.body);
  for(const email of ['rui@example.invalid','bia@example.invalid'])await trocarSenhaProvisoria(app,{email,senha:password});
  const bearer=async credentials=>{const r=await app.inject({method:'POST',url:'/v1/acesso/entrar',payload:credentials});assert.equal(r.statusCode,200,r.body);return {authorization:'Bearer '+r.json().token};};
  const equipe=await bearer({email:'rui@example.invalid',senha:password}),validades=await bearer({email:'bia@example.invalid',senha:password}),gestao=await bearer(localCredentials);
  const app_=(h,url,payload)=>app.inject({method:payload?'POST':'GET',url,headers:h,...(payload?{payload}:{})});
  return {...conta,membroId:membro.json().membro.id,equipe,validades,gestao,app_};
}

test('chamado: equipe com temperaturas abre com a leitura fora da faixa; só a gestão atende e resolve',async()=>{
  const {app,headers,enviar,membroId,equipe,validades,app_}=await cenario();
  try{
    // Leitura fora da faixa do equipamento semeado.
    const leitura=randomUUID(),dentro=randomUUID();
    const medir=(id,valor,ok)=>enviar({entidade:'medicao',registroId:id,tipo:'criacao',versaoBase:0,corpo:JSON.stringify({id,unidadeId:localIds.unit,equipamentoId:EQUIPAMENTO,
      nomeDoEquipamento:'Geladeira de preparo',minimo:0,maximo:4,leitura:valor,turno:'MANHA',emMillis:Date.now(),dentroDaFaixa:ok,autorId:localIds.user,autorNome:'x'})});
    assert.equal((await medir(leitura,9.4,false)).aceitos?.length,1);
    assert.equal((await medir(dentro,3,true)).aceitos?.length,1);
    const id=randomUUID(),abrir=(h,dados,i=id,versaoBase=0)=>app_(h,'/v1/manutencao/chamados',{id:i,versaoBase,dados});
    const base={equipamentoId:EQUIPAMENTO,descricao:'Porta não veda e a temperatura sobe',urgencia:'ALTA',medicaoId:leitura,abertoPorNome:'Outra pessoa'};
    // Validações do servidor.
    assert.equal((await abrir(equipe,{...base,descricao:'curta'},randomUUID())).json().erro,MENSAGENS.CHAMADO_DESCRICAO_CURTA);
    assert.equal((await abrir(equipe,{...base,urgencia:'URGENTE'},randomUUID())).json().erro,MENSAGENS.CHAMADO_URGENCIA_INVALIDA);
    assert.equal((await abrir(equipe,{...base,medicaoId:dentro},randomUUID())).json().erro,MENSAGENS.CHAMADO_LEITURA_INVALIDA);
    assert.equal((await abrir(equipe,{...base,equipamentoId:randomUUID()},randomUUID())).json().erro,MENSAGENS.EQUIPAMENTO_INVALIDO);
    assert.equal((await abrir(equipe,{...base,situacao:'RESOLVIDO'},randomUUID())).json().erro,MENSAGENS.CHAMADO_TRANSICAO_INVALIDA);
    // Sem o módulo de temperaturas não lê nem abre.
    assert.equal((await abrir(validades,base,randomUUID())).statusCode,403);
    // Abertura com autoria da sessão; repetição idêntica é "já aplicada" (C1).
    const aberto=await abrir(equipe,base);
    assert.equal(aberto.statusCode,200,aberto.body);
    const c=aberto.json().chamado;
    assert.equal(c.abertoPorId,membroId);assert.equal(c.abertoPorNome,'Rui Cozinha');assert.equal(c.situacao,'ABERTO');
    assert.equal(c.medicaoLeitura,9.4);assert.equal(c.equipamentoNome,'Geladeira de preparo');
    const repetido=await abrir(equipe,base);assert.equal(repetido.statusCode,200);assert.equal(repetido.json().chamado.versao,1);
    assert.equal((await abrir(equipe,{...base,descricao:'Outra descrição para o mesmo id'})).statusCode,409);
    // A equipe não muda a situação.
    assert.equal((await abrir(equipe,{situacao:'EM_ATENDIMENTO'},id,1)).statusCode,403);
    // Gestão pelo portal: atende, não volta, resolve com o que foi feito.
    const portal=(dados,versaoBase)=>app.inject({method:'POST',url:'/v1/portal/manutencao/chamados',headers,payload:{id,versaoBase,dados}});
    assert.equal((await portal({descricao:'Reescrita'},1)).json().erro,MENSAGENS.CHAMADO_IMUTAVEL);
    const atendido=await portal({situacao:'EM_ATENDIMENTO'},1);assert.equal(atendido.statusCode,200,atendido.body);
    assert.equal(atendido.json().chamado.atendimentoPorNome!=null,true);
    assert.equal((await portal({situacao:'ABERTO'},2)).json().erro,MENSAGENS.CHAMADO_TRANSICAO_INVALIDA);
    assert.equal((await portal({situacao:'RESOLVIDO',resolucao:'curta'},2)).json().erro,MENSAGENS.CHAMADO_RESOLUCAO_OBRIGATORIA);
    assert.equal((await portal({situacao:'RESOLVIDO'},1)).statusCode,409);
    const resolvido=await portal({situacao:'RESOLVIDO',resolucao:'Borracha da porta trocada pelo técnico'},2);
    assert.equal(resolvido.statusCode,200,resolvido.body);
    assert.equal(resolvido.json().chamado.resolvidoPorNome!=null,true);assert.ok(resolvido.json().chamado.resolvidoEmMillis);
    assert.equal((await portal({urgencia:'BAIXA'},3)).json().erro,MENSAGENS.CHAMADO_RESOLVIDO);
    // Leitura: a equipe vê; quem não tem temperaturas não vê o chamado.
    const lido=(await app_(equipe,'/v1/manutencao')).json().manutencao;
    assert.equal(lido.chamados.find(x=>x.id===id).situacaoRotulo,'Resolvido');
    assert.deepEqual((await app_(validades,'/v1/manutencao')).json().manutencao.chamados,[]);
  }finally{await app.close();}
});

test('plano preventivo e calibração: só a gestão grava; realização com a sessão; calibração imutável com certificado',async()=>{
  const {app,headers,enviar,equipe,app_}=await cenario();
  try{
    const hoje=hojeEmSaoPaulo();
    const plano=randomUUID(),salvarPlano=(dados,versaoBase=0,h=headers)=>app.inject({method:'POST',url:'/v1/portal/manutencao/planos',headers:h,payload:{id:plano,versaoBase,dados}});
    assert.equal((await app_(equipe,'/v1/manutencao/planos',{id:plano,versaoBase:0,dados:{equipamentoId:EQUIPAMENTO,titulo:'Limpeza',periodicidade:'MENSAL',inicio:hoje}})).statusCode,403);
    assert.equal((await salvarPlano({equipamentoId:EQUIPAMENTO,titulo:'Limpeza do condensador',periodicidade:'DIARIA',inicio:hoje})).json().erro,MENSAGENS.PLANO_PERIODICIDADE_INVALIDA);
    assert.equal((await salvarPlano({equipamentoId:randomUUID(),titulo:'Limpeza do condensador',periodicidade:'MENSAL',inicio:hoje})).json().erro,MENSAGENS.EQUIPAMENTO_INVALIDO);
    const criado=await salvarPlano({equipamentoId:EQUIPAMENTO,titulo:'Limpeza do condensador',periodicidade:'MENSAL',inicio:'2026-01-05'});
    assert.equal(criado.statusCode,200,criado.body);
    assert.equal((await salvarPlano({equipamentoId:EQUIPAMENTO,titulo:'Limpeza do condensador',periodicidade:'MENSAL',inicio:'2026-01-05'})).json().plano.versao,1,'C1');
    assert.equal((await salvarPlano({realizadaEm:'2999-01-01'},1)).json().erro,MENSAGENS.PLANO_REALIZACAO_INVALIDA);
    const feito=await salvarPlano({realizadaEm:hoje,observacaoDaRealizacao:'Técnico da Frio Sul'},1);
    assert.equal(feito.statusCode,200,feito.body);
    assert.equal(feito.json().plano.ultimaRealizacao,hoje);assert.equal(feito.json().plano.realizacoes[0].porNome!=null,true);
    assert.equal((await salvarPlano({equipamentoId:randomUUID()},2)).json().erro,MENSAGENS.PLANO_IMUTAVEL);
    const visto=(await app.inject({url:'/v1/portal/manutencao',headers})).json().manutencao;
    const p=visto.planos.find(x=>x.id===plano);
    assert.equal(p.proximaEm,proximaPreventiva('2026-01-05',hoje,'MENSAL'));assert.equal(p.prazo.codigo,'EM_DIA');

    // Calibração reprovada vira pendência crítica; certificado é um documento da unidade.
    const doc=randomUUID();
    assert.equal((await enviar({entidade:'documento',registroId:doc,tipo:'criacao',versaoBase:0,corpo:JSON.stringify({id:doc,unidadeId:localIds.unit,titulo:'Certificado RBC 4471',tipo:'OUTRO',versao:1,emitidoEmIso:hoje})})).aceitos?.length,1);
    const cal=randomUUID(),salvarCal=(dados,versaoBase=0)=>app.inject({method:'POST',url:'/v1/portal/manutencao/calibracoes',headers,payload:{id:cal,versaoBase,dados}});
    const dados={equipamentoId:EQUIPAMENTO,instrumento:'Termômetro espeto TP-101',calibradoEm:hoje,padraoDeReferencia:'Termômetro padrão RBC',desvioC:1.5,toleranciaC:1,validadeMeses:12};
    assert.equal((await salvarCal({...dados,toleranciaC:0})).json().erro,MENSAGENS.CALIBRACAO_TOLERANCIA_INVALIDA);
    assert.equal((await salvarCal({...dados,calibradoEm:'2999-01-01'})).json().erro,MENSAGENS.CALIBRACAO_DATA_INVALIDA);
    assert.equal((await salvarCal({...dados,certificadoDocumentoId:randomUUID()})).json().erro,MENSAGENS.CALIBRACAO_CERTIFICADO_INVALIDO);
    const gravada=await salvarCal(dados);
    assert.equal(gravada.statusCode,200,gravada.body);
    assert.equal(gravada.json().calibracao.aprovada,false);assert.equal(gravada.json().calibracao.proximaEm,proximaCalibracao(hoje,12));
    assert.equal((await salvarCal(dados)).json().calibracao.versao,1,'C1');
    assert.equal((await salvarCal({desvioC:0.2},1)).json().erro,MENSAGENS.CALIBRACAO_IMUTAVEL);
    const comCertificado=await salvarCal({certificadoDocumentoId:doc},1);
    assert.equal(comCertificado.statusCode,200,comCertificado.body);assert.equal(comCertificado.json().calibracao.certificadoTitulo,'Certificado RBC 4471');
    const pend=(await app_(equipe,'/v1/manutencao')).json().manutencao.pendencias;
    assert.deepEqual(pend.map(x=>[x.tipo,x.critica]),[['CALIBRACAO_REPROVADA',true]]);
    assert.equal((await app_(equipe,'/v1/manutencao/calibracoes',{id:randomUUID(),versaoBase:0,dados})).statusCode,403);
  }finally{await app.close();}
});
