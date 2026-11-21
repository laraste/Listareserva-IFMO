// Integracao com a API do SUAP IFRN.
// A senha do usuario so passa por aqui para ser enviada ao SUAP: nao e
// gravada, nao vai para log e nao e devolvida ao navegador.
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

// Autentica no SUAP e devolve os dados basicos do usuario.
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

  const auth = { Authorization: `Bearer ${access}`, Accept: 'application/json' };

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
    matricula: String(eu.identificacao || matricula).trim(),
    nome: eu.nome_usual || eu.nome || String(matricula),
    email: eu.email_preferencial || eu.email || eu.email_academico || null,
    campus: eu.campus || null,
    curso,
    foto_url: urlAbsoluta(eu.foto),
    tipo_usuario: eu.tipo_usuario || null
  };
}

module.exports = { autenticar, ErroSuap };
