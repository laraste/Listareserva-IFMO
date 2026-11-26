const jwt = require('jsonwebtoken');
const config = require('../config');
const pool = require('../db');
const { papelDe, ehProfessor } = require('../services/usuarios');
const { ErroApp, rota } = require('../lib/erros');

const COOKIE = 'sessao_reserva';

function opcoesCookie(maxAge) {
  return { httpOnly: true, sameSite: 'lax', secure: config.producao, path: '/', ...(maxAge && { maxAge }) };
}

// "v" permite invalidar sessoes antigas (logout).
function emitirSessao(res, usuario) {
  const token = jwt.sign({ uid: usuario.id, v: usuario.sessao_versao }, config.jwtSecret, {
    expiresIn: `${config.sessaoHoras}h`
  });
  res.cookie(COOKIE, token, opcoesCookie(config.sessaoHoras * 3600 * 1000));
}

function encerrarSessao(res) {
  res.clearCookie(COOKIE, opcoesCookie());
}

// Usuario dono do cookie, ou null. O papel e relido a cada requisicao, entao o
// acesso pode ser revogado na hora.
async function usuarioDaSessao(req) {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch (_) {
    return null;
  }
  const [rows] = await pool.query(
    `SELECT u.id, u.matricula, u.nome, u.campus, u.curso, u.foto_url, u.tipo_usuario,
            u.sessao_versao, p.papel AS papel_banco
       FROM usuarios u LEFT JOIN papeis p ON p.matricula = u.matricula
      WHERE u.id = ?`,
    [payload.uid]
  );
  const u = rows[0];
  if (!u || u.sessao_versao !== payload.v) return null;
  const papel = papelDe(u.matricula, u.papel_banco);
  return { ...u, papel, professor: ehProfessor(u, papel) };
}

const exigirLogin = rota(async (req, res, next) => {
  const usuario = await usuarioDaSessao(req);
  if (!usuario) {
    const tinhaCookie = Boolean(req.cookies?.[COOKIE]);
    if (tinhaCookie) encerrarSessao(res);
    throw new ErroApp(401, tinhaCookie ? 'Sessão expirada. Entre novamente.' : 'Faça login para continuar.');
  }
  req.usuario = usuario;
  next();
});

// O administrador pode tudo; os demais papeis precisam estar na lista.
const exigirPapel = (...papeis) => (req, res, next) => {
  const papel = req.usuario?.papel;
  if (papel === 'admin' || papeis.includes(papel)) return next();
  next(new ErroApp(403, 'Você não tem acesso a esta área.'));
};

module.exports = { emitirSessao, encerrarSessao, usuarioDaSessao, exigirLogin, exigirPapel };
