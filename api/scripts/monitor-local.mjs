import { pathToFileURL } from 'node:url';
import { writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export function localOrigin(value) {
  const url=new URL(value);
  if (!['http:','https:'].includes(url.protocol)||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password||url.search||url.hash||url.pathname!=='/') {
    throw new Error('O monitor local aceita apenas uma origem loopback sem credenciais ou parâmetros.');
  }
  return url.origin;
}

export async function probeLocal(origin,{fetchImplementation=fetch,timeoutMs=5000,slowMs=2000}={}) {
  const base=localOrigin(origin);
  const endpoints=await Promise.all(['/health','/ready'].map(async path=>{
    const start=performance.now();
    try {
      const response=await fetchImplementation(base+path,{signal:AbortSignal.timeout(timeoutMs),redirect:'error'});
      // Do not retain response bodies: errors can contain operational data.
      await response.body?.cancel();
      const elapsedMs=Math.round(performance.now()-start);
      return {path,status:response.status,ok:response.ok,elapsedMs,slow:elapsedMs>slowMs};
    } catch { return {path,status:null,ok:false,elapsedMs:Math.round(performance.now()-start),slow:false}; }
  }));
  return {checkedAt:new Date().toISOString(),ok:endpoints.every(x=>x.ok&&!x.slow),endpoints};
}

export function advanceMonitor(previous,probe,{failureThreshold=3,recoveryThreshold=2}={}) {
  if (!Number.isInteger(failureThreshold)||failureThreshold<1||!Number.isInteger(recoveryThreshold)||recoveryThreshold<1) throw new Error('Limiares inválidos.');
  const old=previous||{failures:0,successes:0,incident:false,events:[]};
  const failures=probe.ok?0:old.failures+1, successes=probe.ok?old.successes+1:0;
  let incident=old.incident;
  const events=[...old.events];
  if (!incident&&failures>=failureThreshold) { incident=true; events.push({at:probe.checkedAt,type:'indisponivel'}); }
  else if (incident&&successes>=recoveryThreshold) { incident=false; events.push({at:probe.checkedAt,type:'recuperado'}); }
  return {...probe,failures,successes,incident,events:events.slice(-100)};
}

export async function runMonitor({origin='http://127.0.0.1:8080',output='tmp/operacao-local/monitor.json',once=false,intervalMs=30000,signal}={}) {
  localOrigin(origin);
  if (!Number.isInteger(intervalMs)||intervalMs<10000) throw new Error('Intervalo mínimo: 10 segundos.');
  const path=resolve(output);
  await mkdir(dirname(path),{recursive:true});
  let state;
  do {
    const oldEventCount=state?.events.length||0;
    state=advanceMonitor(state,await probeLocal(origin));
    await writeFile(path+'.next',JSON.stringify({...state,scope:'localhost; nenhum alerta enviado a terceiros'},null,2)+'\n',{mode:0o600});
    await rename(path+'.next',path);
    const latest=state.events.at(-1);
    if (state.events.length!==oldEventCount) process.stdout.write(`Monitor local: ${latest.type}\n`);
    if (once) return state;
    try { await sleep(intervalMs,undefined,{signal}); } catch (e) { if(e.name==='AbortError') return state; throw e; }
  } while (!signal?.aborted);
  return state;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const args=process.argv.slice(2);
  const option=name=>{const index=args.indexOf(name);return index>=0?args[index+1]:undefined;};
  const controller=new AbortController();
  process.once('SIGINT',()=>controller.abort()); process.once('SIGTERM',()=>controller.abort());
  try {
    const result=await runMonitor({origin:option('--api')||undefined,output:option('--output')||undefined,once:args.includes('--once'),signal:controller.signal});
    if(args.includes('--once')) { process.stdout.write(`Monitor local: ${result.ok?'disponível':'falha'}\n`); process.exitCode=result.ok?0:1; }
  } catch { process.stderr.write('Não foi possível executar o monitor local. Confira origem, caminho e permissões.\n'); process.exitCode=1; }
}
