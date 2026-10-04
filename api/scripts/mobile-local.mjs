// The API event loop must remain alive while the native HTTP client runs.
import { spawn } from 'node:child_process';
import { readFile, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export async function runMobileLocal({base,actors,password,documentId}){
  const root=new URL('../../android/',import.meta.url);
  const report=new URL('app/build/test-results/testDebugUnitTest/TEST-br.com.saniflow.MobileSupabaseLocalTest.xml',root);
  try{await unlink(report);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(process.platform==='win32')throw new Error('O gate móvel integrado usa o runner Linux configurado.');
  const phases=new Set(['login','snapshot','produto','lote','lote_reserva','lote_replay','lote_permissao','lote_criacao','lote_segundo','lote_duplicado','lote_baixa','medicao','visita','jpeg','vinculo','pdf','refresh','logout']);
  let lastPhase=null,tail='',spawnFailed=false,timedOut=false;
  const child=spawn('bash',['./gradlew','testDebugUnitTest','--tests','br.com.saniflow.MobileSupabaseLocalTest','--rerun-tasks','--no-daemon'],{
    cwd:fileURLToPath(root),detached:true,stdio:['ignore','pipe','pipe'],env:{...process.env,
      SANIFLOW_LOCAL_API:base,SANIFLOW_LOCAL_EMAIL_A:actors[0].email,
      SANIFLOW_LOCAL_EMAIL_B:actors[1].email,SANIFLOW_LOCAL_EMAIL_CLIENT:actors[2].email,
      SANIFLOW_LOCAL_PASSWORD:password,SANIFLOW_LOCAL_DOCUMENT_ID:documentId}
  });
  const capture=data=>{
    tail=(tail+data.toString()).slice(-8192);
    for(const match of tail.matchAll(/SANIFLOW_TEST_STAGE=([a-z_]+)/g))if(phases.has(match[1]))lastPhase=match[1];
  };
  child.stdout.on('data',capture);child.stderr.on('data',capture);
  const exitCode=await new Promise(resolve=>{
    let killTimer,finished=false;
    const finish=code=>{if(finished)return;finished=true;clearTimeout(timer);clearTimeout(killTimer);resolve(code);};
    const timer=setTimeout(()=>{
      timedOut=true;
      try{process.kill(-child.pid,'SIGTERM');}catch{}
      // A shell can close while Java descendants are still shutting down.
      // Finish only after the group has received the final kill on timeout.
      killTimer=setTimeout(()=>{try{process.kill(-child.pid,'SIGKILL');}catch{}finish(null);},5000);
    },8*60*1000);
    child.once('error',()=>{spawnFailed=true;finish(null);});
    child.once('close',code=>{if(!timedOut)finish(code);});
  });
  // Never publish Gradle output or response bodies; only safe typed test metadata.
  let xml='';try{xml=await readFile(report,'utf8');}catch{}
  capture(xml);
  const suite=xml.match(/<testsuite\b[^>]*>/)?.[0]||'';
  const count=name=>{const value=suite.match(new RegExp(`\\b${name}="(\\d+)"`));return value?Number(value[1]):null;};
  const failureType=xml.match(/<failure\b[^>]*\btype="([A-Za-z0-9_.$]+)"/)?.[1]||null;
  const failureLine=xml.match(/at br\.com\.saniflow\.MobileSupabaseLocalTest\.[A-Za-z0-9_$]+\(MobileSupabaseLocalTest\.kt:(\d{1,6})\)/)?.[1];
  const failureLocation=failureLine?`MobileSupabaseLocalTest.kt:${Number(failureLine)}`:null;
  const tests=count('tests'),failures=count('failures'),errors=count('errors'),skipped=count('skipped');
  return {passou:!timedOut&&!spawnFailed&&exitCode===0&&tests===1&&failures===0&&errors===0&&skipped===0,
    exitCode,tests,failures,errors,skipped,lastPhase,failureType,failureLocation,spawnFailed,timedOut};
}
