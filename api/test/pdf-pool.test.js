import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { PDFDocument } from 'pdf-lib';
import { validatedPdf,warmPdfValidation,pdfValidationPool,killPdfWorkerForTest } from '../src/pdf-validation.js';

// Tarefa 4 do relatório de 02/11: dois Workers aquecidos, sem Worker novo por
// envio, com reposição quando um morre e o mesmo limite de memória.
const pdf=async(texto='POP')=>{const doc=await PDFDocument.create();doc.addPage().drawText(texto);return Buffer.from(await doc.save()).toString('base64');};
const esperar=async condicao=>{for(let i=0;i<200&&!condicao();i++)await new Promise(resolve=>setTimeout(resolve,10));assert.ok(condicao());};

test('20 envios em sequência usam os mesmos 2 Workers',async()=>{
  warmPdfValidation();
  await esperar(()=>pdfValidationPool().alive===2);
  const antes=pdfValidationPool().spawned;
  for(let i=0;i<20;i++)assert.ok((await validatedPdf(await pdf('POP '+i),'manual.pdf')).length>0);
  assert.equal(pdfValidationPool().spawned,antes,'nenhum Worker novo por envio');
  assert.deepEqual(pdfValidationPool().resourceLimits.map(limits=>limits&&limits.maxOldGenerationSizeMb),[64,64]);
});

test('o aquecido é mais rápido que abrir um Worker: 10 validações em menos tempo que 10 Workers frios',async()=>{
  // Referência medida na mesma máquina (CLAUDE.md): Worker frio por envio, como antes.
  const { Worker }=await import('node:worker_threads');
  const bytes=Buffer.from(await pdf(),'base64');
  const frio=async()=>{const w=new Worker(new URL('../src/pdf-worker.js',import.meta.url),{workerData:bytes,stdout:true,stderr:true});w.stdout.resume();w.stderr.resume();const [v]=await once(w,'message');await w.terminate();return v;};
  let inicio=performance.now();for(let i=0;i<10;i++)assert.equal(await frio(),true);const tempoFrio=performance.now()-inicio;
  inicio=performance.now();for(let i=0;i<10;i++)await validatedPdf(bytes.toString('base64'),'manual.pdf');const tempoAquecido=performance.now()-inicio;
  assert.ok(tempoAquecido<tempoFrio,`aquecido ${tempoAquecido.toFixed(0)} ms, frio ${tempoFrio.toFixed(0)} ms`);
});

test('dois envios ao mesmo tempo passam; o terceiro recebe 503',async()=>{
  const conteudo=await pdf();
  const resultados=await Promise.allSettled([validatedPdf(conteudo,'a.pdf'),validatedPdf(conteudo,'b.pdf'),validatedPdf(conteudo,'c.pdf')]);
  assert.deepEqual(resultados.map(r=>r.status),['fulfilled','fulfilled','rejected']);
  assert.equal(resultados[2].reason.statusCode,503);
  assert.ok((await validatedPdf(conteudo,'d.pdf')).length>0,'depois a vaga volta');
});

test('Worker que morre é reposto e o próximo envio funciona',async()=>{
  warmPdfValidation();await esperar(()=>pdfValidationPool().alive===2);
  const antes=pdfValidationPool().spawned;
  await killPdfWorkerForTest(0);
  await esperar(()=>pdfValidationPool().spawned===antes+1&&pdfValidationPool().alive===2);
  for(let i=0;i<4;i++)assert.ok((await validatedPdf(await pdf(),'manual.pdf')).length>0);
  // PDF malicioso continua recusado pelo Worker aquecido.
  const doc=await PDFDocument.create();doc.addPage();doc.addJavaScript('x','app.alert(1)');
  await assert.rejects(validatedPdf(Buffer.from(await doc.save()).toString('base64'),'manual.pdf'),{statusCode:400});
});
