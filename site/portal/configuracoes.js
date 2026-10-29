// Configurações da conta: identidade da consultoria nos relatórios.
// Área própria (docs/plano-ondas-1-4.md, item 1), fora do portal.js: o portal
// só registra a área e chama render/bind, como faz com members.js.
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LIMITE_LOGO = 300 * 1024;
  const VAZIA = { nomeDeExibicao: '', registro: '', contato: '', rodape: '', logoSha256: null, logoMime: null, versao: 0 };

  function create({ api, getAccount, demoName, toast, onChanged }) {
    let dono = null, identidade = null, logo = null, carregando = false, falha = '', salvando = false;
    // Na prévia comercial a identidade fica só na memória da página.
    const demo = () => !getAccount();
    const podeEditar = () => demo() || getAccount()?.canManageUnits === true;

    function reiniciarSeTrocouConta() {
      const atual = getAccount()?.id || 'demo';
      if (dono === atual) return;
      dono = atual; identidade = null; logo = null; falha = ''; carregando = false;
      if (demo()) identidade = { ...VAZIA, nomeDeExibicao: demoName() };
    }

    async function carregar() {
      reiniciarSeTrocouConta();
      if (demo() || identidade || carregando) return;
      carregando = true; const pedido = dono;
      try {
        const lida = await api.loadIdentity();
        if (pedido !== dono) return;
        identidade = lida;
        logo = lida.logoSha256 ? await api.loadLogoBytes() : null;
      } catch (error) { if (pedido === dono) falha = error.message || 'Não foi possível carregar a identidade.'; }
      finally { if (pedido === dono) { carregando = false; onChanged(); } }
    }

    // Usado por quem gera PDF: identidade e bytes do logo, já carregados.
    async function paraRelatorio() {
      reiniciarSeTrocouConta();
      if (!identidade && !demo()) { try { await carregar(); } catch { /* relatório sai sem identidade */ } }
      // Versão 0 é "nunca personalizada": o relatório mantém o cabeçalho padrão.
      if (!identidade?.nomeDeExibicao || !(identidade.versao > 0)) return {};
      const dataUrl = logo ? `data:${logo.mime};base64,${base64(logo.bytes)}` : '';
      return { identidade, logo: logo ? { ...logo, dataUrl } : null };
    }

    function base64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }

    function previa(valores) {
      const linha = [valores.registro, valores.contato].map(v => String(v || '').trim()).filter(Boolean).join(' · ');
      const img = logo ? `<img src="data:${esc(logo.mime)};base64,${base64(logo.bytes)}" alt="Logo da consultoria" data-identity-preview-logo>` : '';
      return `<div class="identity-preview-page">
          <div class="identity-preview-head">${img}<div><b data-preview="nome">${esc(valores.nomeDeExibicao || 'Nome da consultoria')}</b><small data-preview="linha">${esc(linha)}</small></div></div>
          <div class="identity-preview-title">Relatório de visita técnica</div>
          <div class="identity-preview-lines" aria-hidden="true"><i></i><i></i><i style="width:62%"></i></div>
          <div class="identity-preview-foot"><span data-preview="rodape">${esc(valores.rodape || '')}</span><small>Emitido em 28/10/2026 pelo Bopra · Página 1 de 1</small></div>
        </div>`;
    }

    function render() {
      reiniciarSeTrocouConta();
      if (!identidade && !falha) void carregar();
      const cabecalho = `<header class="page-header"><div class="page-header-copy"><span class="eyebrow-page">ADMINISTRAÇÃO</span><h1 tabindex="-1">Configurações</h1><p>Como a sua consultoria aparece nos relatórios e o que chega no seu e-mail.</p></div></header>`;
      if (falha) return `${cabecalho}<div class="callout" role="alert">${esc(falha)} <button class="button button-secondary button-small" type="button" data-identity-retry>Tentar de novo</button></div>`;
      if (!identidade) return `${cabecalho}<section class="card card-pad" aria-busy="true"><p>Carregando a identidade…</p></section>`;
      const editavel = podeEditar();
      const v = identidade;
      // A dica fica fora do rótulo (aria-describedby): o nome do campo continua curto
      // para o leitor de tela, e a dica é lida em seguida.
      const campo = (nome, rotulo, valor, max, dica, obrigatorio = false) => `<div class="identity-field"><label class="field-label"><span>${esc(rotulo)}${obrigatorio ? ' <span aria-hidden="true">*</span>' : ''}</span>
          <input name="${nome}" value="${esc(valor)}" maxlength="${max}" ${obrigatorio ? 'required minlength="2"' : ''} ${editavel ? '' : 'readonly'} autocomplete="off"${dica ? ` aria-describedby="dica-${nome}"` : ''}></label>
          ${dica ? `<span class="field-hint" id="dica-${nome}">${esc(dica)}</span>` : ''}</div>`;
      return `${cabecalho}
        <section class="card card-pad identity-settings" aria-labelledby="identity-title">
          <div class="card-heading"><div><h2 id="identity-title">Identidade nos relatórios</h2><p class="identity-sub">Vale para o relatório de visita, o dossiê da unidade e os relatórios do portal. O app usa a mesma identidade, inclusive sem internet.</p></div></div>
          ${editavel ? '' : '<div class="callout" role="status">Somente a gestão da conta altera a identidade. Você está vendo como ela aparece.</div>'}
          <div class="identity-grid">
            <form class="identity-form" data-identity-form novalidate>
              ${campo('nomeDeExibicao', 'Nome nos relatórios', v.nomeDeExibicao, 120, 'Como o cliente conhece a sua consultoria.', true)}
              ${campo('registro', 'Registro ou CNPJ', v.registro, 80, 'Ex.: CRN-3 12345 ou o CNPJ da empresa.')}
              ${campo('contato', 'Contato', v.contato, 160, 'Telefone, e-mail ou site, em uma linha.')}
              ${campo('rodape', 'Texto do rodapé', v.rodape, 200, 'Aparece em todas as páginas, acima da data de emissão.')}
              <div class="identity-logo">
                <span class="field-label">Logo</span>
                <p class="field-hint">PNG ou JPEG, até 300 KB. Fundo branco ou transparente fica melhor no papel.</p>
                ${editavel ? `<div class="identity-logo-actions">
                  <label class="button button-secondary button-small identity-file">${logo ? 'Trocar logo' : 'Enviar logo'}<input type="file" accept="image/png,image/jpeg" data-identity-logo hidden></label>
                  ${logo ? '<button class="button button-secondary button-small" type="button" data-identity-remove-logo>Remover logo</button>' : ''}
                </div>` : ''}
                <p class="field-error" data-identity-logo-error role="alert" hidden></p>
              </div>
              <p class="field-error" data-identity-error role="alert" hidden></p>
              ${editavel ? `<div class="identity-save"><button class="button button-primary" type="submit" data-identity-save ${salvando ? 'disabled' : ''}>${salvando ? 'Salvando…' : 'Salvar identidade'}</button>${v.versao > 0 ? '<button class="button button-secondary" type="button" data-identity-reset>Voltar ao cabeçalho padrão</button>' : ''}${demo() ? '<span class="toolbar-note">Na prévia, a identidade fica só nesta página.</span>' : ''}</div>` : ''}
            </form>
            <figure class="identity-preview"><figcaption>Prévia do cabeçalho do PDF</figcaption>${previa(v)}</figure>
          </div>
        </section>`;
    }

    function valoresDo(form) {
      const dados = Object.fromEntries(['nomeDeExibicao', 'registro', 'contato', 'rodape'].map(k => [k, String(form.elements[k]?.value || '').trim()]));
      return dados;
    }

    function mostrarErro(root, seletor, mensagem) {
      const no = root.querySelector(seletor); if (!no) return;
      no.textContent = mensagem || ''; no.hidden = !mensagem;
    }

    function bind(root) {
      root.querySelector('[data-identity-retry]')?.addEventListener('click', () => { falha = ''; identidade = null; onChanged(); });
      const form = root.querySelector('[data-identity-form]');
      if (!form) return;
      // Prévia ao vivo sem redesenhar a tela: o foco e o cursor ficam onde estão.
      form.addEventListener('input', () => {
        const v = valoresDo(form);
        const set = (k, t) => { const n = root.querySelector(`[data-preview="${k}"]`); if (n) n.textContent = t; };
        set('nome', v.nomeDeExibicao || 'Nome da consultoria');
        set('linha', [v.registro, v.contato].filter(Boolean).join(' · '));
        set('rodape', v.rodape);
        mostrarErro(root, '[data-identity-error]', '');
      });
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (salvando || !podeEditar()) return;
        const v = valoresDo(form);
        if (v.nomeDeExibicao.length < 2) { mostrarErro(root, '[data-identity-error]', 'Informe o nome que aparece nos relatórios (2 a 120 caracteres).'); form.elements.nomeDeExibicao.focus(); return; }
        salvando = true; onChanged();
        try {
          identidade = demo() ? { ...identidade, ...v, versao: identidade.versao + 1 } : await api.saveIdentity(identidade.versao, v);
          toast('Identidade salva. Os próximos relatórios já saem com ela.');
        } catch (error) {
          salvando = false; onChanged();
          mostrarErro(document, '[data-identity-error]', error.message);
          return;
        }
        salvando = false; onChanged();
      });
      root.querySelector('[data-identity-logo]')?.addEventListener('change', async event => {
        const arquivo = event.target.files?.[0]; event.target.value = '';
        if (!arquivo) return;
        if (!['image/png', 'image/jpeg'].includes(arquivo.type)) return mostrarErro(root, '[data-identity-logo-error]', 'Envie o logo em PNG ou JPEG.');
        if (arquivo.size > LIMITE_LOGO) return mostrarErro(root, '[data-identity-logo-error]', `O logo tem ${Math.ceil(arquivo.size / 1024)} KB; o limite é 300 KB.`);
        const bytes = new Uint8Array(await arquivo.arrayBuffer());
        try {
          if (!demo()) identidade = await api.saveLogo(identidade.versao, arquivo.type, base64(bytes));
          logo = { mime: arquivo.type, bytes };
          toast('Logo atualizado.');
        } catch (error) { return mostrarErro(root, '[data-identity-logo-error]', error.message); }
        onChanged();
      });
      root.querySelector('[data-identity-reset]')?.addEventListener('click', async () => {
        if (!window.confirm('Voltar ao cabeçalho padrão? O nome, os textos e o logo da consultoria saem dos próximos relatórios.')) return;
        try {
          identidade = demo() ? { ...VAZIA, nomeDeExibicao: demoName() } : await api.resetIdentity(identidade.versao);
          logo = null; toast('Os relatórios voltaram ao cabeçalho padrão.');
        } catch (error) { return mostrarErro(root, '[data-identity-error]', error.message); }
        onChanged();
      });
      root.querySelector('[data-identity-remove-logo]')?.addEventListener('click', async () => {
        try {
          if (!demo()) identidade = await api.saveLogo(identidade.versao, 'image/png', null);
          logo = null; toast('Logo removido.');
        } catch (error) { return mostrarErro(root, '[data-identity-logo-error]', error.message); }
        onChanged();
      });
    }

    return { render, bind, paraRelatorio };
  }

  Object.defineProperty(window, 'BopraConfiguracoes', { value: Object.freeze({ create }), writable: false, configurable: false });
})();
