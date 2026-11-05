#!/usr/bin/env node
// Divide a suíte do e2e em fatias por arquivo e alvo, nunca por teste.
//
// Os testes de um arquivo dependem dos anteriores: o teste que cria o pão ou
// grava o caso em .e2e/validacao-rodada.json vem antes do teste em que o Jev
// confere a tela. O `--shard` do e2e corta por teste e separava os dois em
// fatias diferentes; o arquivo inteiro num alvo é a menor unidade que mantém
// a ordem.
//
// As fatias se equilibram pelo tempo de cada arquivo medido na main (run
// 40853987805, alvo celular; o desktop leva o mesmo; os arquivos de 01/11/2026
// foram medidos na rodada local final; desempenho-listas e guia-primeiro-acesso, em 02/11/2026). Arquivo sem medida
// conta como PADRAO_S. Arquivo novo e lento entra na tabela no mesmo PR.
//
// Uso: node ferramentas/fatias-e2e.mjs <fatia> <total>
// Imprime uma linha por alvo da fatia: `<alvo> <arquivo> <arquivo>...`.
import { readdirSync } from 'node:fs';

const SEGUNDOS = {
  'acao-5w2h-referencia': 26, alergenos: 78, emails: 35, 'desempenho-listas': 55, aparelhos: 2, appcc: 33, aprovacao: 38, 'auditoria-cadastro': 105,
  agenda: 11, avisos: 5, 'boas-praticas': 16, 'busca-global': 10, 'checkin-rotinas': 15, clientes: 18, configuracoes: 11, cronograma: 6,
  equipamentos: 10, 'guia-primeiro-acesso': 20, etiquetas: 118, exportacao: 25, financeiro: 24, 'fichas-tecnicas': 24, fornecedores: 9, gestao: 16,
  landing: 16, legal: 5, legislacao: 12, levantamento: 24, manutencao: 105, 'mapa-android': 2,
  marca: 8, 'matriz-funcoes': 77, 'modelos-peso-condicoes': 52, mural: 20, 'nota-do-dia': 4, ocorrencias: 19,
  'portal-areas': 63, 'portal-funcionalidades': 200, 'portal-mapa': 73, 'portal-modelos': 27,
  // convite: medido na rodada local de 02/11/2026 (16,1 s no desktop, 18,3 s no celular).
  convite: 18,
  // previa-flutuante: medido na rodada local de 02/11/2026 (16,6 s no desktop, 15,8 s no celular).
  'previa-flutuante': 17,
  portal: 22, recall: 106, 'recuperacao-app': 1, 'regras-do-servidor': 24, 'relatorios-pdf': 8,
  'sem-broto': 15, 'sem-dados-pessoais': 8, seo: 28, smoke: 2, treinamentos: 30,
  'validacao-rodada': 203, visual: 23,
  // tutoriais: medido na rodada local de 02/11/2026 (6,7 s no desktop, 6,0 s no celular).
  tutoriais: 7,
  // produtos-cozinha: medido na rodada local de 04/11/2026 (5,2 s no desktop, 4,9 s no celular).
  'produtos-cozinha': 5,
  // congelado: medido na rodada local de 04/11/2026, com o QR (18,8 s no desktop, 23,5 s no celular).
  congelado: 21,
  // etiquetar: medido na rodada local de 04/11/2026 (11,2 s no desktop, 17,0 s no celular).
  etiquetar: 14,
  // landing-telas: medido na rodada local de 05/11/2026 (6,6 s no desktop, 6,5 s no celular).
  'landing-telas': 7,
  // assinatura-tolerancia: medido na rodada local de 05/11/2026 (1,9 s no desktop e no celular).
  'assinatura-tolerancia': 2,
  // sem-demonstracao (25,3 s / 25,9 s) e landing-destaques (17,0 s / 22,9 s): rodada local de 05/11/2026
  // (demonstracao e demonstracao-mapa saíram junto com a demonstração pública).
  'sem-demonstracao': 26,
  'landing-destaques': 20,
};
const PADRAO_S = 30;
const ALVOS = ['desktop', 'celular'];

const [fatia, total] = process.argv.slice(2).map(Number);
if (!(total >= 1 && fatia >= 1 && fatia <= total)) {
  console.error('uso: node ferramentas/fatias-e2e.mjs <fatia> <total>');
  process.exit(2);
}

// O setup da sessão `rt` entra sozinho em cada execução que precisa dele.
const arquivos = readdirSync('tests').filter((nome) => nome.endsWith('.e2e.ts') && !nome.endsWith('.setup.e2e.ts')).sort();
const unidades = arquivos
  .flatMap((nome) => ALVOS.map((alvo) => ({ alvo, arquivo: `tests/${nome}`, s: SEGUNDOS[nome.replace('.e2e.ts', '')] ?? PADRAO_S })))
  // Maior primeiro, empate pelo nome: toda máquina monta as mesmas fatias.
  .sort((a, b) => b.s - a.s || a.arquivo.localeCompare(b.arquivo) || a.alvo.localeCompare(b.alvo));

const fatias = Array.from({ length: total }, () => ({ s: 0, unidades: [] }));
for (const unidade of unidades) {
  const menor = fatias.reduce((a, b) => (b.s < a.s ? b : a));
  menor.s += unidade.s;
  menor.unidades.push(unidade);
}

const minha = fatias[fatia - 1];
console.error(`fatia ${fatia}/${total}: ~${minha.s} s de testes medidos (${minha.unidades.length} arquivos×alvo)`);
for (const alvo of ALVOS) {
  const deste = minha.unidades.filter((u) => u.alvo === alvo).map((u) => u.arquivo).sort();
  if (deste.length) console.log(`${alvo} ${deste.join(' ')}`);
}
