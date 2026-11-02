// Tela de entrada depois do convite (convite.html): quem aceitou o convite e
// não entrou direto, ou abriu um convite já usado, chega aqui com o e-mail
// preenchido. O e-mail vem pelo sessionStorage da aba (nunca pela URL, que
// iria para logs) e é usado uma vez só.
(() => {
  'use strict';
  let email = null;
  try { email = sessionStorage.getItem('bopra-entrada-email'); sessionStorage.removeItem('bopra-entrada-email'); } catch { return; }
  if (!email) return;
  const preencher = () => {
    const campo = document.getElementById('login-email');
    if (!campo || campo.value) return;
    campo.value = email;
    document.getElementById('login-password')?.focus();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', preencher, { once: true }); else preencher();
})();
