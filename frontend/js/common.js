// Funcoes compartilhadas pelas paginas do Reserva IFRN.
// A sessao fica em um cookie httpOnly: o JavaScript nunca ve a senha nem o token.

(function () {
  const NOMES_REFEICAO = { almoco: 'Almoço', jantar: 'Jantar' };

  function esc(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  async function api(caminho, { method = 'GET', body } = {}) {
    let resp;
    try {
      resp = await fetch(caminho, {
        method,
        credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (_) {
      throw new Error('Não foi possível conectar ao servidor.');
    }

    let dados = null;
    try { dados = await resp.json(); } catch (_) { /* sem corpo */ }

    if (resp.status === 401 && !caminho.startsWith('/api/auth/login')) {
      window.location.href = 'index.html?sessao=expirada';
      throw new Error('Sessão expirada.');
    }
    if (!resp.ok) {
      const erro = new Error(dados?.error || 'Erro inesperado. Tente novamente.');
      erro.status = resp.status;
      throw erro;
    }
    return dados;
  }

  // ---- Toast ----
  let toastTimer;
  function toast(mensagem, tipo = 'info') {
    let el = document.getElementById('toastGlobal');
    if (!el) {
      const css = document.createElement('style');
      css.textContent = `
        #toastGlobal { position: fixed; right: 24px; bottom: 24px; z-index: 200;
          max-width: 380px; padding: 14px 18px; border-radius: 12px; font: 500 13px/1.5 Poppins, sans-serif;
          background: #174b38; color: #fff; box-shadow: 0 8px 30px rgba(23,75,56,.25); }
        #toastGlobal.erro { background: #9b2c2c; }
        #toastGlobal[hidden] { display: none; }`;
      document.head.appendChild(css);
      el = document.createElement('div');
      el.id = 'toastGlobal';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = mensagem;
    el.className = tipo === 'erro' ? 'erro' : '';
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
  }

  // ---- Menu lateral (mobile) ----
  function ligarMenu() {
    const sidebar = document.getElementById('sidebar');
    const botao = document.getElementById('mobileMenu');
    if (!sidebar || !botao) return;
    botao.addEventListener('click', () => {
      const aberto = sidebar.classList.toggle('sidebar-open');
      botao.setAttribute('aria-expanded', String(aberto));
      botao.setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
    });
  }

  function dataBonita(iso) {
    if (!iso) return '';
    const [a, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
  }

  function preencherData() {
    const el = document.getElementById('currentDate');
    if (!el) return;
    el.textContent = new Intl.DateTimeFormat('pt-BR', {
      weekday: 'short', day: '2-digit', month: 'short', timeZone: 'America/Fortaleza'
    }).format(new Date()).replace(/\./g, '');
  }

  async function sair() {
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch (_) {}
    window.location.href = 'index.html';
  }

  // Garante login, preenche a barra lateral e (opcionalmente) exige administrador.
  async function iniciarPagina({ admin = false } = {}) {
    ligarMenu();
    preencherData();

    const { usuario } = await api('/api/auth/me');

    // So a matricula configurada como administradora entra no painel.
    const eAdmin = usuario.admin === true;

    if (admin && !eAdmin) {
      window.location.href = 'lista.html';
      throw new Error('Acesso restrito.');
    }

    const bloco = document.querySelector('.sidebar-user');
    if (bloco) {
      const avatar = bloco.querySelector('.avatar');
      if (avatar) avatar.textContent = (usuario.nome || '?').trim().charAt(0).toUpperCase();
      const nome = bloco.querySelector('strong');
      if (nome) nome.textContent = usuario.nome;
      const detalhe = bloco.querySelector('small');
      if (detalhe) detalhe.textContent = eAdmin ? 'Setor de reservas' : `Matrícula ${usuario.matricula}`;
    }

    // Link do painel so para administradores
    const nav = document.querySelector('.navigation');
    if (nav && eAdmin && !nav.querySelector('a[href="admin.html"]')) {
      const link = document.createElement('a');
      link.href = 'admin.html';
      link.className = 'nav-link';
      link.innerHTML = '<i class="bx bx-shield-quarter"></i><span>Administração</span>';
      nav.appendChild(link);
    }

    return usuario;
  }

  window.Reserva = { api, esc, toast, iniciarPagina, sair, dataBonita, NOMES_REFEICAO };
})();
