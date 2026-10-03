import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';

let active=0;
const invalid=()=>Object.assign(new Error('Envie uma imagem JPEG válida de até 5 MB e 25 megapixels.'),{statusCode:400});
export function jpegCandidate(encoded,sha256){
  if(typeof encoded!=='string'||encoded.length>Math.ceil(5*1024*1024/3)*4||encoded.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||!/^[0-9a-f]{64}$/.test(sha256||''))throw invalid();
  const bytes=Buffer.from(encoded,'base64');
  if(bytes.length<4||bytes.length>5*1024*1024||bytes.toString('base64')!==encoded||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217||createHash('sha256').update(bytes).digest('hex')!==sha256)throw invalid();
  return bytes;
}
export async function validatedJpeg(encoded,sha256){return decodeJpeg(jpegCandidate(encoded,sha256));}
export async function decodeJpeg(bytes){
  if(!Buffer.isBuffer(bytes)||bytes.length<4||bytes.length>5*1024*1024||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw invalid();
  if(active>=2)throw Object.assign(new Error('O envio está ocupado. Aguarde e tente novamente.'),{statusCode:503});
  active++;
  try {
    const valid=await new Promise(resolve=>{
      const worker=new Worker(new URL('./image-worker.js',import.meta.url),{workerData:bytes,stdout:true,stderr:true,resourceLimits:{maxOldGenerationSizeMb:128,maxYoungGenerationSizeMb:16}});
      worker.stdout.resume();worker.stderr.resume();
      let finished=false;
      const finish=async value=>{if(finished)return;finished=true;clearTimeout(timer);await worker.terminate().catch(()=>{});resolve(value);};
      const timer=setTimeout(()=>finish(false),3000);
      worker.once('message',value=>finish(value===true));
      worker.once('error',()=>finish(false));
      worker.once('exit',()=>finish(false));
    });
    if(!valid)throw invalid();
    return bytes;
  } finally { active--; }
}
