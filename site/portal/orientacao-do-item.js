// Orientação no item do modelo (G15 da varredura de concorrentes). O portal só
// registra os ganchos; o campo do editor, a leitura e o quadro "Como avaliar"
// moram aqui.
//
// A orientação é texto curto (até 500 caracteres) guardado em `referencia` no
// item do modelo. O servidor recusa formato errado com ROTEIRO_INVALIDO
// (api/src/roteiros.js e 20261030160000_5w2h_e_referencia.sql). Foto de
// referência fica de fora: o modelo é JSON sincronizado sem unidade e não há
// onde guardar imagem com segurança sem embutir base64.
(() => {
  'use strict';
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const LIMITE = 500;

  /** Campo do editor de modelos. */
  function campo(index, item = {}) {
    // A dica fica fora do rótulo: o nome do campo é só "Orientação para quem responde".
    return `<div style="display:grid;gap:4px"><label class="field-label">Orientação para quem responde<textarea name="guide${index}" maxlength="${LIMITE}" placeholder="Como avaliar: o que olhar, como medir, o que conta como conforme">${esc(item.referencia || '')}</textarea></label><small class="muted" style="font-size:12px">Opcional. Aparece como “Como avaliar” no app e no portal.</small></div>`;
  }

  /** Lê o campo e grava em `item.referencia` (some quando vazio). */
  function ler(form, index, item, rotulo = 'Item') {
    const texto = String(form.elements[`guide${index}`]?.value ?? '').replace(/\r\n?/g, '\n').trim();
    if (texto.length > LIMITE) throw new Error(`${rotulo}: a orientação aceita até ${LIMITE} caracteres.`);
    if (texto) item.referencia = texto; else delete item.referencia;
    return item;
  }

  /** Quadro "Como avaliar" para quem responde ou consulta o item. Vazio sem orientação. */
  function bloco(texto) {
    const limpo = typeof texto === 'string' ? texto.trim() : '';
    if (!limpo) return '';
    return `<div data-item-guidance role="note" style="margin-top:8px;padding:10px 12px;border-radius:var(--sf-raio2);background:var(--sf-infoFundo);color:var(--sf-tinta)"><b style="display:block;color:var(--sf-info);font-size:12px;margin-bottom:3px">Como avaliar</b><p style="margin:0;white-space:pre-line;font-size:12.5px;line-height:1.55">${esc(limpo)}</p></div>`;
  }

  window.BopraOrientacao = { LIMITE, campo, ler, bloco };
})();
