import { useEffect, useState } from 'react';
import {
  AbsoluteFill, Audio, Easing, Img, OffthreadVideo, Sequence, continueRender, delayRender, interpolate, spring, staticFile,
  useCurrentFrame, useVideoConfig,
} from 'remotion';

// Vídeo comercial vertical (1080 × 1920) para Reels e Story. O roteiro vem
// por inputProps (renderizar-comercial.mjs): cenas com início e fim em
// segundos, a narração e as palavras com tempo para a legenda.

export const FPS_COMERCIAL = 30;

const C = {
  papel: '#F6F5F0', cartao: '#FFFFFF', tinta: '#0B1324', tinta2: '#2B3550', tinta3: '#4A5470', linha: '#E3E4EA',
  acento: '#1D4ED8', acentoFundo: '#E8EEFF', ambar: '#F2B544', menta: '#7FE0A8', noite: '#0B1324',
  ok: '#0B6B4C', okFundo: '#E3F3EA', atencao: '#8A5A00', atencaoFundo: '#FFF4DF', critico: '#B42318', criticoFundo: '#FDECEA',
};
const TITULO = '"Bricolage Grotesque", "Helvetica Neue", Arial, sans-serif';
const TEXTO = 'Figtree, "Segoe UI", Arial, sans-serif';

type Tom = 'critico' | 'atencao' | 'ok' | 'acento';
const TONS: Record<Tom, { cor: string; fundo: string }> = {
  critico: { cor: C.critico, fundo: C.criticoFundo }, atencao: { cor: C.atencao, fundo: C.atencaoFundo },
  ok: { cor: C.ok, fundo: C.okFundo }, acento: { cor: C.acento, fundo: C.acentoFundo },
};

export type Selo = { t: number; ate?: number; texto: string; detalhe?: string; tom: Tom; x: number; y: number; giro?: number };
export type Cena =
  | { tipo: 'gancho'; inicio: number; fim: number; linhas: { t: number; texto: string; destaque?: boolean }[]; selos?: Selo[]; numero?: { t: number; de: number; ate: number; sufixo: string; rotulo: string } }
  | { tipo: 'riscar'; inicio: number; fim: number; itens: { t: number; texto: string }[]; risco: number; frase: string }
  | { tipo: 'marca'; inicio: number; fim: number; antes: string }
  | { tipo: 'celular'; inicio: number; fim: number; telas: { t: number; imagem: string; rolar?: [number, number] }[]; selos?: Selo[]; chamada?: { t: number; texto: string } }
  | { tipo: 'final'; inicio: number; fim: number; cta: string; endereco: string; texto?: string; provas?: string[] }
  | { tipo: 'desktop'; inicio: number; fim: number; video: string; largura: number; altura: number; trechos: Trecho[]; cliques: Toque[]; cursor: Toque[]; focos: Foco[]; atos: { t: number; texto: string; tom: Tom }[]; selos?: Selo[] }
  | { tipo: 'app'; inicio: number; fim: number; largura: number; altura: number; barra: number; quadros: { t: number; imagem: string; rolar?: [number, number] }[]; toques: Toque[]; hora?: string; ato?: { texto: string; tom: Tom }; selos?: Selo[] }
  | { tipo: 'montagem'; inicio: number; fim: number; web: string; celulares: string[]; atrasos?: number[] }
  | { tipo: 'uso'; inicio: number; fim: number; video: string; largura: number; trechos: Trecho[]; toques: Toque[]; selos?: Selo[] };
// Trecho da gravação (de/ate, segundos do vídeo gravado) tocado entre inicio e
// fim da narração; a velocidade se ajusta para caber.
export type Trecho = { inicio: number; fim: number; de: number; ate: number; zoom?: [number, number] };
export type Toque = { t: number; x: number; y: number };
export type Foco = { t: number; x: number; y: number; w: number; h: number };
export type Palavra = { p: string; i: number; f: number };
export type RoteiroComercial = { legendaNoTopo?: boolean; duracao: number; narracao: string; atrasoNarracao: number; cenas: Cena[]; palavras: Palavra[]; aviso: string };

const sobe = (frame: number, fps: number, atraso = 0, rigidez = 140) =>
  spring({ frame: frame - atraso, fps, config: { damping: 16, stiffness: rigidez, mass: 0.7 } });

export const Comercial: React.FC<{ roteiro: RoteiroComercial }> = ({ roteiro }) => {
  const { fps } = useVideoConfig();
  const frame = useCurrentFrame();
  const [pronto] = useState(() => delayRender('fontes'));
  useEffect(() => {
    const faces = [
      new FontFace('Bricolage Grotesque', `url(${staticFile('fontes/bricolage-grotesque-latin.woff2')})`, { weight: '200 800' }),
      new FontFace('Figtree', `url(${staticFile('fontes/figtree-latin.woff2')})`, { weight: '300 900' }),
    ];
    Promise.all(faces.map((f) => f.load().then((ok) => (document.fonts as unknown as Set<FontFace>).add(ok))))
      .then(() => continueRender(pronto)).catch(() => continueRender(pronto));
  }, [pronto]);
  const f = (s: number) => Math.round(s * fps);
  const total = roteiro.duracao;
  const trilha = interpolate(frame, [0, f(0.6), f(total - 1.4), f(total)], [0, 0.16, 0.16, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const t = frame / fps - roteiro.atrasoNarracao;
  return (
    <AbsoluteFill style={{ background: C.papel, fontFamily: TEXTO, color: C.tinta2 }}>
      <Audio src={staticFile('trilha.mp3')} volume={trilha} loop />
      <Sequence from={f(roteiro.atrasoNarracao)}><Audio src={staticFile(roteiro.narracao)} /></Sequence>
      {roteiro.cenas.map((cena, i) => (
        <Sequence key={i} from={f(cena.inicio + roteiro.atrasoNarracao)} durationInFrames={f(cena.fim - cena.inicio)}>
          <Transicao duracao={f(cena.fim - cena.inicio)} ultima={i === roteiro.cenas.length - 1}>
            <CenaComercial cena={cena} />
          </Transicao>
        </Sequence>
      ))}
      {!roteiro.cenas.some((c) => c.tipo === 'final' && t >= c.inicio) && <Legenda palavras={roteiro.palavras} t={t} topo={roteiro.legendaNoTopo} />}
      <Aviso texto={roteiro.aviso} roteiro={roteiro} />
    </AbsoluteFill>
  );
};

const Transicao: React.FC<{ duracao: number; ultima: boolean; children: React.ReactNode }> = ({ duracao, ultima, children }) => {
  const frame = useCurrentFrame();
  const entra = interpolate(frame, [0, 7], [0, 1], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const sai = ultima ? 1 : interpolate(frame, [duracao - 6, duracao], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const escala = interpolate(entra, [0, 1], [1.04, 1]);
  return <AbsoluteFill style={{ opacity: Math.min(entra, sai), transform: `scale(${escala})` }}>{children}</AbsoluteFill>;
};

const CenaComercial: React.FC<{ cena: Cena }> = ({ cena }) => {
  switch (cena.tipo) {
    case 'gancho': return <Gancho cena={cena} />;
    case 'riscar': return <Riscar cena={cena} />;
    case 'marca': return <Marca cena={cena} />;
    case 'celular': return <Celular cena={cena} />;
    case 'final': return <Final cena={cena} />;
    case 'uso': return <Uso cena={cena} />;
    case 'desktop': return <Desktop cena={cena} />;
    case 'app': return <App cena={cena} />;
    case 'montagem': return <Montagem cena={cena} />;
  }
};

// Os tempos dentro de cada cena são absolutos (segundos da narração); a cena
// converte para o seu próprio relógio.
const useRelogio = (inicio: number) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return { frame, fps, desde: (t: number) => Math.round((t - inicio) * fps) };
};

const SeloFlutuante: React.FC<{ selo: Selo; inicio: number }> = ({ selo, inicio }) => {
  const { frame, fps, desde } = useRelogio(inicio);
  const sai = selo.ate === undefined ? 1 : interpolate(frame, [desde(selo.ate), desde(selo.ate) + 8], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const p = sobe(frame, fps, desde(selo.t), 170) * sai;
  const flutua = Math.sin((frame + selo.x) / 18) * 6;
  const tom = TONS[selo.tom];
  return (
    <div style={{
      position: 'absolute', left: selo.x, top: selo.y, transform: `translateY(${(1 - p) * 40 + flutua}px) scale(${0.6 + p * 0.4}) rotate(${selo.giro ?? 0}deg)`,
      opacity: p, background: C.cartao, borderRadius: 34, padding: '22px 28px', boxShadow: '0 24px 60px rgba(11,19,36,.16), 0 2px 6px rgba(11,19,36,.06)',
      display: 'grid', gap: 10, minWidth: 300, maxWidth: 440,
    }}>
      <span style={{ justifySelf: 'start', background: tom.fundo, color: tom.cor, borderRadius: 999, padding: '6px 18px', font: `700 26px/1.2 ${TEXTO}` }}>{selo.texto}</span>
      {selo.detalhe && <span style={{ font: `700 34px/1.15 ${TITULO}`, color: C.tinta, letterSpacing: '-0.02em' }}>{selo.detalhe}</span>}
    </div>
  );
};

const Gancho: React.FC<{ cena: Extract<Cena, { tipo: 'gancho' }> }> = ({ cena }) => {
  const { frame, fps, desde } = useRelogio(cena.inicio);
  const n = cena.numero;
  const pn = n ? interpolate(frame, [desde(n.t), desde(n.t) + fps * 0.9], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) }) : 0;
  const valor = n ? n.de + (n.ate - n.de) * pn : 0;
  const aparece = n ? sobe(frame, fps, desde(n.t)) : 0;
  return (
    <AbsoluteFill>
      {n && (
        <div style={{ position: 'absolute', left: 72, right: 72, top: 330, opacity: aparece, transform: `translateY(${(1 - aparece) * 30}px)` }}>
          <div style={{ font: `600 34px/1.2 ${TEXTO}`, color: C.tinta3 }}>{n.rotulo}</div>
          <div style={{ font: `800 260px/0.95 ${TITULO}`, letterSpacing: '-0.06em', color: pn > 0.55 ? C.critico : C.tinta, fontVariantNumeric: 'tabular-nums' }}>
            {valor.toFixed(1).replace('.', ',')}<span style={{ fontSize: 120 }}>{n.sufixo}</span>
          </div>
        </div>
      )}
      <div style={{ position: 'absolute', left: 72, right: 72, top: n ? 820 : 520, display: 'grid', gap: 6 }}>
        {cena.linhas.map((l, i) => {
          const p = sobe(frame, fps, desde(l.t), 180);
          return (
            <div key={i} style={{ overflow: 'hidden', paddingBottom: 12 }}>
              <div style={{ transform: `translateY(${(1 - p) * 110}%)`, font: `800 112px/1.0 ${TITULO}`, letterSpacing: '-0.045em', color: l.destaque ? C.acento : C.tinta }}>
                <span style={l.destaque ? { boxShadow: `inset 0 -0.14em 0 ${C.ambar}` } : undefined}>{l.texto}</span>
              </div>
            </div>
          );
        })}
      </div>
      {cena.selos?.map((s, i) => <SeloFlutuante key={i} selo={s} inicio={cena.inicio} />)}
    </AbsoluteFill>
  );
};

const Riscar: React.FC<{ cena: Extract<Cena, { tipo: 'riscar' }> }> = ({ cena }) => {
  const { frame, fps, desde } = useRelogio(cena.inicio);
  const risco = interpolate(frame, [desde(cena.risco), desde(cena.risco) + 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) });
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: 72, right: 72, top: 400, display: 'grid', gap: 26 }}>
        {cena.itens.map((it, i) => {
          const p = sobe(frame, fps, desde(it.t), 170);
          const r = interpolate(risco, [i * 0.18, i * 0.18 + 0.5], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
          return (
            <div key={i} style={{ opacity: p, transform: `translateX(${(1 - p) * -60}px)`, background: C.cartao, borderRadius: 36, padding: '30px 40px', boxShadow: '0 18px 50px rgba(11,19,36,.10)', position: 'relative', justifySelf: 'start' }}>
              <span style={{ font: `800 88px/1 ${TITULO}`, letterSpacing: '-0.04em', color: interpolate(r, [0, 1], [0, 1]) > 0.5 ? C.tinta3 : C.tinta }}>{it.texto}</span>
              <div style={{ position: 'absolute', left: 30, top: '52%', height: 12, width: `calc(${r * 100}% - 60px)`, background: C.critico, borderRadius: 6 }} />
            </div>
          );
        })}
        <div style={{ marginTop: 30, font: `700 54px/1.15 ${TITULO}`, letterSpacing: '-0.03em', color: C.critico, opacity: risco }}>{cena.frase}</div>
      </div>
    </AbsoluteFill>
  );
};

const Marca: React.FC<{ cena: Extract<Cena, { tipo: 'marca' }> }> = ({ cena }) => {
  const { frame, fps } = useRelogio(cena.inicio);
  const p = sobe(frame, fps, 4, 120);
  const brilho = interpolate(frame, [8, 30], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'grid', gap: 36, justifyItems: 'center', transform: `scale(${0.7 + p * 0.3})`, opacity: p }}>
        <div style={{ font: `700 56px/1.1 ${TITULO}`, color: C.tinta3, letterSpacing: '-0.03em' }}>{cena.antes}</div>
        <Img src={staticFile('bopra-logotipo.svg')} style={{ width: 760 }} />
        <div style={{ height: 14, width: 520 * brilho, background: C.ambar, borderRadius: 8 }} />
      </div>
    </AbsoluteFill>
  );
};

const LARG_TELA = 640, ALT_TELA = Math.round(640 * 844 / 390);
const Celular: React.FC<{ cena: Extract<Cena, { tipo: 'celular' }> }> = ({ cena }) => {
  const { frame, fps, desde } = useRelogio(cena.inicio);
  const p = sobe(frame, fps, 0, 110);
  const atual = [...cena.telas].reverse().find((tl) => desde(tl.t) <= frame) ?? cena.telas[0];
  const idx = cena.telas.indexOf(atual);
  const fimTela = idx + 1 < cena.telas.length ? desde(cena.telas[idx + 1].t) : desde(cena.fim);
  const ini = desde(atual.t);
  const [de, ate] = atual.rolar ?? [0, 0];
  const rola = interpolate(frame, [ini + 6, fimTela], [de, ate], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.quad) });
  const troca = interpolate(frame, [ini, ini + 8], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const giro = interpolate(frame, [0, desde(cena.fim)], [-3, 2]);
  const ch = cena.chamada;
  const pc = ch ? sobe(frame, fps, desde(ch.t), 170) : 0;
  return (
    <AbsoluteFill>
      {ch && (
        <div style={{ position: 'absolute', left: 72, right: 72, top: 270, font: `800 76px/1.02 ${TITULO}`, letterSpacing: '-0.04em', color: C.tinta, opacity: pc, transform: `translateY(${(1 - pc) * 30}px)` }}>{ch.texto}</div>
      )}
      <div style={{
        position: 'absolute', left: (1080 - LARG_TELA - 28) / 2, top: ch ? 520 : 360, width: LARG_TELA + 28, height: ALT_TELA + 28,
        borderRadius: 96, background: C.noite, padding: 14, boxShadow: '0 50px 120px rgba(11,19,36,.28), 0 0 0 2px rgba(11,19,36,.4)',
        transform: `translateY(${(1 - p) * 500}px) rotate(${giro}deg)`,
      }}>
        <div style={{ width: LARG_TELA, height: ALT_TELA, borderRadius: 82, overflow: 'hidden', position: 'relative', background: C.papel }}>
          <Img src={staticFile(atual.imagem)} style={{ position: 'absolute', left: 0, top: 58, width: LARG_TELA, transform: `translateY(${-rola}px)`, opacity: troca }} />
          <div style={{ position: 'absolute', top: 14, left: '50%', marginLeft: -75, width: 150, height: 42, borderRadius: 20, background: C.noite }} />
        </div>
      </div>
      {cena.selos?.map((s, i) => <SeloFlutuante key={i} selo={s} inicio={cena.inicio} />)}
    </AbsoluteFill>
  );
};

const Final: React.FC<{ cena: Extract<Cena, { tipo: 'final' }> }> = ({ cena }) => {
  const { frame, fps } = useRelogio(cena.inicio);
  const p = sobe(frame, fps, 0, 120);
  const linha = interpolate(frame, [14, 34], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const botao = sobe(frame, fps, 20, 160);
  const pulso = 0.5 + 0.5 * Math.sin(frame / 7);
  const zoom = interpolate(frame, [0, fps * 8], [1, 1.035], { extrapolateRight: 'clamp' });
  const provas = cena.provas ?? ['Temperaturas', 'Validades', 'Visitas'];
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', transform: `scale(${zoom})` }}>
      <div style={{ position: 'absolute', top: 1430, display: 'flex', gap: 18 }}>
        {provas.map((pr, i) => {
          const q = sobe(frame, fps, 34 + i * 6, 170);
          return (
            <span key={pr} style={{ opacity: q, transform: `translateY(${(1 - q) * 40}px)`, background: C.okFundo, color: C.ok, borderRadius: 999, padding: '14px 26px', font: `700 32px/1 ${TEXTO}`, display: 'flex', alignItems: 'center', gap: 12 }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={C.ok} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{pr}
            </span>
          );
        })}
      </div>
      <div style={{
        width: 936, marginTop: -120, background: C.noite, borderRadius: 72, padding: '80px 72px', display: 'grid', gap: 44, justifyItems: 'start',
        transform: `translateY(${(1 - p) * 200}px) scale(${0.92 + p * 0.08})`, opacity: p, boxShadow: '0 50px 120px rgba(11,19,36,.30)',
      }}>
        <Img src={staticFile('bopra-logotipo-claro.svg')} style={{ width: 420 }} />
        <div style={{ font: `800 104px/1.0 ${TITULO}`, letterSpacing: '-0.045em', color: '#fff' }}>
          Boas práticas<br />com <span style={{ color: '#9DB5FF', boxShadow: `inset 0 ${-0.14 * linha}em 0 ${C.ambar}` }}>prova.</span>
        </div>
        <div style={{ font: `500 36px/1.35 ${TEXTO}`, color: '#B9BCC6' }}>{cena.texto ?? 'Temperaturas, validades e visitas de todas as cozinhas num lugar só.'}</div>
        <div style={{
          transform: `scale(${0.8 + botao * 0.2})`, opacity: botao, background: C.acento, color: '#fff', borderRadius: 999, padding: '30px 54px',
          font: `700 44px/1 ${TEXTO}`, boxShadow: `0 0 ${30 + pulso * 40}px rgba(29,78,216,${0.45 + pulso * 0.3}), 0 14px 40px rgba(29,78,216,.45)`,
        }}>{cena.cta}</div>
        <div style={{ font: `700 50px/1 ${TITULO}`, color: C.ambar, letterSpacing: '-0.02em', opacity: botao }}>{cena.endereco}</div>
      </div>
    </AbsoluteFill>
  );
};

// Legenda queimada: o anúncio toca sem som na maior parte das telas. Frases
// curtas (até 5 palavras ou até a pontuação), a palavra falada em azul.
const frasesDe = (palavras: Palavra[]) => {
  const frases: Palavra[][] = [];
  let atual: Palavra[] = [];
  for (const w of palavras) {
    atual.push(w);
    if (/[.,?!]$/.test(w.p) || atual.length >= 5) { frases.push(atual); atual = []; }
  }
  if (atual.length) frases.push(atual);
  return frases;
};
const Legenda: React.FC<{ palavras: Palavra[]; t: number; topo?: boolean }> = ({ palavras, t, topo }) => {
  const frases = frasesDe(palavras);
  const frase = frases.find((fr, i) => t >= fr[0].i - 0.05 && t < (frases[i + 1]?.[0].i ?? fr[fr.length - 1].f + 0.4) - 0.05);
  if (!frase) return null;
  return (
    <div style={{ position: 'absolute', left: 60, right: 60, top: topo ? 300 : 1408, display: 'flex', justifyContent: 'center' }}>
      <div style={{ background: C.cartao, borderRadius: 30, padding: '18px 32px', boxShadow: '0 14px 40px rgba(11,19,36,.14)', font: `800 ${topo ? 64 : 50}px/1.12 ${TITULO}`, letterSpacing: '-0.025em', textAlign: 'center', color: C.tinta }}>
        {frase.map((w, i) => (
          <span key={i} style={{ color: t >= w.i - 0.02 ? (t < w.f + 0.05 ? C.acento : C.tinta) : '#A3A8B6' }}>{w.p}{i < frase.length - 1 ? ' ' : ''}</span>
        ))}
      </div>
    </div>
  );
};

const Aviso: React.FC<{ texto: string; roteiro: RoteiroComercial }> = ({ texto, roteiro }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps - roteiro.atrasoNarracao;
  const visivel = roteiro.cenas.some((c) => ['celular', 'uso', 'desktop', 'app', 'montagem'].includes(c.tipo) && t >= c.inicio && t < c.fim);
  return visivel ? <div style={{ position: 'absolute', left: 0, right: 0, top: roteiro.legendaNoTopo ? 1500 : 304, display: 'flex', justifyContent: 'center' }}><span style={{ background: 'rgba(255,255,255,.94)', borderRadius: 999, padding: '8px 20px', font: `500 24px/1 ${TEXTO}`, color: C.tinta3, boxShadow: '0 6px 18px rgba(11,19,36,.10)' }}>{texto}</span></div> : null;
};

// Celular com a gravação de uma pessoa usando o portal. O mesmo aparelho fica
// na tela a cena inteira; os trechos trocam por baixo, e cada toque vira um
// círculo azul que se expande no ponto tocado.
const LARG_USO = 680, ALT_USO = Math.round(680 * 844 / 390);
const Uso: React.FC<{ cena: Extract<Cena, { tipo: 'uso' }> }> = ({ cena }) => {
  const { frame, fps, desde } = useRelogio(cena.inicio);
  const t = cena.inicio + frame / fps;
  const p = sobe(frame, fps, 0, 110);
  const escala = LARG_USO / cena.largura;
  const trecho = cena.trechos.find((tr) => t >= tr.inicio && t < tr.fim) ?? cena.trechos[cena.trechos.length - 1];
  const taxa = (trecho.ate - trecho.de) / (trecho.fim - trecho.inicio);
  const tGravado = trecho.de + (t - trecho.inicio) * taxa;
  const [z0, z1] = trecho.zoom ?? [1, 1];
  const zoom = interpolate(t, [trecho.inicio, trecho.fim], [z0, z1], { easing: Easing.inOut(Easing.quad) });
  const giro = interpolate(frame, [0, desde(cena.fim)], [-1.5, 1.5]);
  return (
    <AbsoluteFill>
      <div style={{
        position: 'absolute', left: (1080 - LARG_USO - 28) / 2, top: 500, width: LARG_USO + 28, height: ALT_USO + 28,
        borderRadius: 100, background: C.noite, padding: 14, boxShadow: '0 50px 120px rgba(11,19,36,.28), 0 0 0 2px rgba(11,19,36,.4)',
        transform: `translateY(${(1 - p) * 700}px) rotate(${giro}deg) scale(${zoom})`, transformOrigin: '50% 30%',
      }}>
        <div style={{ width: LARG_USO, height: ALT_USO, borderRadius: 86, overflow: 'hidden', position: 'relative', background: C.papel }}>
          {cena.trechos.map((tr, i) => (
            <Sequence key={i} from={desde(tr.inicio)} durationInFrames={Math.max(1, desde(tr.fim) - desde(tr.inicio))} layout="none">
              <OffthreadVideo src={staticFile(cena.video)} muted startFrom={Math.round(tr.de * fps)} playbackRate={(tr.ate - tr.de) / (tr.fim - tr.inicio)}
                style={{ position: 'absolute', left: 0, top: 58, width: LARG_USO }} />
            </Sequence>
          ))}
          {cena.toques.map((tq, i) => {
            const d = tGravado - tq.t;
            if (d < -0.05 || d > 0.7 || tq.t < trecho.de || tq.t > trecho.ate) return null;
            const k = Math.max(0, d) / 0.7;
            return (
              <div key={i} style={{ position: 'absolute', left: tq.x * escala, top: 58 + tq.y * escala, width: 0, height: 0 }}>
                <div style={{ position: 'absolute', width: 90 + k * 70, height: 90 + k * 70, left: -(45 + k * 35), top: -(45 + k * 35), borderRadius: '50%',
                  border: `5px solid ${C.acento}`, opacity: 1 - k, background: `rgba(29,78,216,${0.22 * (1 - k)})` }} />
                <div style={{ position: 'absolute', width: 46, height: 46, left: -23, top: -23, borderRadius: '50%', background: 'rgba(11,19,36,.35)', opacity: k < 0.5 ? 1 : 2 - 2 * k }} />
              </div>
            );
          })}
          <div style={{ position: 'absolute', top: 16, left: '50%', marginLeft: -80, width: 160, height: 44, borderRadius: 22, background: C.noite }} />
        </div>
      </div>
      {cena.selos?.map((s, i) => <SeloFlutuante key={i} selo={s} inicio={cena.inicio} />)}
    </AbsoluteFill>
  );
};

// Portal no computador dentro do vídeo vertical: a janela do navegador inteira
// é movida por uma câmera que aproxima o foco de cada passo (formulário,
// tabela, cartão). O cursor e os cliques são desenhados por cima, no tamanho
// de tela, para não crescerem com o zoom.
const AREA = { x: 40, y: 480, w: 1000, h: 900 };
const BARRA = 120;
const ZOOM_MAX = 1.1;
const camera = (focos: Foco[], t: number, larg: number, alt: number) => {
  const alvo = (f: Foco) => {
    const barra = f.y === 0 ? BARRA : 0;
    const s = Math.min(ZOOM_MAX, AREA.w / f.w, AREA.h / (f.h + barra));
    return { s, cx: f.x + f.w / 2, cy: f.y + f.h / 2 - barra / 2 };
  };
  const geral = alvo({ t: 0, x: 0, y: 0, w: larg, h: alt });
  let i = -1;
  for (let k = 0; k < focos.length; k++) if (focos[k].t <= t) i = k;
  const atual = i >= 0 ? alvo(focos[i]) : geral;
  const antes = i >= 1 ? alvo(focos[i - 1]) : geral;
  if (i < 0) return geral;
  const k = Easing.inOut(Easing.cubic)(Math.min(1, (t - focos[i].t) / 0.75));
  const ls = Math.log(antes.s) + (Math.log(atual.s) - Math.log(antes.s)) * k;
  return { s: Math.exp(ls), cx: antes.cx + (atual.cx - antes.cx) * k, cy: antes.cy + (atual.cy - antes.cy) * k };
};
const noCaminho = (pontos: Toque[], t: number) => {
  if (t <= pontos[0].t) return pontos[0];
  for (let k = 1; k < pontos.length; k++) {
    if (pontos[k].t >= t) {
      const a = pontos[k - 1], b = pontos[k], q = (t - a.t) / Math.max(0.001, b.t - a.t);
      return { t, x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q };
    }
  }
  return pontos[pontos.length - 1];
};
const Desktop: React.FC<{ cena: Extract<Cena, { tipo: 'desktop' }> }> = ({ cena }) => {
  const { frame, fps, desde } = useRelogio(cena.inicio);
  const t = cena.inicio + frame / fps;
  const entra = sobe(frame, fps, 0, 100);
  const trecho = cena.trechos.find((tr) => t >= tr.inicio && t < tr.fim) ?? cena.trechos[cena.trechos.length - 1];
  const tg = trecho.de + (t - trecho.inicio) * ((trecho.ate - trecho.de) / (trecho.fim - trecho.inicio));
  const cam = camera(cena.focos, tg, cena.largura, cena.altura);
  const ox = AREA.x + AREA.w / 2 - cam.cx * cam.s, oy = AREA.y + AREA.h / 2 - cam.cy * cam.s;
  const naTela = (x: number, y: number) => ({ x: ox + x * cam.s, y: oy + y * cam.s });
  const cur = naTela(noCaminho(cena.cursor, tg).x, noCaminho(cena.cursor, tg).y);
  const ato = [...cena.atos].reverse().find((a) => a.t <= t);
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: 0, top: 0, width: cena.largura, transformOrigin: '0 0', transform: `translate(${ox}px, ${oy + (1 - entra) * 900}px) scale(${cam.s})`, opacity: entra }}>
        <div style={{ position: 'absolute', left: 0, top: -BARRA, width: cena.largura, height: BARRA, background: '#E9E8E2', borderRadius: '36px 36px 0 0', display: 'flex', alignItems: 'center', gap: 22, padding: '0 40px', boxSizing: 'border-box' }}>
          {['#E2593F', '#F2B544', '#7FE0A8'].map((c) => <span key={c} style={{ width: 30, height: 30, borderRadius: '50%', background: c }} />)}
          <span style={{ marginLeft: 30, flex: 1, height: 64, borderRadius: 32, background: '#fff', display: 'flex', alignItems: 'center', padding: '0 34px', font: `500 34px/1 ${TEXTO}`, color: C.tinta3 }}>app.bopra.com.br/portal</span>
        </div>
        <div style={{ position: 'relative', width: cena.largura, height: cena.altura, overflow: 'hidden', borderRadius: '0 0 36px 36px', boxShadow: '0 60px 160px rgba(11,19,36,.30)', background: C.papel }}>
          {cena.trechos.map((tr, i) => (
            <Sequence key={i} from={desde(tr.inicio)} durationInFrames={Math.max(1, desde(tr.fim) - desde(tr.inicio))} layout="none">
              <OffthreadVideo src={staticFile(cena.video)} muted startFrom={Math.round(tr.de * fps)} playbackRate={(tr.ate - tr.de) / (tr.fim - tr.inicio)}
                style={{ position: 'absolute', left: 0, top: 0, width: cena.largura, height: cena.altura }} />
            </Sequence>
          ))}
        </div>
      </div>
      {cena.cliques.map((c, i) => {
        const d = tg - c.t;
        if (d < -0.02 || d > 0.6 || c.t < trecho.de || c.t > trecho.ate) return null;
        const k = Math.max(0, d) / 0.6, p = naTela(c.x, c.y);
        return <div key={i} style={{ position: 'absolute', left: p.x - (30 + k * 50), top: p.y - (30 + k * 50), width: 60 + k * 100, height: 60 + k * 100, borderRadius: '50%', border: `5px solid ${C.acento}`, background: `rgba(29,78,216,${0.25 * (1 - k)})`, opacity: 1 - k }} />;
      })}
      <svg width="46" height="58" viewBox="0 0 23 29" style={{ position: 'absolute', left: cur.x - 3, top: cur.y - 2, opacity: entra, filter: 'drop-shadow(0 4px 6px rgba(11,19,36,.35))' }}>
        <path d="M2 1.5v22.5l6-5.6 4 9 4-1.8-4-8.8h8.3z" fill={C.noite} stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
      {ato && (() => {
        const q = sobe(frame, fps, desde(ato.t), 170);
        const tom = TONS[ato.tom];
        return <div key={ato.texto} style={{ position: 'absolute', left: 0, right: 0, top: 1418, display: 'flex', justifyContent: 'center', opacity: q, transform: `translateY(${(1 - q) * 30}px)` }}>
          <span style={{ background: tom.fundo, color: tom.cor, borderRadius: 999, padding: '14px 32px', font: `700 38px/1 ${TEXTO}`, boxShadow: '0 12px 30px rgba(11,19,36,.10)' }}>{ato.texto}</span>
        </div>;
      })()}
      {cena.selos?.map((sl, i) => <SeloFlutuante key={i} selo={sl} inicio={cena.inicio} />)}
    </AbsoluteFill>
  );
};

// Barra de status desenhada: o emulador mostra a do Android antigo; no vídeo
// fica uma barra limpa, de aparelho atual.
const BarraDeStatus: React.FC<{ altura: number; largura: number; hora?: string }> = ({ altura, largura, hora = '9:41' }) => (
  <div style={{ position: 'absolute', left: 0, top: 0, width: largura, height: altura, background: C.papel, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `0 ${largura * 0.075}px`, boxSizing: 'border-box', font: `700 ${altura * 0.42}px/1 ${TEXTO}`, color: C.tinta }}>
    <span>{hora}</span>
    <span style={{ display: 'flex', gap: altura * 0.16, alignItems: 'center' }}>
      <svg width={altura * 0.5} height={altura * 0.36} viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1" fill={C.tinta} /><rect x="5" y="5" width="3" height="7" rx="1" fill={C.tinta} /><rect x="10" y="2.5" width="3" height="9.5" rx="1" fill={C.tinta} /><rect x="15" y="0" width="3" height="12" rx="1" fill={C.tinta} /></svg>
      <svg width={altura * 0.48} height={altura * 0.36} viewBox="0 0 16 12"><path d="M8 11.5l2.4-3a3.4 3.4 0 0 0-4.8 0zM3.2 6.2a7 7 0 0 1 9.6 0l1.6-1.9a9.6 9.6 0 0 0-12.8 0zM0 2.4l1.6 1.9a11.6 11.6 0 0 1 12.8 0L16 2.4a14.2 14.2 0 0 0-16 0z" fill={C.tinta} /></svg>
      <svg width={altura * 0.7} height={altura * 0.36} viewBox="0 0 26 12"><rect x="0.5" y="0.5" width="22" height="11" rx="3" fill="none" stroke={C.tinta} strokeOpacity=".45" /><rect x="2" y="2" width="17" height="8" rx="1.8" fill={C.tinta} /><rect x="23.6" y="4" width="1.6" height="4" rx=".8" fill={C.tinta} fillOpacity=".45" /></svg>
    </span>
  </div>
);

// App no celular: as telas capturadas no emulador entram em sequência, cada
// troca com um deslize curto, e o toque aparece onde o dedo tocou.
const LARG_APP = 600;
const App: React.FC<{ cena: Extract<Cena, { tipo: 'app' }> }> = ({ cena }) => {
  const { frame, fps, desde } = useRelogio(cena.inicio);
  const t = cena.inicio + frame / fps;
  const k = LARG_APP / cena.largura, bar = Math.round(cena.barra * k), altTela = Math.round(cena.altura * k) + bar;
  const entra = sobe(frame, fps, 0, 100);
  let i = 0;
  for (let j = 0; j < cena.quadros.length; j++) if (cena.quadros[j].t <= t) i = j;
  const q = cena.quadros[i], ant = i > 0 ? cena.quadros[i - 1] : null;
  const troca = interpolate(frame, [desde(q.t), desde(q.t) + 7], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const fimQ = i + 1 < cena.quadros.length ? cena.quadros[i + 1].t : cena.fim;
  const rolar = (qq: typeof q, ate: number) => {
    const [a, b] = qq.rolar ?? [0, 0];
    return interpolate(t, [qq.t + 0.4, ate], [a, b], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.quad) }) * k;
  };
  const giro = interpolate(frame, [0, desde(cena.fim)], [-1.2, 1.2]);
  const topo = 500;
  return (
    <AbsoluteFill>
      {cena.ato && (() => {
        const p = sobe(frame, fps, 6, 170), tom = TONS[cena.ato.tom];
        return <div style={{ position: 'absolute', left: 0, right: 0, top: 432, display: 'flex', justifyContent: 'center', opacity: p }}>
          <span style={{ background: tom.fundo, color: tom.cor, borderRadius: 999, padding: '10px 26px', font: `700 30px/1 ${TEXTO}` }}>{cena.ato.texto}</span></div>;
      })()}
      <div style={{ position: 'absolute', left: (1080 - LARG_APP - 32) / 2, top: topo, width: LARG_APP + 32, height: altTela + 32, borderRadius: 92, background: C.noite, padding: 16,
        boxShadow: '0 60px 140px rgba(11,19,36,.30), 0 0 0 3px #2B3550 inset', transform: `translateY(${(1 - entra) * 800}px) rotate(${giro}deg)` }}>
        <div style={{ width: LARG_APP, height: altTela, borderRadius: 76, overflow: 'hidden', position: 'relative', background: C.papel }}>
          {ant && troca < 1 && <Img src={staticFile(ant.imagem)} style={{ position: 'absolute', left: 0, top: bar - rolar(ant, q.t), width: LARG_APP, opacity: 1 - troca }} />}
          <Img src={staticFile(q.imagem)} style={{ position: 'absolute', left: 0, top: bar - rolar(q, fimQ) + (1 - troca) * 40, width: LARG_APP, opacity: troca }} />
          {cena.toques.map((tq, n) => {
            const d = t - tq.t;
            if (d < -0.02 || d > 0.6) return null;
            const kk = Math.max(0, d) / 0.6;
            return <div key={n} style={{ position: 'absolute', left: tq.x * k - (34 + kk * 46), top: bar + tq.y * k - (34 + kk * 46), width: 68 + kk * 92, height: 68 + kk * 92, borderRadius: '50%',
              border: `5px solid ${C.acento}`, background: `rgba(29,78,216,${0.25 * (1 - kk)})`, opacity: 1 - kk }} />;
          })}
          <BarraDeStatus altura={bar} largura={LARG_APP} hora={cena.hora} />
          <div style={{ position: 'absolute', top: 14, left: '50%', marginLeft: -62, width: 124, height: 36, borderRadius: 20, background: C.noite }} />
        </div>
      </div>
      {cena.selos?.map((sl, n) => <SeloFlutuante key={n} selo={sl} inicio={cena.inicio} />)}
    </AbsoluteFill>
  );
};

// Fechamento: o portal no computador e o app nos celulares, juntos.
const Montagem: React.FC<{ cena: Extract<Cena, { tipo: 'montagem' }> }> = ({ cena }) => {
  const { frame, fps } = useRelogio(cena.inicio);
  const at = cena.atrasos ?? [0, 1, 2];
  const web = sobe(frame, fps, at[0] * fps, 90), c1 = sobe(frame, fps, at[1] * fps, 110), c2 = sobe(frame, fps, at[2] * fps, 110);
  const zoom = interpolate(frame, [0, fps * 10], [1, 1.05]);
  const cel = (img: string, x: number, y: number, p: number, g: number) => (
    <div style={{ position: 'absolute', left: x, top: y, width: 330, height: 330 * 2400 / 1080 + 20, borderRadius: 54, background: C.noite, padding: 10, boxShadow: '0 40px 100px rgba(11,19,36,.30)',
      transform: `translateY(${(1 - p) * 600}px) rotate(${g}deg)`, opacity: p }}>
      <div style={{ width: 310, height: 310 * 2400 / 1080, borderRadius: 44, overflow: 'hidden', background: C.papel, position: 'relative' }}>
        <Img src={staticFile(img)} style={{ width: 310, position: 'absolute', top: 28, left: 0 }} />
        <BarraDeStatus altura={28} largura={310} />
      </div>
    </div>
  );
  return (
    <AbsoluteFill style={{ transform: `scale(${zoom})` }}>
      <div style={{ position: 'absolute', left: 40, top: 520, width: 1000, borderRadius: 24, overflow: 'hidden', boxShadow: '0 50px 120px rgba(11,19,36,.25)', transform: `translateY(${(1 - web) * 300}px)`, opacity: web, background: '#fff' }}>
        <div style={{ height: 40, background: '#E9E8E2', display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px' }}>
          {['#E2593F', '#F2B544', '#7FE0A8'].map((c) => <span key={c} style={{ width: 12, height: 12, borderRadius: '50%', background: c }} />)}
        </div>
        <Img src={staticFile(cena.web)} style={{ width: 1000, display: 'block' }} />
      </div>
      {cena.celulares[0] && cel(cena.celulares[0], 90, 860, c1, -4)}
      {cena.celulares[1] && cel(cena.celulares[1], 660, 900, c2, 4)}
    </AbsoluteFill>
  );
};
