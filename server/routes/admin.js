const express = require('express');
const router = express.Router();
const pool = require('../db');

// POST /api/admin/login
router.post('/login', async (req, res) => {
  const { email, senha } = req.body;

  if (!email || !senha) {
    return res.status(400).json({ error: 'Email e senha sao obrigatorios' });
  }

  try {
    const [rows] = await pool.query(
      'SELECT id, email FROM administradores WHERE email = ? AND senha = ?',
      [email, senha]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Credenciais invalidas' });
    }
    res.json({ message: 'Login realizado com sucesso', admin: rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao fazer login' });
  }
});

// GET /api/admin/refeicoes
router.get('/refeicoes', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT refeicoes_disponiveis FROM configuracao WHERE id = 1'
    );
    res.json({ refeicoes: rows[0]?.refeicoes_disponiveis || 0 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar configuracao' });
  }
});

// PUT /api/admin/refeicoes
router.put('/refeicoes', async (req, res) => {
  const { quantidade } = req.body;

  if (quantidade === undefined || quantidade < 0) {
    return res.status(400).json({ error: 'Quantidade invalida' });
  }

  try {
    await pool.query(
      'UPDATE configuracao SET refeicoes_disponiveis = ? WHERE id = 1',
      [quantidade]
    );
    res.json({ message: 'Refeicoes atualizadas', refeicoes: quantidade });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao atualizar refeicoes' });
  }
});

// GET /api/admin/relatorio
router.get('/relatorio', async (req, res) => {
  try {
    const [reservas] = await pool.query(
      'SELECT * FROM usuarios ORDER BY prioridade = "sim" DESC, data_cadastro ASC'
    );
    const [config] = await pool.query(
      'SELECT refeicoes_disponiveis FROM configuracao WHERE id = 1'
    );
    const limite = config[0]?.refeicoes_disponiveis || 0;
    const selecionados = reservas.slice(0, limite);
    res.json({ total: reservas.length, refeicoes: limite, selecionados });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao gerar relatorio' });
  }
});

module.exports = router;
