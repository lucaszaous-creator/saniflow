// Processo filho do teste de desempenho relativo (desempenho-snapshot.test.js):
// semeia N registros no simulador, mede o snapshot do portal e responde em JSON.
// Rodar em processo próprio deixa o pico de memória (maxRSS) só desta medição.
import { mkdtemp,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildLocalApp,localCredentials,localIds } from '../../scripts/localhost-app.mjs';
import { startLocalTrial } from '../local-trial.mjs';

const total=Number(process.argv[2]),repeticoes=Number(process.argv[3]||3),consulta=process.argv[4]||'';
const origin='http://localhost:4173',DIA=86_400_000,agora=Date.now();
const directory=await mkdtemp(join(tmpdir(),'bopra-desempenho-'));
const statePath=join(directory,'state.json');
try{
  let app=await buildLocalApp({statePath});
  await startLocalTrial(app);await app.close();
  const state=JSON.parse(await (await import('node:fs/promises')).readFile(statePath,'utf8'));
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const record=(n,corpo,atualizado)=>({id:id(n),unidadeId:localIds.unit,versao:1,atualizadoEm:new Date(atualizado).toISOString(),corpo:{id:id(n),unidadeId:localIds.unit,...corpo}});
  const equipamentos=Array.from({length:10},(_,i)=>record(9_000_000+i,{nome:'Geladeira '+i,minimo:0,maximo:5,turnos:['MANHA','TARDE'],ativo:true},agora-200*DIA));
  state.records.equipamento=equipamentos;state.records.medicao=[];state.records.lote=[];state.records.produto=state.records.produto||[];
  // Mesma mistura do relatório: 60% medição, 15% lote, o resto em cadastros; espalhados por 120 dias.
  for(let n=0;n<total;n++){
    const em=agora-Math.floor((n*7919)%(120*1440))*60_000;
    if(n%100<75&&n%100>=60)state.records.lote.push({timeZone:'America/Sao_Paulo',...record(n,{produtoId:id(8_000_000),nomeDoProduto:'Arroz '+n,codigo:'L'+n,condicao:'RESFRIADO',quantidade:2,unidadeDeMedida:'kg',
      manipuladoEmIso:'2026-10-01T10:00:00-03:00',venceEmIso:'2026-10-04T23:59:00-03:00',...(n%3?{baixaEmMillis:em,baixaMotivo:'CONSUMO'}:{})},em)});
    else if(n%100<60)state.records.medicao.push(record(n,{equipamentoId:equipamentos[n%10].id,nomeDoEquipamento:'Geladeira '+(n%10),leitura:(n%90)/10,minimo:0,maximo:5,dentroDaFaixa:(n%90)/10<=5,
      turno:n%2?'MANHA':'TARDE',emMillis:em,autorId:localIds.user,autorNome:'Pessoa da cozinha',...(n%7===0?{acaoCorretiva:'Porta ajustada'}:{})},em));
    else state.records.produto.push(record(n,{nome:'Produto '+n,categoria:'Preparações',unidadeDeMedida:'kg',ativo:true},em));
  }
  await writeFile(statePath,JSON.stringify(state));
  app=await buildLocalApp({statePath,globalRateLimitMax:1e6});
  const login=await app.inject({method:'POST',url:'/v1/web/acesso/entrar',headers:{origin},payload:localCredentials});
  const headers={origin,cookie:login.headers['set-cookie'].map(value=>value.split(';')[0]).join('; ')};
  const url='/v1/portal/snapshot'+consulta;
  const aquecimento=await app.inject({url,headers});
  if(aquecimento.statusCode!==200)throw new Error('snapshot '+aquecimento.statusCode+' '+aquecimento.body);
  global.gc?.();
  const rssAntes=process.resourceUsage().maxRSS,heapAntes=process.memoryUsage().heapUsed;
  const tempos=[];let bytes=0,picoHeap=heapAntes;
  for(let i=0;i<repeticoes;i++){
    const inicio=performance.now();
    const r=await app.inject({url,headers});
    tempos.push(performance.now()-inicio);bytes=r.rawPayload.length;
    picoHeap=Math.max(picoHeap,process.memoryUsage().heapUsed);
  }
  tempos.sort((a,b)=>a-b);
  // Referência da mesma máquina: ler e escrever de novo o JSON da própria resposta.
  const ultima=await app.inject({url,headers}),texto=ultima.payload,referencias=[];
  for(let i=0;i<repeticoes;i++){const inicio=performance.now();JSON.stringify(JSON.parse(texto));referencias.push(performance.now()-inicio);}
  referencias.sort((a,b)=>a-b);
  await app.close();
  process.stdout.write(JSON.stringify({total,medianaMs:tempos[Math.floor(tempos.length/2)],referenciaMs:referencias[Math.floor(referencias.length/2)],bytes,
    rssKb:process.resourceUsage().maxRSS-rssAntes,heapMb:(picoHeap-heapAntes)/2**20,rssPicoKb:process.resourceUsage().maxRSS}));
}finally{await rm(directory,{recursive:true,force:true});}
