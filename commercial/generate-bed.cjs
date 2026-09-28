const fs = require('node:fs');
const path = require('node:path');
const sampleRate = 22050;
const duration = 30;
const total = sampleRate * duration;
const samples = Buffer.alloc(total * 2);
const chords = [
  [130.81, 164.81, 196.0, 293.66],
  [110.0, 164.81, 220.0, 261.63],
  [87.31, 130.81, 174.61, 261.63],
  [98.0, 146.83, 196.0, 293.66],
];
const twoPi = Math.PI * 2;
const noise = x => { const n = Math.sin(x * 127.1 + 78.233) * 43758.5453; return (n - Math.floor(n)) * 2 - 1; };
for (let i = 0; i < total; i++) {
  const t = i / sampleRate;
  const chord = chords[Math.floor(t / 7.5) % chords.length];
  const bar = t % 7.5;
  const swell = 0.52 + 0.15 * Math.sin(twoPi * t / 7.5);
  let value = 0;
  chord.forEach((hz, j) => {
    const harmonic = Math.sin(twoPi * hz * t) + 0.13 * Math.sin(twoPi * hz * 2 * t);
    value += harmonic * [0.06, 0.035, 0.032, 0.025][j] * swell;
  });
  const beat = t % 0.75;
  const click = Math.exp(-beat * 35) * noise(i * 0.13) * 0.022;
  const bassBeat = t % 1.5;
  const bass = Math.sin(twoPi * 65.4 * t) * Math.exp(-bassBeat * 6) * 0.055;
  const fade = Math.min(1, t / 0.8, (duration - t) / 1.3);
  value = (value + click + bass) * Math.max(0, fade);
  samples.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(value * 32767))), i * 2);
}
const header = Buffer.alloc(44);
header.write('RIFF', 0); header.writeUInt32LE(36 + samples.length, 4);
header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28);
header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
header.write('data', 36); header.writeUInt32LE(samples.length, 40);
fs.writeFileSync(path.join(__dirname, 'public', 'trilha-saniflow.wav'), Buffer.concat([header, samples]));
