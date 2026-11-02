// Os 7 e-mails no padrão do design system: assunto, pré-cabeçalho, escape do
// que vem de usuário, link de preferências, botão e cores só dos tokens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderizar } from '../src/notificacoes/modelos.js';
import { COR, RAIO, FONTE } from '../src/notificacoes/cores.js';
import { EXEMPLOS, PREFERENCIAS } from './support/emails-exemplo.js';

const tokens = JSON.parse(await readFile(new URL('../../design-system/tokens.json', import.meta.url), 'utf8'));
const valoresDosTokens = new Set(Object.values(tokens.colors).map((c) => c.toUpperCase()));
const porId = Object.fromEntries(EXEMPLOS.map((e) => [e.id, renderizar(e.mensagem)]));
const preheader = (html) => html.match(/<div class="preheader" style="([^"]*)">(.*?)&#847;/);

test('cores.js repete design-system/tokens.json valor por valor', () => {
  for (const [nome, valor] of Object.entries(COR)) assert.equal(valor, tokens.colors[nome], `cor ${nome}`);
  for (const [nome, valor] of Object.entries(RAIO)) assert.equal(valor, tokens.radii[nome], `raio ${nome}`);
  assert.deepEqual({ ...FONTE }, tokens.fontFamilies);
});

test('assunto de cada um dos 7 tipos', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(porId).map(([id, e]) => [id, e.assunto])), {
    recuperacao: 'Redefina sua senha Bopra',
    boas_vindas: 'Seu acesso ao Bopra (Cozinha Sul)',
    convite: 'Ana Souza convidou você para Cozinha Sul no Bopra',
    pedido_acesso: 'Pedido de acesso ao Bopra: Restaurante Bom Prato',
    alerta_temperatura: 'Alerta: Geladeira 2 a 7,8 °C (Hospital Sul)',
    resumo_validades: 'Validades: 3 lotes pedem atenção hoje',
    resumo_semanal: 'Semana 26/10 a 01/11 em Consultoria Sul: 2 unidades pedem atenção',
  });
});

for (const exemplo of EXEMPLOS) {
  test(`${exemplo.id}: moldura, pré-cabeçalho oculto, título, botão e cores dos tokens`, () => {
    const { html, texto } = porId[exemplo.id];
    // Pré-cabeçalho oculto com uma frase própria do tipo.
    const [, estilo, frase] = preheader(html) ?? [];
    assert.match(estilo, /display:none/); assert.match(estilo, /mso-hide:all/);
    assert.ok(frase && frase.trim().length > 30, `preheader de ${exemplo.id}: ${frase}`);
    // Título no <title> e no h1, com o destaque.
    assert.ok(html.includes(`<title>${exemplo.titulo}</title>`), 'title');
    assert.equal(html.match(/<h1[^>]*>(.*?)<\/h1>/)[1].replace(/<[^>]+>/g, ''), exemplo.titulo);
    // Botão primário com o texto e o destino certos; alvo de 48 px (15+18+15).
    if (exemplo.botao) {
      const botao = html.match(/<a class="e-botao" href="([^"]+)" style="([^"]+)">([^<]+)<\/a>/);
      assert.equal(botao[3], exemplo.botao);
      assert.equal(botao[1], exemplo.mensagem.url.replace(/&/g, '&amp;'));
      assert.match(botao[2], /padding:15px 26px;font:700 16px\/18px/);
      assert.match(html, new RegExp(`bgcolor="${COR.acento}"[^>]*box-shadow:0 10px 24px -10px rgba\\(29,78,216,.6\\)`));
    } else assert.doesNotMatch(html, /class="e-botao"/);
    // Só cores dos tokens, em hexadecimal completo.
    const hex = [...html.matchAll(/(?<!&)#[0-9A-Fa-f]{3,8}\b/g)].map((m) => m[0].toUpperCase());
    assert.ok(hex.length > 5);
    for (const cor of hex) assert.ok(valoresDosTokens.has(cor), `${cor} não está em tokens.json`);
    // Fundo papel morno, cartão branco raio 24, modo escuro declarado, largura máxima 600.
    assert.match(html, new RegExp(`bgcolor="${COR.papel2}"`));
    assert.match(html, /class="e-cartao"[^>]*max-width:600px[^>]*border-radius:24px/);
    assert.match(html, /<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">/);
    assert.match(html, /@media \(prefers-color-scheme:dark\)/);
    assert.match(html, /font:800 34px\/38px 'Bricolage Grotesque','Helvetica Neue',Helvetica,Arial,sans-serif/);
    assert.match(html, /aria-label="Bopra"/);
    // Regras do CLAUDE.md: sem degradê, sem faixa à esquerda, sem emoji, sem imagem remota.
    assert.doesNotMatch(html, /gradient|border-left|<img|https?:\/\/[^"]*\.(png|jpe?g|gif|svg)/i);
    assert.doesNotMatch(html + texto, /\p{Extended_Pictographic}/u);
    assert.doesNotMatch(html, /text-transform:uppercase/);
    // O texto puro continua sem marcação.
    assert.doesNotMatch(texto, /<[a-z]/i);
  });
}

test('selos de estado: crítico cheio, atenção em âmbar claro, ok em verde claro', () => {
  const selos = (html) => [...html.matchAll(/data-estado="(\w+)" style="display:inline-block;background:([^;]+);color:([^;]+);/g)].map((m) => m.slice(1));
  assert.deepEqual(selos(porId.alerta_temperatura.html)[0], ['critico', COR.critico, COR.papel]);
  const validades = selos(porId.resumo_validades.html);
  assert.ok(validades.some(([e, f, c]) => e === 'atencao' && f === COR.atencaoFundo && c === COR.atencao));
  assert.ok(validades.some(([e]) => e === 'critico'));
  assert.deepEqual(selos(porId.boas_vindas.html)[0], ['ok', COR.okFundo, COR.ok]);
  assert.match(porId.resumo_validades.html, /Vencido em 01\/11\/2026/);
});

test('bloco escuro noite com o número principal no alerta e no resumo semanal', () => {
  const numero = (html) => html.match(/class="e-noite"[^>]*bgcolor="([^"]+)"[\s\S]*?class="e-numero"[^>]*>([^<]+)</)?.slice(1);
  assert.deepEqual(numero(porId.alerta_temperatura.html), [COR.noite, '7,8 °C']);
  assert.deepEqual(numero(porId.resumo_semanal.html), [COR.noite, '2']);
  for (const id of ['recuperacao', 'boas_vindas', 'pedido_acesso', 'resumo_validades']) assert.doesNotMatch(porId[id].html, /class="e-noite"/);
});

test('link de preferências no rodapé de quem recebe alertas e resumos', () => {
  for (const id of ['alerta_temperatura', 'resumo_validades', 'resumo_semanal']) {
    assert.match(porId[id].html, new RegExp(`<a class="e-link" href="${PREFERENCIAS}"[^>]*>Escolher o que recebo</a>`), id);
  }
  for (const id of ['recuperacao', 'boas_vindas', 'convite', 'pedido_acesso']) assert.doesNotMatch(porId[id].html, /Escolher o que recebo/);
  // Mensagem antiga da fila, sem o campo: o rodapé sai sem o link.
  const { preferencias, ...semPreferencias } = EXEMPLOS.find((e) => e.id === 'alerta_temperatura').mensagem;
  assert.ok(preferencias);
  assert.doesNotMatch(renderizar(semPreferencias).html, /Escolher o que recebo/);
});

test('HTML malicioso vindo de usuário sai escapado em todos os tipos', () => {
  const mal = '<img src=x onerror=alert(1)>"\'&';
  const seguro = '&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;';
  const casos = [
    { url: `https://x.example/?a="><script>` },
    { tipo: 'boas_vindas', nome: mal, organizacao: mal, email: mal, perfil: mal, url: 'https://x.example/' },
    { tipo: 'convite', nome: mal, organizacao: mal, email: mal, perfil: mal, convidadoPor: mal, expiraEm: '2026-11-09T17:30:00Z', url: 'https://x.example/#convite="><script>' },
    { tipo: 'pedido_acesso', nome: mal, empresa: mal, contato: mal, telefone: mal, mensagem: mal, recebidoEm: '2026-11-02T10:00:00Z' },
    { tipo: 'alerta_temperatura', unidade: mal, equipamento: mal, autor: mal, leitura: 9, minimo: 0, maximo: 5, em: '2026-11-02T10:00:00Z', url: 'https://x.example/', preferencias: 'https://x.example/"><b>' },
    { tipo: 'resumo_validades', dia: '2026-11-02', url: 'https://x.example/', lotes: [{ produto: mal, codigo: mal, unidade: mal, vence: '2026-11-01' }] },
    { tipo: 'resumo_semanal', organizacao: mal, url: 'https://x.example/', resumo: { de: '2026-10-26', ate: '2026-11-01', atencao: [{ unidade: mal, motivos: [mal] }] } },
  ];
  for (const caso of casos) {
    const { html } = renderizar({ email: 'a@example.invalid', ...caso });
    assert.doesNotMatch(html, /<img|<script|"><b>|onerror=alert\(1\)>/, caso.tipo || 'recuperacao');
    if (caso.tipo && caso.tipo !== 'resumo_validades') assert.ok(html.includes(seguro), caso.tipo);
  }
  // Pré-cabeçalho também escapado.
  const alerta = renderizar({ email: 'a@example.invalid', ...casos[4] }).html;
  assert.ok(preheader(alerta)[2].startsWith('&lt;img src=x'), preheader(alerta)[2]);
});

test('validades: o lote mais urgente vem primeiro, no HTML e no texto', () => {
  const { html, texto } = porId.resumo_validades;
  const ordem = (s) => ['Molho de tomate', 'Frango desfiado', 'Arroz cozido'].map((n) => s.indexOf(n));
  for (const s of [html, texto]) {
    const [a, b, c] = ordem(s);
    assert.ok(a > -1 && a < b && b < c, 'vencido (01/11), depois 02/11, depois 03/11');
  }
});

test('convite: validade "vale até DD/MM às HH:MM" no fuso, selos, quem convidou e texto puro coerente', () => {
  const { html, texto, assunto } = porId.convite;
  assert.match(html, /data-estado="atencao"[^>]*>Vale até 09\/11 às 14:30<\/span>/);
  assert.match(html, /data-estado="ok"[^>]*>Uso único<\/span>/);
  for (const valor of ['Cozinha Sul', 'Ana Souza', 'bruno@example.invalid', 'Equipe da cozinha']) assert.ok(html.includes(valor), valor);
  assert.match(preheader(html)[2], /Ana Souza convidou você para a equipe de Cozinha Sul\. O convite vale até 09\/11 às 14:30\./);
  // O texto puro diz o mesmo que o HTML: quem, onde, perfil, link, validade e uso único.
  for (const trecho of ['Ana Souza convidou você para a equipe de Cozinha Sul', 'perfil Equipe da cozinha', 'bruno@example.invalid',
    'https://app.bopra.example/portal/convite.html#convite=', 'vale até 09/11 às 14:30', 'só pode ser usado uma vez']) assert.ok(texto.includes(trecho), trecho);
  assert.match(assunto, /^Ana Souza convidou você/);
  // Outro fuso muda a hora; fuso inválido cai em São Paulo.
  const chile = renderizar({ ...EXEMPLOS.find((e) => e.id === 'convite').mensagem, fuso: 'America/Santiago' }).html;
  assert.match(chile, /Vale até 09\/11 às 14:30|Vale até 09\/11 às 13:30/);
  assert.match(renderizar({ ...EXEMPLOS.find((e) => e.id === 'convite').mensagem, fuso: 'Nada/Disso' }).html, /Vale até 09\/11 às 14:30/);
  // Sem quem convidou (organização nova, criada pela equipe Bopra), não quebra.
  assert.match(renderizar({ ...EXEMPLOS.find((e) => e.id === 'convite').mensagem, convidadoPor: '' }).assunto, /^A equipe convidou você/);
});
