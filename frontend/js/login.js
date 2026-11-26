// Login com a conta do SUAP.
// Caminho principal: botao que manda o navegador para o SUAP (OAuth2).
// Caminho reserva: matricula + senha, validada pelo servidor (usado quando o
// OAuth2 ainda nao esta configurado ou quando o SUAP devolve o usuario aqui).
const form = document.getElementById('loginForm');
const erro = document.getElementById('loginError');
const botao = document.getElementById('loginButton');
const senha = document.getElementById('senha');
const botaoSuap = document.getElementById('suapButton');
const dicaSuap = document.getElementById('suapHint');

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

botaoSuap.addEventListener('click', () => {
  botaoSuap.disabled = true;
  window.location.href = '/api/auth/suap';
});

// Quem ja esta logado vai direto para a lista.
fetch('/api/auth/me', { credentials: 'same-origin' })
  .then(r => r.ok ? r.json() : null)
  .then(d => { if (d?.usuario) window.location.replace('lista.html'); })
  .catch(() => {});

const params = new URLSearchParams(location.search);
const MENSAGENS = {
  expirada: 'Sua sessão expirou. Entre novamente.',
  state: 'Não foi possível concluir o login. Tente novamente.',
  suap: 'O SUAP não respondeu ao login. Tente novamente em instantes.',
  'nao-configurado': 'O login com o SUAP ainda não está configurado no servidor.',
  dados: 'Não foi possível ler seus dados no SUAP.'
};

if (params.get('sessao') === 'expirada') mostrarErro(MENSAGENS.expirada);

// Decide entre o botao do SUAP e o formulario de matricula/senha.
fetch('/api/auth/suap/disponivel', { credentials: 'same-origin' })
  .then(r => (r.ok ? r.json() : { disponivel: false }))
  .catch(() => ({ disponivel: false }))
  .then(({ disponivel }) => {
    const motivo = params.get('login');
    if (motivo && MENSAGENS[motivo]) mostrarErro(MENSAGENS[motivo]);

    if (disponivel && !motivo) {
      botaoSuap.hidden = false;
      dicaSuap.hidden = false;
      form.hidden = true;
    } else {
      form.hidden = false;
      if (disponivel && motivo) {
        mostrarErro(`${MENSAGENS[motivo]} Você também pode entrar com matrícula e senha abaixo.`);
      }
    }
  });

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
