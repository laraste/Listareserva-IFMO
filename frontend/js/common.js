// Funcoes compartilhadas pelas paginas do Reserva IFRN.
// A sessao fica em um cookie httpOnly: o JavaScript nunca ve a senha nem o token.
// Esta pagina nao usa scripts nem estilos embutidos no HTML (politica CSP).

(function () {
  const NOMES_REFEICAO = { almoco: 'Almoço', jantar: 'Jantar' };
  const ICONES_REFEICAO = { almoco: 'bx-sun', jantar: 'bx-moon' };
  const SITUACOES = { confirmada: 'Confirmada', espera: 'Em espera', cancelada: 'Cancelada' };
  const PAPEIS = { admin: 'Administração', setor: 'Serviço Social / Setor', cantina: 'Cantina', professor: 'Docente' };
  const CATEGORIAS = {
    auxilio_alimentacao: 'Auxílio alimentação', bolsista: 'Bolsista',
    gremista: 'Grêmio', contraturno: 'Contraturno'
  };
  const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  // "1,3" ou [1, 3] -> "Seg, Qua"
  const nomesDosDias = (dias) => String(dias ?? '').split(',').filter(Boolean)
    .map(d => DIAS_CURTOS[Number(d)]).join(', ');

  function esc(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  const etiqueta = (classe, texto) => `<span class="chip ${esc(classe)}">${esc(texto)}</span>`;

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

    if (resp.status === 401) {
      window.location.href = 'index.html?sessao=expirada';
      throw new Error('Sessão expirada.');
    }
    if (!resp.ok) {
      const erro = new Error(dados?.error || 'Erro inesperado. Tente novamente.');
      erro.status = resp.status;
      erro.dados = dados;
      throw erro;
    }
    return dados;
  }

  // ---- aviso rapido ----
  let toastTimer;
  function toast(mensagem, tipo = 'info') {
    let el = document.getElementById('toastGlobal');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toastGlobal';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = mensagem;
    el.className = tipo === 'erro' ? 'toast erro' : 'toast';
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
  }

  // ---- janela de confirmacao / formulario ----
  // campos: [{ nome, rotulo, tipo, valor, opcoes, obrigatorio, minimo }]
  // Devolve um objeto com os valores, ou null se a pessoa desistir.
  function perguntar({ titulo, texto = '', campos = [], confirmar = 'Confirmar', perigo = false, soFechar = false }) {
    const dialogo = document.createElement('dialog');
    const controle = (c) => {
      const attrs = `name="${esc(c.nome)}" ${c.obrigatorio ? 'required' : ''}`;
      if (c.opcoes) {
        return `<select ${attrs}>${c.opcoes.map(([v, r]) =>
          `<option value="${esc(v)}" ${v === (c.valor ?? '') ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>`;
      }
      return `<input ${attrs} type="${c.tipo || 'text'}" value="${esc(c.valor ?? '')}"
        ${c.minimo !== undefined ? `min="${esc(c.minimo)}"` : ''} ${c.maximo ? `maxlength="${c.maximo}"` : ''}>`;
    };
    dialogo.innerHTML = `
      <form method="dialog">
        <h2>${esc(titulo)}</h2>
        ${texto ? `<p class="muted">${esc(texto)}</p>` : ''}
        ${campos.map(c => `<label class="field"><span>${esc(c.rotulo)}</span>${controle(c)}</label>`).join('')}
        <div class="actions">
          ${soFechar ? '' : '<button type="button" class="button secondary" data-voltar>Voltar</button>'}
          <button type="submit" class="button ${perigo ? 'danger' : ''}" value="ok">${esc(confirmar)}</button>
        </div>
      </form>`;
    document.body.appendChild(dialogo);
    dialogo.querySelector('[data-voltar]')?.addEventListener('click', () => dialogo.close());

    return new Promise((resolver) => {
      dialogo.addEventListener('close', () => {
        const ok = dialogo.returnValue === 'ok';
        const valores = Object.fromEntries(new FormData(dialogo.querySelector('form')));
        dialogo.remove();
        resolver(ok ? valores : null);
      });
      dialogo.showModal();
    });
  }

  // Atalhos: confirmacao simples (devolve true/false) e aviso com um botao.
  async function confirmar(titulo, texto, rotulo = 'Confirmar', perigo = false) {
    return Boolean(await perguntar({ titulo, texto, confirmar: rotulo, perigo }));
  }
  const avisar = (titulo, texto) => perguntar({ titulo, texto, confirmar: 'Fechar', soFechar: true });

  function dataBonita(iso) {
    if (!iso) return '';
    const [a, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
  }

  const horaBonita = (hhmm) => String(hhmm || '').slice(0, 5).replace(':', 'h');

  // Data de hoje no fuso do campus ("2026-11-26")
  const hojeIso = () =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Fortaleza' }).format(new Date());

  function paginador(el, { pagina, paginas, total }, irPara) {
    el.innerHTML = paginas <= 1 ? '' : `
      <span>Página ${pagina} de ${paginas}${total !== undefined ? ` · ${total} registro(s)` : ''}</span>
      <button type="button" class="button secondary" data-p="${pagina - 1}" ${pagina <= 1 ? 'disabled' : ''}>Anterior</button>
      <button type="button" class="button secondary" data-p="${pagina + 1}" ${pagina >= paginas ? 'disabled' : ''}>Próxima</button>`;
    el.querySelectorAll('[data-p]').forEach(b =>
      b.addEventListener('click', () => irPara(Number(b.dataset.p))));
  }

  // Foto do SUAP com a inicial do nome como reserva.
  function avatar(usuario, classe = '') {
    const inicial = document.createElement('span');
    inicial.className = `avatar ${classe}`;
    inicial.textContent = (usuario.nome || '?').trim().charAt(0).toUpperCase();
    if (!usuario.foto_url) return inicial;
    const img = document.createElement('img');
    img.className = inicial.className;
    img.alt = '';
    img.addEventListener('error', () => img.replaceWith(inicial));
    img.src = usuario.foto_url;
    return img;
  }

  async function sair() {
    if (!await confirmar('Sair da conta?', 'O acesso será encerrado em todos os seus aparelhos. Em computador compartilhado, saia também do SUAP.', 'Sair')) return;
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch (_) {}
    window.location.href = 'index.html';
  }

  // O menu existe em um unico lugar.
  function montarMenu(usuario) {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    const atual = location.pathname.split('/').pop() || 'lista.html';
    const pode = (...papeis) => usuario.papel === 'admin' || papeis.includes(usuario.papel);
    const itens = [
      ['lista.html', 'bx-food-menu', 'Reservar', true],
      ['posicao.html', 'bx-list-ol', 'Minha posição', true],
      ['perfil.html', 'bx-user', 'Perfil', true],
      ['professor.html', 'bx-chalkboard', 'Lista do docente', usuario.professor || pode('setor')],
      ['cantina.html', 'bx-check-square', 'Cantina', pode('setor', 'cantina')],
      ['admin.html', 'bx-shield-quarter', 'Administração', pode('setor')]
    ];
    sidebar.innerHTML = `
      <a href="lista.html" class="brand">
        <img src="img/mascote-pequeno.webp" alt="" width="42" height="38">
        <span>Reserva <small>IFRN</small></span>
      </a>
      <nav class="navigation" aria-label="Navegação principal">
        ${itens.filter(i => i[3]).map(([href, icone, rotulo]) => `
          <a href="${href}" class="nav-link ${href === atual ? 'active' : ''}" ${href === atual ? 'aria-current="page"' : ''}>
            <i class="bx ${icone}" aria-hidden="true"></i><span>${rotulo}</span></a>`).join('')}
      </nav>
      <div class="sidebar-bottom">
        <a href="privacidade.html">Privacidade e seus dados</a>
        <div class="sidebar-user">
          <div><strong>${esc(usuario.nome)}</strong>
            <small>${esc(PAPEIS[usuario.papel] || `Matrícula ${usuario.matricula}`)}</small></div>
          <button type="button" class="link-button" data-sair>Sair</button>
        </div>
      </div>`;
    sidebar.querySelector('.sidebar-user').prepend(avatar(usuario));
    sidebar.querySelector('[data-sair]').addEventListener('click', sair);

    const botao = document.getElementById('mobileMenu');
    if (!botao) return;
    const alternar = (aberto) => {
      sidebar.classList.toggle('sidebar-open', aberto);
      botao.setAttribute('aria-expanded', String(aberto));
      botao.setAttribute('aria-label', aberto ? 'Fechar menu' : 'Abrir menu');
    };
    botao.addEventListener('click', () => alternar(!sidebar.classList.contains('sidebar-open')));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') alternar(false); });
    document.addEventListener('click', e => {
      if (!sidebar.contains(e.target) && !botao.contains(e.target)) alternar(false);
    });
  }

  function preencherData() {
    const el = document.getElementById('currentDate');
    if (!el) return;
    el.textContent = new Intl.DateTimeFormat('pt-BR', {
      weekday: 'short', day: '2-digit', month: 'short', timeZone: 'America/Fortaleza'
    }).format(new Date()).replace(/\./g, '');
  }

  // Garante login, monta o menu e (opcionalmente) exige um papel.
  async function iniciarPagina({ papeis, docente = false } = {}) {
    preencherData();
    const { usuario } = await api('/api/auth/me');
    const liberado = !papeis || usuario.papel === 'admin' || papeis.includes(usuario.papel) ||
      (docente && usuario.professor);
    if (!liberado) {
      window.location.href = 'lista.html';
      throw new Error('Acesso restrito.');
    }
    montarMenu(usuario);
    return usuario;
  }

  window.Reserva = {
    api, esc, etiqueta, toast, perguntar, confirmar, avisar, iniciarPagina, sair, avatar, paginador,
    dataBonita, horaBonita, hojeIso, nomesDosDias, NOMES_REFEICAO, ICONES_REFEICAO, SITUACOES, PAPEIS,
    CATEGORIAS, DIAS_CURTOS
  };
})();
