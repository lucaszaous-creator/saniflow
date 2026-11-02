// Cores, raios e fontes dos e-mails, copiados de design-system/tokens.json.
// A imagem da API só leva api/src (api/Dockerfile), então os tokens não podem
// ser lidos do disco em produção. test/emails.test.js compara cada valor com
// tokens.json e falha quando divergem: cor nova entra primeiro lá.
export const COR = Object.freeze({
  papel: '#FFFFFF',
  papel2: '#F6F5F0',
  tinta: '#0B1324',
  tinta2: '#2B3550',
  tinta3: '#4A5470',
  tinta4: '#55607A',
  linha: '#E3E4EA',
  linhaForte: '#D9DBE3',
  acento: '#1D4ED8',
  acentoForte: '#1E3A8A',
  acentoFundo: '#E8EEFF',
  ok: '#0B6B4C',
  okFundo: '#E3F3EA',
  atencao: '#8A5A00',
  atencaoFundo: '#FFF4DF',
  critico: '#B42318',
  criticoFundo: '#FDECEB',
  ambar: '#F2B544',
  menta: '#7FE0A8',
  noite: '#0B1324',
  noiteTexto: '#B9BCC6',
});

export const RAIO = Object.freeze({ raio1: 10, raio2: 16, raio3: 24, raio4: 28 });

export const FONTE = Object.freeze({ display: 'Bricolage Grotesque', body: 'Figtree', mono: 'JetBrains Mono' });

// O brilho do botão primário (design-system/README.md) é o próprio acento com transparência.
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');
export const BRILHO = `0 10px 24px -10px rgba(${rgb(COR.acento)},.6)`;
