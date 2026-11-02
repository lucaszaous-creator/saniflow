import { useEffect, useState } from 'react';
import {
  AbsoluteFill, Audio, Easing, Img, Sequence, continueRender, delayRender, interpolate, spring, staticFile,
  useCurrentFrame, useVideoConfig,
} from 'remotion';
import { FPS, linhaDoTempo, type Cena, type Manifesto } from './tempo';

// Cores do design-system/tokens.json (o padrão da landing).
const C = {
  papel: '#FFFFFF', papel2: '#F6F5F0', tinta: '#0B1324', tinta2: '#2B3550', tinta3: '#4A5470', linha: '#E3E4EA',
  acento: '#1D4ED8', acentoFundo: '#E8EEFF', ambar: '#F2B544', menta: '#7FE0A8', noite: '#0B1324', noiteTexto: '#B9BCC6',
};
const TITULO = '"Bricolage Grotesque", "Helvetica Neue", Arial, sans-serif';
const TEXTO = '"Figtree", "Segoe UI", Arial, sans-serif';
const W = 1920, H = 1080;
const FLUTUA = '0 8px 24px -14px rgba(17,24,39,.3), 0 30px 60px -30px rgba(17,24,39,.35)';
const BRILHO = '0 10px 24px -10px rgba(29,78,216,.6)';

function useFontes() {
  const [pronto] = useState(() => delayRender('fontes'));
  useEffect(() => {
    // Fontes locais (public/fontes, licença OFL): o render não depende da rede.
    const faces = [
      new FontFace('Bricolage Grotesque', `url(${staticFile('fontes/bricolage-grotesque-latin.woff2')})`, { weight: '200 800' }),
      new FontFace('Figtree', `url(${staticFile('fontes/figtree-latin.woff2')})`, { weight: '300 900' }),
    ];
    Promise.all(faces.map((f) => f.load().then((ok) => (document.fonts as unknown as Set<FontFace>).add(ok))))
      .then(() => continueRender(pronto))
      .catch((erro) => { throw erro; });
  }, [pronto]);
}

export const Tutorial: React.FC<{ manifesto: Manifesto }> = ({ manifesto: m }) => {
  useFontes();
  const { durationInFrames } = useVideoConfig();
  const frame = useCurrentFrame();
  const t = linhaDoTempo(m);
  const f = (s: number) => Math.round(s * FPS);
  const trilhaVolume = interpolate(frame, [0, 20, durationInFrames - 45, durationInFrames], [0, 0.07, 0.07, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: C.papel2, fontFamily: TEXTO }}>
      <Audio src={staticFile('trilha.mp3')} volume={trilhaVolume} loop />
      <Sequence durationInFrames={f(t.cenas[0].inicio) + 10}><Abertura m={m} /></Sequence>
      {m.cenas.map((cena, i) => (
        <Sequence key={i} from={f(t.cenas[i].inicio)} durationInFrames={f(t.cenas[i].dur) + 10}>
          <CenaTela cena={cena} passo={i + 1} total={m.cenas.length} titulo={m.titulo} />
          <Sequence from={f(t.cenas[i].fala - t.cenas[i].inicio)}><Audio src={staticFile(cena.audio)} /></Sequence>
        </Sequence>
      ))}
      <Sequence from={f(t.resumo.inicio)}>
        <Resumo m={m} />
        <Sequence from={f(t.resumo.fala - t.resumo.inicio)}><Audio src={staticFile(m.resumoFinal.audio)} /></Sequence>
      </Sequence>
    </AbsoluteFill>
  );
};

const entrada = (frame: number, atraso: number, fps = FPS) => spring({ frame: frame - atraso, fps, config: { damping: 200 }, durationInFrames: 18 });

const Abertura: React.FC<{ m: Manifesto }> = ({ m }) => {
  const frame = useCurrentFrame();
  const a = entrada(frame, 2), b = entrada(frame, 10), c = entrada(frame, 18);
  const sublinhado = interpolate(frame, [16, 40], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  return (
    <AbsoluteFill style={{ justifyContent: 'center', padding: '0 180px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 22, opacity: a, transform: `translateY(${(1 - a) * 16}px)` }}>
        <Img src={staticFile('bopra-logotipo.svg')} style={{ height: 64 }} />
        <span style={{ width: 2, height: 40, background: C.linha }} />
        <span style={{ font: `600 34px ${TEXTO}`, color: C.tinta3 }}>Como usar o Bopra</span>
      </div>
      <h1 style={{ margin: '44px 0 0', font: `800 156px/1 ${TITULO}`, letterSpacing: '-0.045em', color: C.tinta, opacity: b, transform: `translateY(${(1 - b) * 24}px)` }}>
        <span style={{ position: 'relative', display: 'inline-block' }}>
          {m.titulo}
          <span style={{ position: 'absolute', left: 0, bottom: -14, height: 14, borderRadius: 8, width: `${sublinhado * 100}%`, background: C.ambar }} />
        </span>
      </h1>
      <p style={{ margin: '56px 0 0', font: `500 44px/1.35 ${TEXTO}`, color: C.tinta2, maxWidth: 1300, opacity: c, transform: `translateY(${(1 - c) * 16}px)` }}>{m.resumo}</p>
    </AbsoluteFill>
  );
};

/** Câmera: aproxima o foco com folga, sem mostrar a borda da captura. */
function camera(foco: Cena['foco']) {
  const cx = foco.x + foco.w / 2, cy = foco.y + foco.h / 2;
  const s = Math.min(1.85, Math.max(1, Math.min((0.72 * W) / (foco.w * 1.25), (0.66 * H) / (foco.h * 1.25))));
  const tx = Math.min(0, Math.max(W - W * s, W / 2 - cx * s));
  const ty = Math.min(0, Math.max(H - H * s, H / 2 - cy * s));
  return { s, tx, ty };
}

const CenaTela: React.FC<{ cena: Cena; passo: number; total: number; titulo: string }> = ({ cena, passo, total, titulo }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const alvo = camera(cena.foco);
  const ida = spring({ frame: frame - 8, fps: FPS, config: { damping: 200, mass: 1.1 }, durationInFrames: 26 });
  const deriva = interpolate(frame, [0, durationInFrames], [0, 0.018]);
  const s = interpolate(ida, [0, 1], [1, alvo.s]) * (1 + deriva);
  const tx = interpolate(ida, [0, 1], [0, alvo.tx]) - (W / 2) * deriva * alvo.s;
  const ty = interpolate(ida, [0, 1], [0, alvo.ty]) - (H / 2) * deriva * alvo.s;
  const fade = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: 'clamp' });
  // Foco na tela já com a câmera.
  const r = { x: cena.foco.x * s + tx, y: cena.foco.y * s + ty, w: cena.foco.w * s, h: cena.foco.h * s };
  const destaque = interpolate(frame, [24, 34], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const grande = cena.foco.w > 560 || cena.foco.h > 260;
  return (
    <AbsoluteFill style={{ opacity: fade, overflow: 'hidden' }}>
      <Img src={staticFile(cena.imagem)} style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${s})` }} />
      <div style={{
        position: 'absolute', left: r.x - 10, top: r.y - 10, width: r.w + 20, height: r.h + 20, borderRadius: 22,
        border: `4px solid ${C.acento}`, opacity: destaque,
        boxShadow: `0 0 0 9999px rgba(11,19,36,${0.26 * destaque}), 0 0 0 10px rgba(29,78,216,.16), ${BRILHO}`,
      }} />
      {(!grande || cena.clique) && <Cursor r={r} clique={cena.clique} />}
      <Balao r={r} texto={cena.balao} passo={passo} />
      <Selo titulo={titulo} passo={passo} total={total} />
    </AbsoluteFill>
  );
};

const Cursor: React.FC<{ r: { x: number; y: number; w: number; h: number }; clique: boolean }> = ({ r, clique }) => {
  const frame = useCurrentFrame();
  const chega = spring({ frame: frame - 20, fps: FPS, config: { damping: 200 }, durationInFrames: 22 });
  const destino = { x: r.x + r.w * 0.62, y: r.y + r.h * 0.62 };
  const x = interpolate(chega, [0, 1], [destino.x + 260, destino.x]);
  const y = interpolate(chega, [0, 1], [destino.y + 200, destino.y]);
  const aperto = clique ? interpolate(frame, [46, 50, 56], [1, 0.82, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 1;
  const onda = clique ? interpolate(frame, [48, 70], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 0;
  return (
    <>
      {onda > 0 && onda < 1 && (
        <div style={{ position: 'absolute', left: destino.x - 60 * onda, top: destino.y - 60 * onda, width: 120 * onda, height: 120 * onda, borderRadius: '50%', border: `5px solid ${C.acento}`, opacity: 1 - onda }} />
      )}
      <svg width="56" height="56" viewBox="0 0 24 24" style={{ position: 'absolute', left: x - 6, top: y - 4, opacity: chega, transform: `scale(${aperto})`, transformOrigin: '6px 4px', filter: 'drop-shadow(0 6px 10px rgba(11,19,36,.35))' }}>
        <path d="M5 3l13 7.5-5.6 1.4 3.3 6.2-2.6 1.4-3.3-6.2L5 17z" fill="#fff" stroke={C.tinta} strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    </>
  );
};

const Balao: React.FC<{ r: { x: number; y: number; w: number; h: number }; texto: string; passo: number }> = ({ r, texto, passo }) => {
  const frame = useCurrentFrame();
  const e = entrada(frame, 30);
  const largura = Math.min(760, 140 + texto.length * 22), altura = 104, folga = 34, margem = 48;
  // Abaixo do foco; se não couber, acima; se nenhum couber, dentro, no rodapé da tela.
  let top = r.y + r.h + folga;
  if (top + altura > H - margem) top = r.y - folga - altura;
  if (top < margem + 70) top = H - margem - altura;
  const left = Math.min(W - margem - largura, Math.max(margem, r.x + r.w / 2 - largura / 2));
  return (
    <div style={{
      position: 'absolute', left, top, width: largura, height: altura, display: 'flex', alignItems: 'center', gap: 22, padding: '0 34px 0 26px',
      background: C.papel, borderRadius: 24, boxShadow: FLUTUA, border: `1px solid ${C.linha}`,
      opacity: e, transform: `translateY(${(1 - e) * 18}px)`,
    }}>
      <span style={{ flex: 'none', width: 54, height: 54, borderRadius: 27, background: C.acento, color: '#fff', display: 'grid', placeItems: 'center', font: `800 30px ${TITULO}`, boxShadow: BRILHO }}>{passo}</span>
      <span style={{ font: `700 38px/1.1 ${TITULO}`, letterSpacing: '-0.03em', color: C.tinta }}>{texto}</span>
    </div>
  );
};

const Selo: React.FC<{ titulo: string; passo: number; total: number }> = ({ titulo, passo, total }) => (
  <div style={{ position: 'absolute', left: 36, top: 32, display: 'flex', alignItems: 'center', gap: 18, padding: '14px 24px 14px 22px', background: C.papel, borderRadius: 999, border: `1px solid ${C.linha}`, boxShadow: FLUTUA }}>
    <Img src={staticFile('bopra-logotipo.svg')} style={{ height: 30 }} />
    <span style={{ font: `700 26px ${TITULO}`, letterSpacing: '-0.02em', color: C.tinta }}>{titulo}</span>
    <span style={{ display: 'flex', gap: 7 }}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} style={{ width: i + 1 === passo ? 28 : 10, height: 10, borderRadius: 5, background: i + 1 <= passo ? C.acento : C.linha }} />
      ))}
    </span>
  </div>
);

const Resumo: React.FC<{ m: Manifesto }> = ({ m }) => {
  const frame = useCurrentFrame();
  const cartao = entrada(frame, 0);
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 1440, padding: '80px 96px', background: C.noite, borderRadius: 28, opacity: cartao, transform: `translateY(${(1 - cartao) * 30}px) scale(${0.97 + 0.03 * cartao})`, boxShadow: '0 40px 80px -40px rgba(11,19,36,.55)' }}>
        <h2 style={{ margin: 0, font: `800 92px/1 ${TITULO}`, letterSpacing: '-0.045em', color: '#fff' }}>Em resumo</h2>
        <ul style={{ listStyle: 'none', margin: '56px 0 0', padding: 0, display: 'grid', gap: 30 }}>
          {m.resumoFinal.itens.map((item, i) => {
            const e = entrada(frame, 14 + i * 22);
            return (
              <li key={i} style={{ display: 'flex', alignItems: 'center', gap: 28, opacity: e, transform: `translateX(${(1 - e) * -24}px)` }}>
                <span style={{ flex: 'none', width: 60, height: 60, borderRadius: 18, background: 'rgba(127,224,168,.16)', display: 'grid', placeItems: 'center' }}>
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke={C.menta} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                </span>
                <span style={{ font: `600 46px/1.2 ${TEXTO}`, color: '#fff' }}>{item}</span>
              </li>
            );
          })}
        </ul>
        <div style={{ marginTop: 64, paddingTop: 40, borderTop: '1px solid rgba(255,255,255,.12)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: entrada(frame, 90) }}>
          <span style={{ font: `500 36px ${TEXTO}`, color: C.noiteTexto }}>Agora é com você, no portal.</span>
          <span style={{ padding: '22px 40px', borderRadius: 16, background: C.acento, color: '#fff', font: `600 34px ${TEXTO}`, boxShadow: '0 10px 30px -10px rgba(29,78,216,.9)' }}>{m.acao}</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};
