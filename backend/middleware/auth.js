const jwt = require('jsonwebtoken');
const config = require('../config');
const pool = require('../db');

const COOKIE = 'sessao_reserva';

function emitirSessao(res, usuario) {
  const token = jwt.sign({ uid: usuario.id }, config.jwtSecret, {
    expiresIn: `${config.sessaoHoras}h`
  });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.producao,
    maxAge: config.sessaoHoras * 3600 * 1000,
    path: '/'
  });
}

function encerrarSessao(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

function ehAdmin(matricula) {
  return config.adminMatriculas.includes(String(matricula || '').trim());
}

// Carrega o usuario logado (ou responde 401). Confere no banco a cada
// requisicao, entao o acesso administrativo pode ser revogado no .env.
async function exigirLogin(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE];
    if (!token) return res.status(401).json({ error: 'Faca login para continuar.' });

    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch (_) {
      encerrarSessao(res);
      return res.status(401).json({ error: 'Sessao expirada. Entre novamente.' });
    }

    const [rows] = await pool.query(
      `SELECT u.id, u.matricula, u.nome, u.email, u.campus, u.curso, u.foto_url,
              u.tipo_usuario
         FROM usuarios u
        WHERE u.id = ?`,
      [payload.uid]
    );
    if (rows.length === 0) {
      encerrarSessao(res);
      return res.status(401).json({ error: 'Sessao invalida. Entre novamente.' });
    }
    req.usuario = { ...rows[0], admin: ehAdmin(rows[0].matricula) };
    next();
  } catch (err) {
    next(err);
  }
}

function exigirAdmin(req, res, next) {
  if (!req.usuario?.admin) {
    return res.status(403).json({ error: 'Acesso restrito ao setor de reservas.' });
  }
  next();
}

module.exports = { emitirSessao, encerrarSessao, exigirLogin, exigirAdmin, ehAdmin };
