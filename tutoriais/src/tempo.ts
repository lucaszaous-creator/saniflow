// Linha do tempo do vídeo, em segundos. O render (renderizar.mjs) usa as
// mesmas contas para escrever as legendas e os capítulos do player.
export type Legenda = [inicio: number, fim: number, frase: string];
export type Cena = {
  imagem: string; fala: string; capitulo: string | null; balao: string; clique: boolean;
  foco: { x: number; y: number; w: number; h: number };
  audio: string; duracao: number; legendas: Legenda[];
};
export type Manifesto = {
  id: string; titulo: string; resumo: string; area: string; acao: string; trilha: string;
  cenas: Cena[];
  resumoFinal: { fala: string; itens: string[]; audio: string; duracao: number; legendas: Legenda[] };
};

export const FPS = 30;
export const ABERTURA = 2.4;
export const ANTES_DA_FALA = 0.6;
export const DEPOIS_DA_FALA = 0.3;
export const RESUMO_ANTES = 0.4;
export const RESUMO_DEPOIS = 1.8;

export function linhaDoTempo(m: Manifesto) {
  let t = ABERTURA;
  const cenas = m.cenas.map((c) => {
    const inicio = t;
    const dur = ANTES_DA_FALA + c.duracao + DEPOIS_DA_FALA;
    t += dur;
    return { inicio, dur, fala: inicio + ANTES_DA_FALA };
  });
  const resumo = { inicio: t, dur: RESUMO_ANTES + m.resumoFinal.duracao + RESUMO_DEPOIS, fala: t + RESUMO_ANTES };
  return { cenas, resumo, total: resumo.inicio + resumo.dur };
}
