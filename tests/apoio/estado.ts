import { readFile } from 'node:fs/promises';

// O que o servidor local gravou (api/scripts/localhost-server.mjs grava tudo em
// tmp/localhost/e2e-state.json). Os testes leem daqui a prova de que a escrita
// chegou ao servidor, sem depender de onde cada módulo guarda os seus dados.
export const ESTADO = 'tmp/localhost/e2e-state.json';

export async function lerEstado(): Promise<any> {
  return JSON.parse(await readFile(ESTADO, 'utf8'));
}

/** Todos os objetos do estado (em qualquer profundidade) que satisfazem `cond`. */
export async function noServidor(cond: (o: Record<string, any>) => boolean): Promise<Record<string, any>[]> {
  const achados: Record<string, any>[] = [];
  const andar = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach(andar); return; }
    const o = v as Record<string, any>;
    try { if (cond(o)) achados.push(o); } catch { /* objeto de outra forma */ }
    Object.values(o).forEach(andar);
  };
  andar(await lerEstado());
  return achados;
}

/** Objetos do estado com `campo` igual a `valor` (ex.: `comCampo('nome', 'Cantina')`). */
export const comCampo = (campo: string, valor: unknown) => noServidor((o) => o[campo] === valor);
