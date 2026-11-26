const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const config = require('../config');
const suap = require('../services/suap');
const { emitirSessao, encerrarSessao, exigirLogin, ehAdmin } = require('../middleware/auth');

const router = express.Router();

// Freia tentativas em massa de senha (por IP)
const limitarLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas tentativas de login. Aguarde alguns minutos.' }
});

function dadosPublicos(u) {
  return {
    id: u.id,
    matricula: u.matricula,
    nome: u.nome,
    email: u.email,
    campus: u.campus,
    curso: u.curso,
    foto_url: u.foto_url,
    tipo_usuario: u.tipo_usuario,
    admin: !!u.admin
  };
}

// Grava/atualiza o cadastro local e devolve o usuario com a flag de admin
// (que vem so da configuracao, nunca de cadastro manual).
async function salvarUsuario(dados) {
  await pool.query(
    `INSERT INTO usuarios (matricula, nome, email, campus, curso, foto_url, tipo_usuario, ultimo_login)
     VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE
       nome = VALUES(nome), email = VALUES(email), campus = VALUES(campus),
       curso = COALESCE(VALUES(curso), curso), foto_url = VALUES(foto_url),
       tipo_usuario = VALUES(tipo_usuario), ultimo_login = NOW()`,
    [dados.matricula, dados.nome, dados.email, dados.campus, dados.curso,
      dados.foto_url, dados.tipo_usuario]
  );

  const [rows] = await pool.query('SELECT * FROM usuarios WHERE matricula = ?', [dados.matricula]);
  return { ...rows[0], admin: ehAdmin(rows[0].matricula) };
}

// POST /api/auth/login  { matricula, senha }  -> valida no SUAP
// Caminho de reserva (usado quando o login com SUAP nao esta configurado e
// nos testes); a tela principal usa o botao OAuth2 abaixo.
router.post('/login', limitarLogin, async (req, res) => {
  const matricula = String(req.body?.matricula || '').trim();
  const senha = String(req.body?.senha || '');

  if (!matricula || !senha) {
    return res.status(400).json({ error: 'Informe matricula e senha do SUAP.' });
  }
  if (matricula.length > 30 || senha.length > 200) {
    return res.status(400).json({ error: 'Dados invalidos.' });
  }

  try {
    const dados = await suap.autenticar(matricula, senha);
    const usuario = await salvarUsuario(dados);
    emitirSessao(res, usuario);
    res.json({ usuario: dadosPublicos(usuario) });
  } catch (err) {
    if (err instanceof suap.ErroSuap) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Erro no login:', err.message);
    res.status(500).json({ error: 'Erro ao fazer login.' });
  }
});

// ---------------------------------------------------------------
// Login com botao "Entrar com o SUAP" (OAuth2 Authorization Code)
// ---------------------------------------------------------------

const COOKIE_STATE = 'suap_oauth_state';

// GET /api/auth/suap -> manda o navegador para a tela de login do SUAP
router.get('/suap', (req, res) => {
  if (!config.suapOAuthAtivo) {
    return res.status(503).json({ error: 'Login com o SUAP nao esta configurado no servidor.' });
  }
  const state = crypto.randomBytes(24).toString('hex');
  res.cookie(COOKIE_STATE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.producao,
    maxAge: 10 * 60 * 1000,
    path: '/'
  });
  res.redirect(suap.urlDeAutorizacao(state));
});

// GET /api/auth/suap/callback?code=&state= -> volta do SUAP e cria a sessao
router.get('/suap/callback', async (req, res) => {
  const falhar = (erro, motivo) => {
    res.clearCookie(COOKIE_STATE, { path: '/' });
    res.redirect(`/index.html?login=${motivo}`);
    if (erro) console.warn('Login SUAP (OAuth2):', erro.message || erro);
  };

  if (!config.suapOAuthAtivo) return falhar(null, 'nao-configurado');
  if (req.query.erro) return falhar(req.query.error_description || req.query.erro, 'suap');

  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  if (!code || !state || state !== req.cookies?.[COOKIE_STATE]) {
    return falhar('state invalido', 'state');
  }
  res.clearCookie(COOKIE_STATE, { path: '/' });

  try {
    const dados = await suap.trocarCodigo(code);
    if (!dados.matricula) return falhar('sem matricula', 'dados');
    const usuario = await salvarUsuario(dados);
    emitirSessao(res, usuario);
    res.redirect('/lista.html');
  } catch (err) {
    falhar(err, 'suap');
  }
});

// GET /api/auth/suap/disponivel -> o front decide se mostra so o botao
router.get('/suap/disponivel', (req, res) => {
  res.json({
    disponivel: config.suapOAuthAtivo,
    authorize_url: config.suapOAuthAtivo ? '/api/auth/suap' : null
  });
});

router.post('/logout', (req, res) => {
  encerrarSessao(res);
  res.json({ message: 'Sessao encerrada.' });
});

router.get('/me', exigirLogin, (req, res) => {
  res.json({ usuario: dadosPublicos(req.usuario) });
});

module.exports = router;
