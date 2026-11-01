// Equipe e membros · aparelhos da cozinha (docs/plano-ondas-1-4.md, item 9).
// A gestão habilita o celular compartilhado pelo aplicativo (Minha conta) e, aqui,
// vê quais aparelhos estão ativos e revoga os que saíram de uso. Revogar derruba
// na hora a sessão aberta por PIN no aparelho. Área própria, como avisos.js: o
// portal só chama render/bind.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const quando = iso => {
    const data = new Date(iso);
    return Number.isNaN(data.getTime()) ? '' : data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  };

  function create({ api, getAccount, toast, onChanged }) {
    let dono = null, aparelhos = null, carregando = false, falha = '', confirmando = '', revogando = '';
    const gestao = () => getAccount()?.canManageUnits === true;

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || null;
      if (dono === atual) return;
      dono = atual; aparelhos = null; carregando = false; falha = ''; confirmando = ''; revogando = '';
    }

    async function carregar() {
      reiniciarSeTrocouConta();
      if (!gestao() || aparelhos || carregando) return;
      carregando = true; const pedido = dono;
      try { const lidos = await api.loadKitchenDevices(); if (pedido === dono) aparelhos = lidos; }
      catch (error) { if (pedido === dono) falha = error.message || 'Não foi possível carregar os aparelhos da cozinha.'; }
      finally { if (pedido === dono) { carregando = false; onChanged(); } }
    }

    function linha(aparelho) {
      const ativo = !aparelho.revogadoEm;
      const acao = !ativo ? ''
        : confirmando === aparelho.id
          ? `<span class="kitchen-device-confirm" role="group" aria-label="Confirmar revogação de ${esc(aparelho.nome)}">
               <button type="button" class="button button-primary button-small" data-device-revoke-confirm="${esc(aparelho.id)}" ${revogando ? 'disabled' : ''}>Confirmar revogação</button>
               <button type="button" class="inline-link" data-device-revoke-cancel>Cancelar</button></span>`
          : `<button type="button" class="button button-secondary button-small" data-device-revoke="${esc(aparelho.id)}">Revogar</button>`;
      return `<li class="kitchen-device${ativo ? '' : ' is-revoked'}" data-device="${esc(aparelho.id)}">
          <div><b>${esc(aparelho.nome)}</b><span>${esc(aparelho.unidade || 'Unidade indisponível')}</span>
          <small>Habilitado em ${esc(quando(aparelho.criadoEm))}${aparelho.criadoPor ? ` por ${esc(aparelho.criadoPor)}` : ''}${ativo ? '' : ` · revogado em ${esc(quando(aparelho.revogadoEm))}`}</small></div>
          <span class="status-pill ${ativo ? 'status-good' : ''}">${ativo ? 'Ativo' : 'Revogado'}</span>
          ${acao}
        </li>`;
    }

    function render() {
      reiniciarSeTrocouConta();
      if (!gestao()) return '';
      if (!aparelhos && !falha) void carregar();
      const titulo = `<div class="card-heading"><div><span class="card-kicker">Aparelho compartilhado</span><h2 id="kitchen-devices-title">Aparelhos da cozinha</h2>
          <p class="identity-sub">Celulares em que a equipe troca de pessoa com um PIN de 6 números. Cada registro continua assinado por quem entrou. Para habilitar um aparelho, entre no aplicativo com a sua conta, nele, e use Minha conta.</p></div></div>`;
      let corpo;
      if (falha) corpo = `<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-devices-retry>Tentar de novo</button></div>`;
      else if (!aparelhos) corpo = '<p role="status">Carregando os aparelhos…</p>';
      else if (!aparelhos.length) corpo = '<p class="empty-state">Nenhum aparelho da cozinha habilitado.</p>';
      else corpo = `<ul class="kitchen-devices">${aparelhos.map(linha).join('')}</ul>`;
      return `<section class="card card-pad kitchen-devices-card" style="margin-top:14px" aria-labelledby="kitchen-devices-title" data-kitchen-devices>${titulo}${corpo}</section>`;
    }

    function bind(root) {
      root.querySelector('[data-devices-retry]')?.addEventListener('click', () => { falha = ''; aparelhos = null; onChanged(); });
      root.querySelectorAll('[data-device-revoke]').forEach(botao => botao.addEventListener('click', () => {
        confirmando = botao.dataset.deviceRevoke; onChanged();
        document.querySelector(`[data-device-revoke-confirm="${CSS.escape(confirmando)}"]`)?.focus();
      }));
      root.querySelector('[data-device-revoke-cancel]')?.addEventListener('click', () => { confirmando = ''; onChanged(); });
      root.querySelectorAll('[data-device-revoke-confirm]').forEach(botao => botao.addEventListener('click', async () => {
        if (revogando) return;
        const id = botao.dataset.deviceRevokeConfirm, nome = aparelhos?.find(a => a.id === id)?.nome || 'Aparelho';
        revogando = id; onChanged();
        try {
          await api.revokeKitchenDevice(id);
          aparelhos = await api.loadKitchenDevices();
          toast(`${nome} revogado. Ninguém mais entra por PIN nele.`);
        } catch (error) {
          falha = error.message || 'Não foi possível revogar o aparelho.';
        } finally { revogando = ''; confirmando = ''; onChanged(); }
      }));
    }

    return { render, bind };
  }

  Object.defineProperty(window, 'BopraAparelhos', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
