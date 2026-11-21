const express = require('express');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const suap = require('../services/suap');
const { emitirSessao, encerrarSessao, exigirLogin } = require('../middleware/auth');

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

// POST /api/auth/login  { matricula, senha }  -> valida no SUAP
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

    const [rows] = await pool.query(
      `SELECT u.*, a.matricula IS NOT NULL AS admin
         FROM usuarios u LEFT JOIN administradores a ON a.matricula = u.matricula
        WHERE u.matricula = ?`,
      [dados.matricula]
    );

    emitirSessao(res, rows[0]);
    res.json({ usuario: dadosPublicos(rows[0]) });
  } catch (err) {
    if (err instanceof suap.ErroSuap) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Erro no login:', err.message);
    res.status(500).json({ error: 'Erro ao fazer login.' });
  }
});

router.post('/logout', (req, res) => {
  encerrarSessao(res);
  res.json({ message: 'Sessao encerrada.' });
});

router.get('/me', exigirLogin, (req, res) => {
  res.json({ usuario: dadosPublicos(req.usuario) });
});

module.exports = router;
