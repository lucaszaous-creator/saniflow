import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

// Teste de desempenho relativo (CLAUDE.md, relatório de 02/11): o snapshot do
// portal com 10× registros não pode custar mais que ~15× o de 1× na MESMA
// máquina, e a memória tem de crescer de forma linear. Nada de tempo absoluto:
// runner lento deixa as duas medidas lentas, e a razão continua a mesma. Cada
// tamanho roda em processo próprio, para o pico de memória (maxRSS) ser só dele.
const run=promisify(execFile);
const medidor=fileURLToPath(new URL('./support/medir-snapshot.mjs',import.meta.url));
async function medir(total,consulta=''){
  const {stdout}=await run(process.execPath,['--expose-gc',medidor,String(total),'5',consulta],{timeout:120_000,maxBuffer:1<<20});
  return JSON.parse(stdout);
}

test('snapshot do portal: 10× registros custa no máximo 15× em tempo e cresce linear em memória',{timeout:240_000},async()=>{
  const base=await medir(0);
  const um=await medir(1000),dez=await medir(10000);
  const tempo=dez.medianaMs/um.medianaMs;
  // Memória que o snapshot acrescenta ao processo vazio (mesmo app, sem registros).
  const memoria=(dez.rssPicoKb-base.rssPicoKb)/Math.max(1,um.rssPicoKb-base.rssPicoKb);
  const tamanho=dez.bytes/um.bytes;
  console.log(JSON.stringify({porReferencia:(dez.medianaMs/dez.referenciaMs).toFixed(1),tempo:tempo.toFixed(2),memoria:memoria.toFixed(2),tamanho:tamanho.toFixed(2),um,dez,base}));
  assert.ok(tamanho>8&&tamanho<12,`a resposta tem de crescer com os dados (${tamanho.toFixed(1)}×)`);
  assert.ok(tempo<=15,`10× registros custou ${tempo.toFixed(1)}× o tempo de 1× (limite 15×)`);
  assert.ok(memoria<=15,`10× registros usou ${memoria.toFixed(1)}× a memória de 1× (limite 15×)`);
  // A razão sozinha não pega custo alto por linha (o formatador Intl recriado
  // dava 14× com 38 s). A referência é ler e escrever o JSON da própria
  // resposta na mesma máquina: montar o snapshot não pode custar 40 vezes isso
  // (corrigido: cerca de 8×; com o formatador recriado: mais de 600×).
  const porReferencia=dez.medianaMs/dez.referenciaMs;
  assert.ok(porReferencia<=40,`o snapshot custou ${porReferencia.toFixed(0)}× ler e escrever o próprio JSON (limite 40×)`);
});

test('a janela de 90 dias recorta a resposta e mantém o custo por byte',{timeout:120_000},async()=>{
  const completo=await medir(10000),janela=await medir(10000,'?dias=90');
  assert.ok(janela.bytes<completo.bytes*0.9,`a janela recorta a resposta (${janela.bytes} de ${completo.bytes} bytes)`);
  // Dois processos separados variam com a carga do runner; a comparação é com a
  // referência de cada um (ler e escrever o próprio JSON), como no teste acima.
  const porReferencia=janela.medianaMs/janela.referenciaMs;
  assert.ok(porReferencia<=40,`a janela custou ${porReferencia.toFixed(0)}× ler e escrever o próprio JSON (limite 40×)`);
});
