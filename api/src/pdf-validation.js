import { Worker } from 'node:worker_threads';

let active=0;
const invalid=()=>Object.assign(new Error('Selecione um PDF válido de até 10 MB, sem senha, scripts ou anexos internos.'),{statusCode:400});
export async function validatedPdf(encoded,name){
  if(typeof name!=='string'||!name.trim().toLowerCase().endsWith('.pdf')||typeof encoded!=='string'||encoded.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw invalid();
  const content=Buffer.from(encoded,'base64');
  if(content.length>10*1024*1024||content.subarray(0,5).toString('ascii')!=='%PDF-'||content.toString('base64')!==encoded||!/%%EOF\s*$/.test(content.subarray(-2048).toString('latin1')))throw invalid();
  if(active>=2)throw Object.assign(new Error('O envio está ocupado. Aguarde e tente novamente.'),{statusCode:503});
  active++;
  try{
    const valid=await new Promise(resolve=>{
      const worker=new Worker(new URL('./pdf-worker.js',import.meta.url),{workerData:content,stdout:true,stderr:true,resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:16}});
      worker.stdout.resume();worker.stderr.resume();
      let finished=false;
      const finish=async value=>{if(finished)return;finished=true;clearTimeout(timer);await worker.terminate().catch(()=>{});resolve(value);};
      const timer=setTimeout(()=>finish(false),3000);
      worker.once('message',value=>finish(value===true));
      worker.once('error',()=>finish(false));
      worker.once('exit',()=>finish(false));
    });
    if(!valid)throw invalid();
    return content;
  }finally{active--;}
}
