// Página do convite (site/portal/convite.html). Cadastro só por convite
// (02/11/2026): a pessoa abre o link do e-mail, vê de qual organização é o
// convite e escolhe a própria senha. A API cria a conta, liga à organização,
// marca o convite como usado e já devolve a sessão; a página leva ao painel.
//
// O token chega no fragmento (#convite=...). Ele vai para o sessionStorage
// desta aba e sai da barra de endereço, para não ficar no histórico nem em
// captura de tela; recarregar a página continua funcionando.
(() => {
  'use strict';
  const CHAVE_TOKEN = 'bopra-convite-token';
  const CHAVE_EMAIL = 'bopra-entrada-email';
  const conteudo = document.getElementById('convite-conteudo');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const i18n = () => window.BopraI18n;
  // A mesma regra do servidor (strongPasswordPattern, código SENHA_FRACA).
  const REGRAS = [
    ['tamanho', 'De 12 a 128 caracteres', (s) => s.length >= 12 && s.length <= 128],
    ['maiuscula', 'Uma letra maiúscula', (s) => /[A-Z]/.test(s)],
    ['minuscula', 'Uma letra minúscula', (s) => /[a-z]/.test(s)],
    ['numero', 'Um número', (s) => /[0-9]/.test(s)],
    ['simbolo', 'Um símbolo, como ! ou -', (s) => /[^A-Za-z0-9]/.test(s)],
  ];
  const forte = (s) => REGRAS.every(([, , ok]) => ok(s));
  const PERFIS = { responsavelTecnica: 'Responsável técnica', nutricionista: 'Nutricionista', equipeCozinha: 'Equipe da cozinha', cliente: 'Cliente' };
  const ate = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const p = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
    return `${p.day}/${p.month} às ${p.hour}:${p.minute}`;
  };
  const guardar = (chave, valor) => { try { if (valor === null) sessionStorage.removeItem(chave); else sessionStorage.setItem(chave, valor); } catch { /* aba sem armazenamento: segue sem lembrar */ } };
  const ler = (chave) => { try { return sessionStorage.getItem(chave); } catch { return null; } };

  function tokenDaPagina() {
    const doLink = new URLSearchParams(location.hash.replace(/^#/, '')).get('convite');
    if (doLink) {
      guardar(CHAVE_TOKEN, doLink);
      history.replaceState(null, '', location.pathname + location.search);
      return doLink;
    }
    return ler(CHAVE_TOKEN);
  }
  const token = tokenDaPagina();

  function traduzir() { i18n()?.traduzirArvore(document.getElementById('convite-main')); }
  function mostrar(html, { foco = true } = {}) {
    conteudo.innerHTML = html;
    traduzir();
    if (foco) conteudo.querySelector('h1')?.focus({ preventScroll: true });
  }
  const irParaEntrada = (email) => { if (email) guardar(CHAVE_EMAIL, email); location.assign('./'); };

  // Estados fora do válido: só o que a pessoa precisa para seguir.
  const ESTADOS = {
    expirado: { selo: ['status-danger', 'Convite expirado'], titulo: 'Este convite expirou', texto: 'Convites valem 7 dias. Peça a quem convidou para reenviar: o link novo chega no seu e-mail.' },
    usado: { selo: ['status-good', 'Convite já aceito'], titulo: 'Este convite já foi usado', texto: 'A conta já foi criada. Entre com o seu e-mail e a sua senha.', entrar: true },
    cancelado: { selo: ['status-danger', 'Convite cancelado'], titulo: 'Este convite foi cancelado', texto: 'Quem convidou cancelou este link. Se ainda precisa de acesso, fale com a pessoa.' },
    substituido: { selo: ['status-warn', 'Link substituído'], titulo: 'Este link foi substituído', texto: 'Quem convidou enviou um convite mais novo. Use o link do e-mail mais recente.' },
    invalido: { selo: ['status-danger', 'Link inválido'], titulo: 'Link de convite inválido', texto: 'Confira se copiou o endereço inteiro do e-mail ou peça um novo convite a quem convidou.' },
  };
  function estado(nome, dados = {}) {
    const e = ESTADOS[nome] || ESTADOS.invalido;
    if (nome !== 'valido') guardar(CHAVE_TOKEN, null);
    mostrar(`<div class="convite-estado" data-estado="${esc(nome)}"><span class="status-pill ${e.selo[0]}">${esc(e.selo[1])}</span>
      <h1 id="convite-titulo" tabindex="-1">${esc(e.titulo)}</h1><p class="entrada-apoio">${esc(e.texto)}</p>
      ${e.entrar ? '<button type="button" class="entrada-botao convite-botao" data-convite-entrar>Ir para a tela de entrada</button>' : '<a class="convite-link" href="./">Ir para a tela de entrada</a>'}</div>`);
    conteudo.querySelector('[data-convite-entrar]')?.addEventListener('click', () => irParaEntrada(dados.email));
  }

  function erroDeRede(acao) {
    mostrar(`<div class="convite-estado" data-estado="erro"><span class="status-pill status-warn">Sem conexão</span>
      <h1 id="convite-titulo" tabindex="-1">Não foi possível abrir o convite agora</h1>
      <p class="entrada-apoio">Confira a internet e tente de novo em instantes. O link continua valendo.</p>
      <button type="button" class="entrada-botao convite-botao" data-convite-repetir>Tentar de novo</button></div>`);
    conteudo.querySelector('[data-convite-repetir]').addEventListener('click', acao);
  }

  function formulario(convite) {
    const perfil = convite.perfilNome || PERFIS[convite.perfil] || convite.perfil;
    mostrar(`<div class="convite-valido" data-estado="valido">
      <div class="convite-selos"><span class="status-pill status-warn">Vale até ${esc(ate(convite.expiraEm))}</span><span class="status-pill status-good">Uso único</span></div>
      <h1 id="convite-titulo" tabindex="-1">Entre na equipe de <span class="convite-destaque" data-sem-traducao>${esc(convite.organizacao)}</span></h1>
      <p class="entrada-apoio"><b data-sem-traducao>${esc(convite.convidadoPor)}</b> convidou você para o Bopra. Crie a sua senha para entrar.</p>
      <dl class="convite-ficha">
        <div><dt>Nome</dt><dd data-sem-traducao>${esc(convite.nome)}</dd></div>
        <div><dt>E-mail de acesso</dt><dd data-sem-traducao>${esc(convite.email)}</dd></div>
        <div><dt>Perfil</dt><dd>${esc(perfil)}</dd></div>
      </dl>
      <form class="entrada-campos" id="convite-form" novalidate>
        <input type="email" name="email" autocomplete="username" value="${esc(convite.email)}" hidden readonly>
        <label class="entrada-campo" for="convite-senha">Crie a sua senha</label>
        <div class="entrada-senha"><input id="convite-senha" name="senha" type="password" autocomplete="new-password" required minlength="12" maxlength="128" aria-describedby="convite-regras"><button class="entrada-mostrar" type="button" data-mostrar="convite-senha" aria-controls="convite-senha" aria-pressed="false">Mostrar</button></div>
        <ul class="convite-regras" id="convite-regras" aria-label="Regras da senha">${REGRAS.map(([id, texto]) => `<li data-regra="${id}" data-ok="false"><span class="convite-regra-marca" aria-hidden="true"></span><span>${esc(texto)}</span></li>`).join('')}</ul>
        <label class="entrada-campo" for="convite-confirmacao">Repita a senha</label>
        <input id="convite-confirmacao" name="confirmacao" type="password" autocomplete="new-password" required minlength="12" maxlength="128">
        <p class="login-error entrada-erro" id="convite-erro" role="alert" tabindex="-1" hidden></p>
        <button class="entrada-botao" type="submit">Aceitar convite e entrar</button>
      </form>
    </div>`);
    const form = document.getElementById('convite-form');
    const senha = form.elements.senha;
    const erro = document.getElementById('convite-erro');
    const atualizar = () => {
      for (const [id, , ok] of REGRAS) form.querySelector(`[data-regra="${id}"]`).dataset.ok = String(ok(senha.value));
    };
    senha.addEventListener('input', atualizar);
    form.querySelector('[data-mostrar]').addEventListener('click', (ev) => {
      const visivel = senha.type === 'password';
      senha.type = visivel ? 'text' : 'password';
      form.elements.confirmacao.type = senha.type;
      ev.currentTarget.setAttribute('aria-pressed', String(visivel));
      ev.currentTarget.textContent = visivel ? 'Ocultar' : 'Mostrar';
      traduzir();
    });
    const falhar = (mensagem, campo) => {
      erro.textContent = mensagem; erro.hidden = false; traduzir();
      if (campo) { campo.setAttribute('aria-invalid', 'true'); campo.focus(); } else erro.focus();
    };
    let enviando = false;
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (enviando) return;
      erro.hidden = true;
      for (const campo of [senha, form.elements.confirmacao]) campo.removeAttribute('aria-invalid');
      if (!forte(senha.value)) return falhar('A senha ainda não cumpre todas as regras da lista.', senha);
      if (senha.value !== form.elements.confirmacao.value) return falhar('As duas senhas não são iguais.', form.elements.confirmacao);
      enviando = true;
      const botao = form.querySelector('[type="submit"]');
      botao.disabled = true; botao.textContent = 'Criando a sua conta…'; traduzir();
      let resposta, corpo = {};
      try {
        resposta = await fetch('/v1/web/convites/aceitar', { method: 'POST', credentials: 'include', cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ token, senha: senha.value }) });
        corpo = await resposta.json().catch(() => ({}));
      } catch {
        enviando = false; botao.disabled = false; botao.textContent = 'Aceitar convite e entrar';
        return falhar('Sem conexão com o servidor. Confira a internet e tente de novo.');
      }
      if (resposta.ok) {
        guardar(CHAVE_TOKEN, null);
        senha.value = ''; form.elements.confirmacao.value = '';
        mostrar(`<div class="convite-estado" data-estado="aceito"><span class="status-pill status-good">Convite aceito</span>
          <h1 id="convite-titulo" tabindex="-1">Pronto! Abrindo o painel…</h1><p class="entrada-apoio">A sua conta foi criada com o e-mail <b data-sem-traducao>${esc(corpo.email)}</b>.</p></div>`);
        // Entrou já logada: o portal abre com a sessão. Sem a sessão, a tela de entrada vem com o e-mail.
        if (corpo.entrou) location.replace('./'); else irParaEntrada(corpo.email);
        return;
      }
      enviando = false; botao.disabled = false; botao.textContent = 'Aceitar convite e entrar'; traduzir();
      const codigo = corpo.codigo;
      if (codigo === 'CONVITE_EXPIRADO') return estado('expirado');
      if (codigo === 'CONVITE_USADO') return estado('usado', { email: convite.email });
      if (codigo === 'CONVITE_CANCELADO') return estado('cancelado');
      if (codigo === 'CONVITE_INVALIDO') return estado('invalido');
      if (codigo === 'SENHA_FRACA') return falhar('A senha ainda não cumpre todas as regras da lista.', senha);
      return falhar(corpo.erro || 'Não foi possível aceitar o convite agora. Tente de novo em instantes.');
    });
    atualizar();
  }

  async function abrir() {
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return estado('invalido');
    let resposta, corpo = {};
    try {
      // A API confere a origem pelo Referer da mesma origem (sem o fragmento, que nunca é enviado).
      resposta = await fetch(`/v1/web/convites/${encodeURIComponent(token)}`, { credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin', headers: { Accept: 'application/json' } });
      corpo = await resposta.json().catch(() => ({}));
    } catch { return erroDeRede(abrir); }
    if (resposta.status === 404) return estado('invalido');
    if (!resposta.ok) return erroDeRede(abrir);
    if (corpo.estado === 'valido') return formulario(corpo);
    return estado(corpo.substituido ? 'substituido' : corpo.estado, corpo);
  }

  // Idioma: ?lang, a escolha salva (a mesma da tela de entrada) ou o do navegador.
  function idioma(novo, { lembrar = true } = {}) {
    const i = i18n();
    if (!i) return;
    i.definir(novo, { lembrar });
    document.querySelectorAll('[data-convite-idioma]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.conviteIdioma === i.idioma())));
    traduzir();
  }
  // Voltar ao português: o i18n.js devolve o texto original de cada nó traduzido.
  document.querySelectorAll('[data-convite-idioma]').forEach((b) => b.addEventListener('click', () => idioma(b.dataset.conviteIdioma)));
  i18n()?.iniciar();
  // O idioma de chegada não vira escolha salva; só o clique em PT/ES salva.
  idioma(i18n()?.inicial() || 'pt-BR', { lembrar: false });
  abrir();
})();
