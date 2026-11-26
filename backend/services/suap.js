// Integracao com o SUAP IFRN por OAuth2.
// A pessoa digita a senha somente no site do SUAP. Este sistema recebe um codigo
// temporario, le os dados necessarios e descarta o token.
// Documentacao da API: https://suap.ifrn.edu.br/api/docs/
const config = require('../config');

class ErroSuap extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

async function chamar(caminho, opcoes = {}) {
  try {
    return await fetch(config.suapUrl + caminho, {
      signal: AbortSignal.timeout(12000),
      ...opcoes
    });
  } catch (_) {
    throw new ErroSuap(503, 'Não foi possível conectar ao SUAP. Tente novamente em instantes.');
  }
}

async function lerJson(resp) {
  try {
    return await resp.json();
  } catch (_) {
    throw new ErroSuap(502, 'Resposta inesperada do SUAP.');
  }
}

function urlAbsoluta(u) {
  if (!u) return null;
  return /^https?:\/\//i.test(u) ? u : config.suapUrl + (u.startsWith('/') ? u : '/' + u);
}

// Corta no tamanho da coluna do banco.
const limitar = (v, n) => (v ? String(v).slice(0, n) : null);

// Junta as paginas de uma lista da API ({ results, next }).
async function listar(caminho, opcoes) {
  const itens = [];
  for (let pagina = 1; pagina <= 5; pagina++) {
    const resp = await chamar(`${caminho}?page=${pagina}`, opcoes);
    if (!resp.ok) throw new ErroSuap(502, `O SUAP respondeu ${resp.status} em ${caminho}.`);
    const dados = await lerJson(resp);
    itens.push(...(dados.results || []));
    if (!dados.next) break;
  }
  return itens;
}

// Horarios de aula do periodo letivo mais recente, ou null se nao deu para ler
// (nesse caso o que ja estava gravado e mantido).
async function carregarHorarios(headers) {
  // Limite total curto: isto nao pode atrasar a entrada.
  const opcoes = { headers, signal: AbortSignal.timeout(8000) };
  try {
    const periodos = await listar('/api/ensino/meus-periodos-letivos/', opcoes);
    if (periodos.length === 0) return null;
    const ordem = p => p.ano_letivo * 10 + p.periodo_letivo;
    const atual = periodos.reduce((a, b) => (ordem(b) > ordem(a) ? b : a));
    const turmas = await listar(
      `/api/ensino/minhas-turmas-virtuais/${Number(atual.ano_letivo)}/${Number(atual.periodo_letivo)}/`, opcoes
    );
    return turmas.map(t => t.horarios_de_aula).filter(Boolean);
  } catch (err) {
    console.warn('Horário de aulas não lido do SUAP:', err.message);
    return null;
  }
}

// Le os dados basicos do usuario ja autenticado no SUAP.
async function carregarDados(token) {
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  const respEu = await chamar('/api/rh/eu/', { headers });
  if (!respEu.ok) throw new ErroSuap(502, 'Não foi possível ler seus dados no SUAP.');
  const eu = await lerJson(respEu);

  const matricula = String(eu.identificacao || '').trim();
  if (!matricula || matricula.length > 20) {
    throw new ErroSuap(502, 'Não foi possível ler sua matrícula no SUAP.');
  }
  const tipoUsuario = limitar(eu.tipo_usuario, 40);
  const aluno = config.tiposAluno.includes(String(tipoUsuario || '').trim().toLowerCase());

  // Curso e horario so existem para alunos; se falharem, a entrada continua.
  let curso = null;
  let horarios = null;
  if (aluno) {
    const lerCurso = async () => {
      const resp = await chamar('/api/ensino/meus-dados-aluno/', { headers });
      return resp.ok ? (await resp.json()).curso || null : null;
    };
    [curso, horarios] = await Promise.all([lerCurso().catch(() => null), carregarHorarios(headers)]);
  }

  return {
    matricula,
    nome: limitar(eu.nome_usual || eu.nome || matricula, 150),
    campus: limitar(eu.campus, 80),
    curso: limitar(curso, 200),
    foto_url: limitar(urlAbsoluta(eu.foto), 500),
    tipo_usuario: tipoUsuario,
    horarios
  };
}

// Endereco da tela de login/autorizacao do proprio SUAP.
function urlDeAutorizacao(state) {
  const p = new URLSearchParams({
    response_type: 'code',
    client_id: config.suapClientId,
    redirect_uri: config.suapRedirectUri,
    state
  });
  // Sem "scope", o SUAP usa os escopos padrao da aplicacao cadastrada.
  if (config.suapScope) p.set('scope', config.suapScope);
  return `${config.suapUrl}/o/authorize/?${p.toString()}`;
}

// Troca o codigo de autorizacao pelo token e devolve os dados do usuario.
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
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: corpo.toString()
  });

  if (!resp.ok) {
    throw new ErroSuap(401, `O SUAP recusou a confirmação do login (código ${resp.status}).`);
  }

  const dados = await lerJson(resp);
  if (!dados.access_token) throw new ErroSuap(502, 'Resposta inesperada do SUAP.');

  return carregarDados(dados.access_token);
}

module.exports = { urlDeAutorizacao, trocarCodigo, ErroSuap };
