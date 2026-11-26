// Entrada somente pelo SUAP (OAuth2 Authorization Code). Este sistema nunca
// recebe a senha.
const express = require('express');
const crypto = require('crypto');
const pool = require('../db');
const config = require('../config');
const suap = require('../services/suap');
const usuarios = require('../services/usuarios');
const prioridades = require('../services/prioridades');
const { diasDeContraturno } = require('../lib/horarios');
const { emitirSessao, encerrarSessao, usuarioDaSessao, exigirLogin } = require('../middleware/auth');
const { rota } = require('../lib/erros');

const router = express.Router();
const COOKIE_STATE = 'suap_oauth_state';

// A tela inicial avisa se o login ainda nao foi configurado no servidor.
router.get('/metodos', (req, res) => {
  res.json({ suap: config.suapOAuthAtivo });
});

// GET /api/auth/suap -> manda o navegador para a tela de login do SUAP
router.get('/suap', (req, res) => {
  if (!config.suapOAuthAtivo) return res.redirect('/index.html?login=nao-configurado');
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
router.get('/suap/callback', rota(async (req, res) => {
  const esperado = req.cookies?.[COOKIE_STATE];
  res.clearCookie(COOKIE_STATE, { path: '/' });
  const falhar = (motivo, erro) => {
    if (erro) console.warn('Login SUAP:', erro.message || String(erro).slice(0, 200));
    res.redirect(`/index.html?login=${motivo}`);
  };

  if (!config.suapOAuthAtivo) return falhar('nao-configurado');
  // Parametro padrao do OAuth2 quando a pessoa recusa ou o SUAP falha.
  if (req.query.error) return falhar('suap', req.query.error);

  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  if (!code || !state || state !== esperado) return falhar('state', 'state inválido');

  try {
    const dados = await suap.trocarCodigo(code);
    const usuario = await usuarios.salvarDoSuap(dados);
    if (dados.horarios) {
      // Uma falha aqui nao impede a entrada.
      await prioridades.atualizarContraturno(dados.matricula, dados.nome, diasDeContraturno(dados.horarios))
        .catch(err => console.error('Contraturno não atualizado:', err.message));
    }
    emitirSessao(res, usuario);
    res.redirect('/lista.html');
  } catch (err) {
    falhar(err instanceof suap.ErroSuap ? 'suap' : 'dados', err);
  }
}));

// Encerra a sessao em todos os dispositivos.
router.post('/logout', rota(async (req, res) => {
  const usuario = await usuarioDaSessao(req);
  if (usuario) {
    await pool.query('UPDATE usuarios SET sessao_versao = sessao_versao + 1 WHERE id = ?', [usuario.id]);
  }
  encerrarSessao(res);
  res.json({ message: 'Sessão encerrada.' });
}));

router.get('/me', exigirLogin, (req, res) => {
  const u = req.usuario;
  res.json({
    usuario: {
      matricula: u.matricula,
      nome: u.nome,
      campus: u.campus,
      curso: u.curso,
      foto_url: u.foto_url,
      tipo_usuario: u.tipo_usuario,
      papel: u.papel,
      professor: u.professor
    }
  });
});

module.exports = router;
