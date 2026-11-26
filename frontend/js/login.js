// Entrada somente pela conta do SUAP: o botao leva a tela de login do proprio
// suap.ifrn.edu.br e o SUAP devolve a pessoa para ca.
const erro = document.getElementById('loginError');
const botao = document.getElementById('suapButton');
let configurado = true;

const MENSAGENS = {
  state: 'Não foi possível concluir o login. Tente novamente.',
  suap: 'O SUAP não concluiu o login. Tente novamente em instantes.',
  'nao-configurado': 'O login com o SUAP ainda não foi configurado neste servidor. Avise o responsável pelo sistema.',
  dados: 'Não foi possível ler seus dados no SUAP.'
};

function mostrarErro(msg) {
  erro.textContent = msg;
  erro.hidden = false;
}

botao.addEventListener('click', () => {
  if (!configurado) {
    mostrarErro(MENSAGENS['nao-configurado']);
    return;
  }
  botao.disabled = true;
  window.location.href = '/api/auth/suap';
});

// Voltar pelo navegador reativa o botao.
window.addEventListener('pageshow', () => { botao.disabled = false; });

// Quem ja esta logado vai direto para a lista.
fetch('/api/auth/me', { credentials: 'same-origin' })
  .then(async r => {
    await r.text(); // consome a resposta para a conexao ser liberada
    if (r.ok) window.location.replace('lista.html');
  })
  .catch(() => {});

const params = new URLSearchParams(location.search);
if (params.get('sessao') === 'expirada') mostrarErro('Sua sessão expirou. Entre novamente.');
const motivo = params.get('login');
if (MENSAGENS[motivo]) mostrarErro(MENSAGENS[motivo]);

fetch('/api/auth/metodos', { credentials: 'same-origin' })
  .then(r => (r.ok ? r.json() : Promise.reject(new Error())))
  .then(({ suap }) => {
    configurado = suap;
    if (!suap) mostrarErro(MENSAGENS['nao-configurado']);
  })
  .catch(() => mostrarErro('Não foi possível conectar ao servidor.'));
