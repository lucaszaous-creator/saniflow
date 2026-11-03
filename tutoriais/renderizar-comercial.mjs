// Renderiza o vídeo comercial vertical a partir de public/comercial/<formato>.json.
//   node tutoriais/renderizar-comercial.mjs story [reels ...]
// Saída em tutoriais/saida-comercial/bopra-<formato>.mp4 (H.264, AAC, 1080 × 1920).
import { bundle } from '@remotion/bundler';
import { renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import { readFile, mkdir, rename } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const SAIDA = join(aqui, 'saida-comercial');
const NAVEGADOR = process.env.REMOTION_CHROME ?? '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
const formatos = process.argv.slice(2);
if (!formatos.length) { console.error('Informe o formato: story, reels'); process.exit(2); }
await mkdir(SAIDA, { recursive: true });
const serveUrl = await bundle({ entryPoint: join(aqui, 'src', 'index.ts'), publicDir: join(aqui, 'public') });
for (const formato of formatos) {
  const roteiro = JSON.parse(await readFile(join(aqui, 'public', 'comercial', `${formato}.json`), 'utf8'));
  const inputProps = { roteiro };
  const composition = await selectComposition({ serveUrl, id: 'Comercial', inputProps, browserExecutable: NAVEGADOR });
  if (process.env.QUADROS) {
    for (const s of process.env.QUADROS.split(',')) {
      await renderStill({ serveUrl, composition, inputProps, frame: Math.round(Number(s) * composition.fps), output: join(SAIDA, `${formato}-${s}.jpg`), imageFormat: 'jpeg', jpegQuality: 80, scale: 0.5, browserExecutable: NAVEGADOR, overwrite: true });
    }
    continue;
  }
  await renderMedia({
    serveUrl, composition, inputProps, codec: 'h264', crf: 18, x264Preset: 'medium', audioBitrate: '192k',
    outputLocation: join(SAIDA, `bopra-${formato}.mp4`), browserExecutable: NAVEGADOR, imageFormat: 'jpeg', jpegQuality: 95, overwrite: true,
    onProgress: ({ progress }) => process.stdout.write(`\r${formato}: ${Math.round(progress * 100)}%`),
  });
  // Volume de anúncio: -14 LUFS, pico em -1 dB (padrão das redes sociais).
  const mp4 = join(SAIDA, `bopra-${formato}.mp4`), bruto = join(SAIDA, `bopra-${formato}-bruto.mp4`);
  await rename(mp4, bruto);
  execFileSync(process.env.FFMPEG ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-i', bruto, '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1:LRA=9', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', mp4], { stdio: 'inherit' });
  console.log(`\n${formato}: ${join(SAIDA, `bopra-${formato}.mp4`)}`);
}
