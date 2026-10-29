// Página pública de alérgenos por QR (varredura G11).
//
// O segredo do link vem no fragmento (#t=…): o navegador não o envia ao
// servidor desta página nem no Referer. Só a consulta à API leva o segredo, e
// a API registra o caminho sem ele. Somente leitura: nomes de preparação e
// marcas de alérgenos, sem login e sem nenhum dado de pessoa.
(() => {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const chave = n => String(n ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().trim();
  const COMUNS = ['GLUTEN', 'LEITE', 'OVOS', 'SOJA', 'AMENDOIM', 'PEIXES', 'CRUSTACEOS', 'CASTANHAS'];
  const area = document.getElementById('area');
  const titulo = document.getElementById('titulo');
  const atualizado = document.getElementById('atualizado');
  let dados = null, filtro = new Set(), busca = '';

  function token() {
    const t = new URLSearchParams(location.hash.replace(/^#/, '')).get('t') || '';
    return /^[A-Za-z0-9_-]{43}$/.test(t) ? t : '';
  }

  function indisponivel(texto) {
    titulo.textContent = 'Consulta indisponível';
    atualizado.textContent = '';
    area.innerHTML = `<p class="estado">${esc(texto)}</p>`;
    document.title = 'Consulta indisponível | Bopra';
  }

  async function carregar() {
    const t = token();
    if (!t) { indisponivel('Este endereço está incompleto. Aponte a câmera para o QR do cartaz de novo ou peça ajuda à equipe.'); return; }
    area.innerHTML = '<p class="estado">Buscando as informações da cozinha…</p>';
    let resposta;
    try {
      resposta = await fetch(`/v1/publico/alergenos/${encodeURIComponent(t)}`, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { Accept: 'application/json' } });
    } catch {
      titulo.textContent = 'Sem conexão';
      area.innerHTML = '<p class="estado">Não foi possível buscar as informações agora. Confira a internet do celular.</p><button class="botao" type="button" data-tentar>Tentar de novo</button>';
      area.querySelector('[data-tentar]').addEventListener('click', carregar);
      return;
    }
    if (resposta.status === 404) { indisponivel('Este cartaz não está mais disponível. Peça à equipe a informação atualizada sobre alérgenos.'); return; }
    if (resposta.status === 429) { indisponivel('Muitas consultas seguidas deste aparelho. Aguarde um minuto e tente de novo.'); return; }
    if (!resposta.ok) { indisponivel('A consulta está indisponível agora. Tente de novo em instantes ou pergunte à equipe.'); return; }
    dados = await resposta.json().catch(() => null);
    if (!dados || !Array.isArray(dados.preparacoes)) { indisponivel('A resposta veio incompleta. Pergunte à equipe.'); return; }
    titulo.textContent = dados.unidade || 'Cardápio';
    document.title = `Alérgenos · ${dados.unidade || 'Cardápio'} | Bopra`;
    atualizado.textContent = dados.atualizadoEmMillis
      ? `Fichas atualizadas em ${new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(dados.atualizadoEmMillis)).replace(',', ' às')}`
      : '';
    desenhar();
  }

  const rotulo = codigo => dados.grupos.find(g => g.codigo === codigo)?.rotulo || codigo;
  const passa = p => !p.incompleta && [...filtro].every(g => !p.contem.includes(g) && !p.podeConter.includes(g));

  function desenhar() {
    const opcoes = dados.grupos.filter(g => g.presente || COMUNS.includes(g.codigo));
    const termo = chave(busca);
    const visiveis = dados.preparacoes.filter(p => (!filtro.size || passa(p)) && (!termo || chave(p.nome).includes(termo)));
    const resumo = !dados.preparacoes.length ? 'Nenhuma preparação cadastrada nesta unidade.'
      : filtro.size ? `${visiveis.length} de ${dados.preparacoes.length} preparações sem ${[...filtro].map(g => rotulo(g).toLowerCase()).join(', ')}.`
      : `${dados.preparacoes.length} ${dados.preparacoes.length === 1 ? 'preparação' : 'preparações'}.`;
    area.innerHTML = `<section class="filtros" aria-labelledby="filtros-titulo"><h2 id="filtros-titulo">Mostrar só o que não tem</h2>
        <div class="chips">${opcoes.map(g => `<button type="button" class="chip" data-grupo="${esc(g.codigo)}" aria-pressed="${filtro.has(g.codigo)}">${esc(g.rotulo.toLowerCase())}</button>`).join('')}</div>
        <label class="busca">Buscar preparação<input type="search" data-busca value="${esc(busca)}" autocomplete="off" placeholder="Ex.: arroz"></label></section>
      <p class="resumo" role="status">${esc(resumo)}</p>
      <ul class="lista">${visiveis.map(p => `<li class="prato"><h3>${esc(p.nome)}</h3>
        ${p.contem.length ? `<p><span class="marca contem">Contém</span> ${esc(p.contem.map(rotulo).join(', '))}</p>` : ''}
        ${p.podeConter.length ? `<p><span class="marca pode">Pode conter</span> ${esc(p.podeConter.map(rotulo).join(', '))}</p>` : ''}
        ${p.incompleta ? '<p class="incompleta">Informação incompleta: confirme com a equipe antes de pedir.</p>' : ''}
        ${!p.contem.length && !p.podeConter.length && !p.incompleta ? '<p class="nada">Nenhum alérgeno declarado nas fichas.</p>' : ''}</li>`).join('')}</ul>
      ${filtro.size && !visiveis.length && dados.preparacoes.length ? '<p class="estado">Nenhuma preparação atende a esse filtro. Pergunte à equipe por opções.</p>' : ''}
      <p class="legenda"><b>Contém</b>: está na receita. <b>Pode conter</b>: risco de contato cruzado declarado no rótulo de um ingrediente. Glúten conforme a Lei 10.674/2003; alérgenos conforme a RDC 727/2022.</p>`;
    area.querySelectorAll('[data-grupo]').forEach(b => b.addEventListener('click', () => {
      const g = b.dataset.grupo; if (filtro.has(g)) filtro.delete(g); else filtro.add(g);
      desenhar(); area.querySelector(`[data-grupo="${g}"]`)?.focus();
    }));
    const campo = area.querySelector('[data-busca]');
    campo.addEventListener('input', () => { busca = campo.value; const pos = campo.selectionStart; desenhar(); const novo = area.querySelector('[data-busca]'); novo.focus(); novo.setSelectionRange(pos, pos); });
  }

  window.addEventListener('hashchange', () => { filtro = new Set(); busca = ''; void carregar(); });
  void carregar();
})();
