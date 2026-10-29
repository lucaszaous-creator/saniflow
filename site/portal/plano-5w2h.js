// Plano de ação em 5W2H (G17 da varredura de concorrentes). O portal só
// registra os ganchos; os campos, a leitura do formulário e o resumo moram aqui.
//
// O quê, quem e quando já existiam (ação, responsável e prazo). Por quê, onde,
// como e quanto são opcionais. Os limites e as frases espelham o núcleo
// (core/.../relatorio/Acao5W2H.kt) e a API (api/src/acao-5w2h.js);
// api/test/acao-5w2h.test.js confere este arquivo contra
// core/src/test/resources/acao-5w2h-casos.json. Quem decide é o servidor:
// formato errado volta como ACAO_CORRETIVA_INVALIDA, e custo é campo
// financeiro, só da gestão (CAMPO_FINANCEIRO_NAO_PERMITIDO para os demais).
(() => {
  'use strict';
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const LIMITES = Object.freeze({ porQue: 500, onde: 200, como: 1000, custoMaximoCentavos: 10000000000 });
  const CUSTO = /^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/;
  const CUSTO_COM_PONTO = /^(?:R\$\s*)?(\d+)\.(\d{1,2})$/;

  const valor = (centavos, milhar) => {
    const inteiro = String(Math.floor(centavos / 100));
    const parte = milhar ? inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : inteiro;
    return `${parte},${String(centavos % 100).padStart(2, '0')}`;
  };
  /** `R$ 1.234,56`. */
  const custo = (centavos) => `R$ ${valor(centavos, true)}`;
  /** `1234,56`, como as outras colunas numéricas do CSV; vazio sem custo. */
  const custoNoCsv = (centavos) => (Number.isInteger(centavos) ? valor(centavos, false) : '');

  /** Custo digitado em centavos; vazio é null. Valor inválido levanta Error com a frase da tela. */
  function lerCusto(texto) {
    const limpo = String(texto ?? '').trim();
    if (!limpo) return null;
    const casa = CUSTO.exec(limpo) || CUSTO_COM_PONTO.exec(limpo);
    if (!casa) throw new Error('Informe o custo em reais, como 150 ou 1.250,90.');
    const total = BigInt(casa[1].replace(/\./g, '')) * 100n + BigInt((casa[2] || '').padEnd(2, '0'));
    if (total > BigInt(LIMITES.custoMaximoCentavos)) throw new Error('O custo estimado aceita até R$ 100.000.000,00.');
    return Number(total);
  }

  const data = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) ? String(iso).split('-').reverse().join('/') : '');
  const preenchido = (v) => typeof v === 'string' && v.trim() !== '';
  const temDetalhes = (issue) => preenchido(issue?._porQue) || preenchido(issue?._onde) || preenchido(issue?._como) || Number.isInteger(issue?._custoCentavos);

  /** Campos preenchidos, na ordem do 5W2H. */
  function campos5w2h(issue) {
    const linhas = [];
    if (preenchido(issue?._actionText)) linhas.push(['O quê', issue._actionText.trim()]);
    if (preenchido(issue?._porQue)) linhas.push(['Por quê', issue._porQue.trim()]);
    if (preenchido(issue?._onde)) linhas.push(['Onde', issue._onde.trim()]);
    if (preenchido(issue?.person)) linhas.push(['Quem', issue.person.trim()]);
    if (data(issue?.due)) linhas.push(['Quando', data(issue.due)]);
    if (preenchido(issue?._como)) linhas.push(['Como', issue._como.trim()]);
    if (Number.isInteger(issue?._custoCentavos)) linhas.push(['Quanto', custo(issue._custoCentavos)]);
    return linhas;
  }

  /** Resumo compacto do plano para os diálogos. Vazio quando não há nada além da ação. */
  function resumo(issue) {
    if (!temDetalhes(issue)) return '';
    const itens = campos5w2h(issue).map(([rotulo, texto]) => `<div style="display:contents"><dt style="color:var(--sf-tinta3);font-weight:700">${esc(rotulo)}</dt><dd style="margin:0;color:var(--sf-tinta);white-space:pre-line">${esc(texto)}</dd></div>`).join('');
    return `<section class="callout" data-plano-5w2h aria-label="Plano 5W2H" style="margin:4px 0"><b>Plano 5W2H</b><dl style="display:grid;grid-template-columns:max-content 1fr;gap:4px 12px;margin:6px 0 0">${itens}</dl></section>`;
  }

  /** Uma linha curta para a tabela do plano de ação. */
  function linhaCurta(issue) {
    if (!temDetalhes(issue)) return '';
    const partes = [];
    if (preenchido(issue._porQue)) partes.push(`Por quê: ${issue._porQue.trim()}`);
    if (preenchido(issue._onde)) partes.push(`Onde: ${issue._onde.trim()}`);
    if (Number.isInteger(issue._custoCentavos)) partes.push(`Quanto: ${custo(issue._custoCentavos)}`);
    if (!partes.length && preenchido(issue._como)) partes.push('Como: detalhado no plano');
    return `<small data-plano-5w2h-linha>5W2H · ${esc(partes.join(' · '))}</small>`;
  }

  /** Campos novos do formulário de definir ação. `podeCusto`: só quem vê custo informa o quanto. */
  function campos(issue = {}, { podeCusto = false } = {}) {
    const aberto = temDetalhes(issue) ? ' open' : '';
    const custoAtual = Number.isInteger(issue._custoCentavos) ? valor(issue._custoCentavos, true) : '';
    return `<details class="plano-5w2h" data-plano-5w2h-campos${aberto} style="border:1px solid var(--sf-linha);border-radius:var(--sf-raio2);padding:10px 12px"><summary style="cursor:pointer;font-weight:700;color:var(--sf-tinta)">Detalhar em 5W2H (opcional)</summary><p class="dialog-hint" style="margin:8px 0">O quê, quem e quando já estão acima. Complete o porquê, o onde, o como e o quanto quando ajudar a equipe.</p><div style="display:grid;gap:12px">
      <label class="field-label">Por quê / causa raiz<textarea name="porQue" maxlength="${LIMITES.porQue}" placeholder="O que causou a não conformidade">${esc(issue._porQue || '')}</textarea></label>
      <label class="field-label">Onde<input name="onde" maxlength="${LIMITES.onde}" placeholder="Setor, equipamento ou local" value="${esc(issue._onde || '')}"></label>
      <label class="field-label">Como<textarea name="como" maxlength="${LIMITES.como}" placeholder="Passos para executar a correção">${esc(issue._como || '')}</textarea></label>
      ${podeCusto ? `<div style="display:grid;gap:4px"><label class="field-label">Quanto (custo estimado)<input name="custo" inputmode="decimal" placeholder="Ex.: 250,00" value="${esc(custoAtual)}"></label><small class="muted" style="font-size:12px">Em reais. Deixe em branco se não houver custo.</small></div>` : ''}
    </div></details>`;
  }

  /** Lê o formulário. Sem permissão de custo, a chave nem vai: o valor da gestão fica como está. */
  function ler(form, { podeCusto = false } = {}) {
    const texto = (nome) => String(form.get(nome) ?? '').replace(/\r\n?/g, '\n').trim();
    const corpo = { porQue: texto('porQue') || null, onde: texto('onde') || null, como: texto('como') || null };
    if ((corpo.porQue || '').length > LIMITES.porQue) throw new Error(`O por quê aceita até ${LIMITES.porQue} caracteres.`);
    if ((corpo.onde || '').length > LIMITES.onde) throw new Error(`O onde aceita até ${LIMITES.onde} caracteres.`);
    if ((corpo.como || '').length > LIMITES.como) throw new Error(`O como aceita até ${LIMITES.como} caracteres.`);
    if (podeCusto) corpo.custoEstimadoCentavos = lerCusto(form.get('custo'));
    return corpo;
  }

  window.BopraPlano5W2H = { LIMITES, custo, custoNoCsv, lerCusto, temDetalhes, campos5w2h, resumo, linhaCurta, campos, ler };
})();
