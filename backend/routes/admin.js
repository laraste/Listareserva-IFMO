const express = require('express');
const router = express.Router();
const pool = require('../db');

// Monta a lista de reservas de um tipo, cortada no limite disponivel
async function listarSelecionadas(tipo, limite) {
  const [reservas] = await pool.query(
    `
    SELECT r.tipo_refeicao, u.nome, u.matricula, u.prioridade
      FROM reservas r
      INNER JOIN usuarios u ON u.id = r.usuario_id
     WHERE r.tipo_refeicao = ? AND r.status = 'confirmada'
     ORDER BY u.prioridade = 'sim' DESC, r.id ASC`,
    [tipo]
  );
  return {
    total: reservas.length,
    selecionados: reservas.slice(0, limite)
  };
}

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

// GET /api/admin/relatorio → relatorio por tipo de refeicao
router.get('/relatorio', async (req, res) => {
  try {
    const [config] = await pool.query(
      'SELECT refeicoes_disponiveis FROM configuracao WHERE id = 1'
    );
    const limite = config[0]?.refeicoes_disponiveis || 0;

    const almoco = await listarSelecionadas('almoco', limite);
    const jantar = await listarSelecionadas('jantar', limite);

    res.json({
      refeicoes: limite,
      almoco,
      jantar
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao gerar relatorio' });
  }
});

module.exports = router;
