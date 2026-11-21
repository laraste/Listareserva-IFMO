// Login com a conta do SUAP (validada pelo servidor).
const form = document.getElementById('loginForm');
const erro = document.getElementById('loginError');
const botao = document.getElementById('loginButton');
const senha = document.getElementById('senha');

function mostrarErro(msg) {
  erro.textContent = msg;
  erro.hidden = false;
}

document.getElementById('togglePassword').addEventListener('click', (e) => {
  const mostrando = senha.type === 'text';
  senha.type = mostrando ? 'password' : 'text';
  e.currentTarget.textContent = mostrando ? 'Mostrar' : 'Ocultar';
  e.currentTarget.setAttribute('aria-label', mostrando ? 'Mostrar senha' : 'Ocultar senha');
});

// Quem ja esta logado vai direto para a lista.
fetch('/api/auth/me', { credentials: 'same-origin' })
  .then(r => r.ok ? r.json() : null)
  .then(d => { if (d?.usuario) window.location.replace('lista.html'); })
  .catch(() => {});

if (new URLSearchParams(location.search).get('sessao') === 'expirada') {
  mostrarErro('Sua sessão expirou. Entre novamente.');
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  erro.hidden = true;

  const matricula = form.matricula.value.trim();
  if (!matricula || !senha.value) {
    mostrarErro('Informe sua matrícula e a senha do SUAP.');
    return;
  }

  botao.disabled = true;
  botao.firstChild.textContent = 'Entrando… ';
  try {
    const resp = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matricula, senha: senha.value })
    });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      mostrarErro(dados.error || 'Não foi possível entrar.');
      return;
    }
    senha.value = '';
    window.location.href = 'lista.html';
  } catch (_) {
    mostrarErro('Não foi possível conectar ao servidor.');
  } finally {
    botao.disabled = false;
    botao.firstChild.textContent = 'Entrar com o SUAP ';
  }
});
