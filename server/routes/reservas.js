const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET /api/reservas → listar reservas (limitadas pelas refeições disponíveis)
router.get('/', async (req, res) => {
  try {
    const [reservas] = await pool.query(
      'SELECT * FROM usuarios ORDER BY prioridade = "sim" DESC, data_cadastro ASC'
    );
    const [config] = await pool.query(
      'SELECT refeicoes_disponiveis FROM configuracao WHERE id = 1'
    );
    const limite = config[0]?.refeicoes_disponiveis || reservas.length;
    res.json({
      reservas: reservas.slice(0, limite),
      total: reservas.length,
      limite
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar reservas' });
  }
});

// GET /api/reservas/all → listar todas (admin)
router.get('/all', async (req, res) => {
  try {
    const [reservas] = await pool.query(
      'SELECT * FROM usuarios ORDER BY prioridade = "sim" DESC, data_cadastro ASC'
    );
    res.json(reservas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar reservas' });
  }
});

// POST /api/reservas → cadastrar nova reserva
router.post('/', async (req, res) => {
  const { nome, matricula, prioridade } = req.body;

  if (!nome || !matricula) {
    return res.status(400).json({ error: 'Nome e matrícula são obrigatórios' });
  }

  try {
    const [existe] = await pool.query(
      'SELECT id FROM usuarios WHERE matricula = ?', [matricula]
    );
    if (existe.length > 0) {
      return res.status(409).json({ error: 'Matrícula já cadastrada' });
    }

    const [result] = await pool.query(
      'INSERT INTO usuarios (nome, matricula, prioridade) VALUES (?, ?, ?)',
      [nome, matricula, prioridade || 'nao']
    );

    res.status(201).json({
      id: result.insertId,
      nome,
      matricula,
      prioridade: prioridade || 'nao'
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao cadastrar reserva' });
  }
});

// DELETE /api/reservas → resetar lista
router.delete('/', async (req, res) => {
  try {
    await pool.query('DELETE FROM usuarios');
    res.json({ message: 'Lista resetada com sucesso' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao resetar lista' });
  }
});

module.exports = router;
