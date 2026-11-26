// Integracao com a API do SUAP IFRN.
// A senha do usuario (ou o codigo OAuth2) so passa por aqui para ser enviado
// ao SUAP: nada e gravado, nada vai para log e nada e devolvido ao navegador.
const config = require('../config');

class ErroSuap extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

async function chamar(caminho, opcoes = {}) {
  let resp;
  try {
    resp = await fetch(config.suapUrl + caminho, {
      ...opcoes,
      signal: AbortSignal.timeout(12000)
    });
  } catch (err) {
    throw new ErroSuap(503, 'Nao foi possivel conectar ao SUAP. Tente novamente em instantes.');
  }
  return resp;
}

function urlAbsoluta(u) {
  if (!u) return null;
  return /^https?:\/\//i.test(u) ? u : config.suapUrl + (u.startsWith('/') ? u : '/' + u);
}

function cabecalhos(token) {
  return { Authorization: `Bearer ${token}`, Accept: 'application/json' };
}

// Le os dados basicos do usuario ja autenticado no SUAP.
async function carregarDados(auth) {
  const respEu = await chamar('/api/rh/eu/', { headers: auth });
  if (!respEu.ok) throw new ErroSuap(502, 'Nao foi possivel ler seus dados no SUAP.');
  const eu = await respEu.json();

  // Curso so existe para alunos; se falhar, segue sem o curso.
  let curso = null;
  try {
    const respAluno = await chamar('/api/ensino/meus-dados-aluno/', { headers: auth });
    if (respAluno.ok) curso = (await respAluno.json()).curso || null;
  } catch (_) { /* opcional */ }

  return {
    matricula: String(eu.identificacao || '').trim(),
    nome: eu.nome_usual || eu.nome || String(eu.identificacao || '').trim(),
    email: eu.email_preferencial || eu.email || eu.email_academico || null,
    campus: eu.campus || null,
    curso,
    foto_url: urlAbsoluta(eu.foto),
    tipo_usuario: eu.tipo_usuario || null
  };
}

// Autentica com matricula/senha e devolve os dados basicos do usuario.
async function autenticar(matricula, senha) {
  const resp = await chamar('/api/token/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ username: matricula, password: senha })
  });

  if (resp.status === 401 || resp.status === 400 || resp.status === 403) {
    throw new ErroSuap(401, 'Matricula ou senha incorretas.');
  }
  if (!resp.ok) {
    throw new ErroSuap(502, 'O SUAP esta indisponivel no momento. Tente novamente mais tarde.');
  }

  const { access } = await resp.json();
  if (!access) throw new ErroSuap(502, 'Resposta inesperada do SUAP.');

  return carregarDados(cabecalhos(access));
}

// URL onde o SUAP mostra a tela de login e pede autorizacao (OAuth2).
function urlDeAutorizacao(state) {
  const p = new URLSearchParams({
    response_type: 'code',
    client_id: config.suapClientId,
    redirect_uri: config.suapRedirectUri,
    scope: 'read',
    state
  });
  return `${config.suapUrl}/o/authorize/?${p.toString()}`;
}

// Troca o codigo de autorizacao pelo access token e devolve os dados do usuario.
async function trocarCodigo(code) {
  const corpo = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.suapRedirectUri,
    client_id: config.suapClientId,
    client_secret: config.suapClientSecret
  });

  const resp = await chamar('/o/token/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      Authorization: `Basic ${Buffer.from(`${config.suapClientId}:${config.suapClientSecret}`).toString('base64')}`
    },
    body: corpo.toString()
  });

  if (!resp.ok) {
    throw new ErroSuap(401, 'Nao foi possivel confirmar seu login no SUAP. Tente novamente.');
  }

  const { access } = await resp.json();
  if (!access) throw new ErroSuap(502, 'Resposta inesperada do SUAP.');

  return carregarDados(cabecalhos(access));
}

module.exports = { autenticar, urlDeAutorizacao, trocarCodigo, ErroSuap };
