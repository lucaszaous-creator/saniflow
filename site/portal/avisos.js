// Configurações · avisos por e-mail (docs/plano-ondas-1-4.md, item 2).
// Cada pessoa escolhe o que chega no próprio e-mail; a gestão vê a prévia do
// resumo semanal com os mesmos números que o envio de segunda usa. Área
// própria, como configuracoes.js: o portal só chama render/bind.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const OPCOES = [
    ['temperatura', 'Temperatura fora da faixa', 'Na hora, quando uma leitura sai da faixa sem ação corretiva.'],
    ['validades', 'Validades do dia', 'Todo dia às 7h, quando há lote vencido ou vencendo até amanhã.'],
    ['semanal', 'Resumo da semana', 'Segunda às 7h: visitas, não conformidades, temperaturas e onde agir primeiro.'],
  ];
  // Números de exemplo da prévia comercial, no mesmo formato da API.
  const EXEMPLO = {
    visitas: { encerradas: 6, media: 84 }, naoConformidades: { abertas: 4, concluidas: 3, atrasadas: 1 },
    temperaturas: { leituras: 212, foraDaFaixa: 3, semAcao: 1 }, descartes: 2,
    atencao: [{ unidade: 'Restaurante Central', motivos: ['1 não conformidade atrasada', '1 leitura fora da faixa sem ação'] }],
  };

  const dataCurta = iso => { const [, m, d] = String(iso || '').split('-'); return d && m ? `${d}/${m}` : ''; };
  function semanaPassada() {
    const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
    const de = new Date(hoje); de.setDate(hoje.getDate() - ((hoje.getDay() + 6) % 7) - 7);
    const ate = new Date(de); ate.setDate(de.getDate() + 6);
    const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { de: iso(de), ate: iso(ate) };
  }

  function create({ api, getAccount, demoName, toast, onChanged }) {
    let dono = null, avisos = null, previa = null, carregando = false, falha = '', salvando = '';
    const demo = () => !getAccount();
    const gestao = () => demo() || getAccount()?.canManageUnits === true;

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || 'demo';
      if (dono === atual) return;
      dono = atual; avisos = null; previa = null; falha = ''; carregando = false; salvando = '';
      if (demo()) {
        avisos = { temperatura: true, validades: true, semanal: true, recebe: true };
        const resumo = { ...semanaPassada(), ...EXEMPLO };
        previa = { resumo, assunto: `Semana ${dataCurta(resumo.de)} a ${dataCurta(resumo.ate)} em ${demoName()}: 1 unidade pede atenção` };
      }
    }

    async function carregar() {
      reiniciarSeTrocouConta();
      if (demo() || avisos || carregando) return;
      carregando = true; const pedido = dono;
      try {
        const lidos = await api.loadAlerts();
        const resumo = gestao() ? await api.loadWeeklyPreview().catch(() => null) : null;
        if (pedido !== dono) return;
        avisos = lidos; previa = resumo;
      } catch (error) { if (pedido === dono) falha = error.message || 'Não foi possível carregar os avisos.'; }
      finally { if (pedido === dono) { carregando = false; onChanged(); } }
    }

    function renderPrevia() {
      if (!previa?.resumo) return '';
      const r = previa.resumo, v = r.visitas || {}, nc = r.naoConformidades || {}, t = r.temperaturas || {};
      // Mesma regra de app_private.claim_weekly_digest: semana sem movimento não vira e-mail.
      const vazia = !(v.encerradas > 0 || t.leituras > 0 || nc.abertas > 0 || nc.atrasadas > 0 || r.descartes > 0);
      const numero = (rotulo, valor, detalhe, alerta = false) => `<div class="digest-figure${alerta ? ' is-alert' : ''}"><dt>${esc(rotulo)}</dt><dd><b>${esc(valor)}</b>${detalhe ? `<span>${esc(detalhe)}</span>` : ''}</dd></div>`;
      const atencao = (r.atencao || []).length
        ? `<ol class="digest-attention">${r.atencao.map(a => `<li><b>${esc(a.unidade)}</b><span>${esc((a.motivos || []).join(' · '))}</span></li>`).join('')}</ol>`
        : '<p class="digest-clear">Nenhuma unidade terminou a semana com pendência aberta.</p>';
      return `<figure class="digest-preview" aria-labelledby="digest-preview-title">
          <figcaption id="digest-preview-title">Prévia do próximo resumo · semana de ${esc(dataCurta(r.de))} a ${esc(dataCurta(r.ate))}</figcaption>
          <div class="digest-mail">
            <p class="digest-subject"><span>Assunto</span><b>${esc(previa.assunto || '')}</b></p>
            <dl class="digest-figures">
              ${numero('Visitas encerradas', v.encerradas ?? 0, v.media == null ? 'sem nota' : `nota média ${v.media}%`)}
              ${numero('Não conformidades', nc.abertas ?? 0, `abertas · ${nc.concluidas ?? 0} concluídas`)}
              ${numero('Atrasadas agora', nc.atrasadas ?? 0, '', (nc.atrasadas ?? 0) > 0)}
              ${numero('Fora da faixa sem ação', t.semAcao ?? 0, `de ${t.leituras ?? 0} leituras`, (t.semAcao ?? 0) > 0)}
              ${numero('Descartes', r.descartes ?? 0, '')}
            </dl>
            <h3 class="digest-heading">Onde agir primeiro</h3>
            ${atencao}
          </div>
          ${demo() ? '<p class="field-hint">Na prévia comercial os números são de exemplo.</p>'
            : vazia ? '<p class="field-hint" data-digest-empty>Essa semana não teve registro nenhum, então o e-mail não seria enviado.</p>'
            : '<p class="field-hint">Mesmos números do e-mail de segunda.</p>'}
        </figure>`;
    }

    function render() {
      reiniciarSeTrocouConta();
      if (!avisos && !falha) void carregar();
      const titulo = '<div class="card-heading"><div><h2 id="alerts-title">Avisos por e-mail</h2><p class="identity-sub">Escolha o que chega no seu e-mail. A escolha vale só para você.</p></div></div>';
      if (falha) return `<section class="card card-pad alerts-settings" aria-labelledby="alerts-title">${titulo}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-alerts-retry>Tentar de novo</button></div></section>`;
      if (!avisos) return `<section class="card card-pad alerts-settings" aria-labelledby="alerts-title" aria-busy="true">${titulo}<p>Carregando os avisos…</p></section>`;
      const opcoes = avisos.recebe
        ? `<ul class="alert-options">${OPCOES.map(([chave, rotulo, dica]) => `<li class="alert-option">
              <label class="alert-switch"><input type="checkbox" role="switch" data-alert="${chave}" ${avisos[chave] ? 'checked' : ''} ${salvando ? 'disabled' : ''} aria-describedby="alert-hint-${chave}"><span class="alert-switch-track" aria-hidden="true"></span><span class="alert-switch-label">${esc(rotulo)}</span></label>
              <span class="field-hint" id="alert-hint-${chave}">${esc(dica)}</span>
            </li>`).join('')}</ul>`
        : '<div class="callout" role="status">Seu perfil não recebe avisos por e-mail. Eles vão para a responsável técnica e a nutricionista da organização.</div>';
      return `<section class="card card-pad alerts-settings" aria-labelledby="alerts-title">${titulo}
          <div class="alerts-grid">
            <div>${opcoes}<p class="field-error" data-alerts-error role="alert" hidden></p></div>
            ${gestao() ? renderPrevia() : ''}
          </div>
        </section>`;
    }

    function bind(root) {
      root.querySelector('[data-alerts-retry]')?.addEventListener('click', () => { falha = ''; avisos = null; onChanged(); });
      root.querySelectorAll('[data-alert]').forEach(caixa => caixa.addEventListener('change', async () => {
        if (salvando) return;
        const chave = caixa.dataset.alert, anterior = avisos;
        const proximo = { temperatura: avisos.temperatura, validades: avisos.validades, semanal: avisos.semanal, [chave]: caixa.checked };
        const rotulo = OPCOES.find(o => o[0] === chave)[1];
        salvando = chave; avisos = { ...avisos, ...proximo };
        try {
          if (!demo()) avisos = await api.saveAlerts(proximo);
          toast(`${rotulo}: ${proximo[chave] ? 'você vai receber' : 'você não vai mais receber'}.`);
        } catch (error) {
          avisos = anterior; salvando = ''; onChanged();
          const no = document.querySelector('[data-alerts-error]'); if (no) { no.textContent = error.message || 'Não foi possível salvar.'; no.hidden = false; }
          return;
        }
        salvando = ''; onChanged();
        // Redesenhar troca o elemento; o foco volta para a mesma chave.
        document.querySelector(`[data-alert="${chave}"]`)?.focus();
      }));
    }

    return { render, bind };
  }

  Object.defineProperty(window, 'BopraAvisos', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
