import { Worker } from 'node:worker_threads';

// Validação de PDF em 2 Workers aquecidos (relatório de 02/11, tarefa 4): abrir
// um Worker por envio custava ~300 ms; aquecido, a validação leva de 1 a 6 ms.
// Cada Worker valida um PDF por vez, com o mesmo limite de antes (3 s e 64 MB
// de heap). Estourou o prazo, morreu ou ficou sem memória: o Worker é
// encerrado, o envio é recusado e outro Worker toma o lugar.
const POOL_SIZE=2,TIMEOUT_MS=3000;
const resourceLimits={maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:16};
const workerUrl=new URL('./pdf-worker.js',import.meta.url);
const slots=Array.from({length:POOL_SIZE},()=>({worker:null,job:null}));
let nextId=0,spawned=0;
const invalid=()=>Object.assign(new Error('Selecione um PDF válido de até 10 MB, sem senha, scripts ou anexos internos.'),{statusCode:400});

function spawn(slot){
  // Sem stdout/stderr encanados: o canal deles prende o processo aberto mesmo
  // com unref. O próprio Worker cala o console (pdf-worker.js).
  const worker=new Worker(workerUrl,{resourceLimits,env:{}});
  spawned++;
  // Worker parado não segura o processo aberto (testes e encerramento).
  worker.unref();
  let online=false;
  worker.once('online',()=>{online=true;worker.unref();});
  worker.on('message',message=>{if(slot.worker===worker&&slot.job&&message?.id===slot.job.id)slot.job.finish(message.valido===true);});
  worker.on('error',()=>{});
  worker.once('exit',()=>{
    if(slot.worker!==worker)return;
    slot.worker=null;slot.job?.finish(false);
    // Reposição: um Worker que chegou a subir é trocado na hora; um que morreu
    // ao carregar fica para o próximo envio (sem laço de reinício).
    if(online)spawn(slot);
  });
  slot.worker=worker;
  return worker;
}
function retire(slot){
  const worker=slot.worker;if(!worker)return;
  slot.worker=null;worker.terminate().catch(()=>{});
  spawn(slot);
}
/** Sobe os Workers antes do primeiro envio (chamado na partida da API). */
export function warmPdfValidation(){for(const slot of slots)if(!slot.worker)spawn(slot);}
/** Para testes e métricas: Workers vivos, ocupados e quantos já foram criados. */
export const pdfValidationPool=()=>({alive:slots.filter(slot=>slot.worker).length,busy:slots.filter(slot=>slot.job).length,spawned,
  resourceLimits:slots.map(slot=>slot.worker?.resourceLimits??null)});
/** Só para teste: derruba um Worker como se ele tivesse morrido sozinho. */
export const killPdfWorkerForTest=index=>slots[index]?.worker?.terminate();

function validateInWorker(slot,content){
  const worker=slot.worker||spawn(slot);
  return new Promise(resolve=>{
    const id=++nextId;
    let timer;
    const job={id,finish:value=>{if(slot.job!==job)return;slot.job=null;clearTimeout(timer);resolve(value);}};
    slot.job=job;
    timer=setTimeout(()=>{job.finish(false);retire(slot);},TIMEOUT_MS);
    // Cópia própria: o Buffer do pedido pode ser uma fatia do pool do Node.
    const bytes=new Uint8Array(content);
    try{worker.postMessage({id,bytes},[bytes.buffer]);}catch{job.finish(false);retire(slot);}
  });
}

export async function validatedPdf(encoded,name){
  if(typeof name!=='string'||!name.trim().toLowerCase().endsWith('.pdf')||typeof encoded!=='string'||encoded.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw invalid();
  const content=Buffer.from(encoded,'base64');
  if(content.length>10*1024*1024||content.subarray(0,5).toString('ascii')!=='%PDF-'||content.toString('base64')!==encoded||!/%%EOF\s*$/.test(content.subarray(-2048).toString('latin1')))throw invalid();
  const slot=slots.find(item=>!item.job);
  if(!slot)throw Object.assign(new Error('O envio está ocupado. Aguarde e tente novamente.'),{statusCode:503});
  const valid=await validateInWorker(slot,content);
  if(!valid)throw invalid();
  return content;
}
