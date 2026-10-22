const express = require('express');
const router = express.Router();
const pool = require('../db');

const TIPOS_VALIDOS = ['almoco', 'jantar'];

// Monta a query base: reservas + usuario
const QUERY_BASE = `
    SELECT r.id, r.tipo_refeicao, r.data_reserva, r.status,
           u.id AS usuario_id, u.nome, u.matricula, u.prioridade, u.data_cadastro
      FROM reservas r
      INNER JOIN usuarios u ON u.id = r.usuario_id
`;

// GET /api/reservas?tipo=almoco|jantar → listar reservas do dia (limitadas pelas refeicoes disponiveis)
router.get('/', async (req, res) => {
  try {
    const { tipo } = req.query;
    const filtro = TIPOS_VALIDOS.includes(tipo) ? ' WHERE r.tipo_refeicao = ?' : '';
    const params = filtro ? [tipo] : [];

    const [reservas] = await pool.query(
      QUERY_BASE + filtro + `
        ORDER BY r.status = 'confirmada' DESC,
                 u.prioridade = 'sim' DESC,
                 r.id ASC`,
      params
    );

    const [config] = await pool.query(
      'SELECT refeicoes_disponiveis FROM configuracao WHERE id = 1'
    );
    const limite = config[0]?.refeicoes_disponiveis || 0;

    // Aplica o limite por tipo de refeicao (fila de espera)
    const contagem = {};
    const selecionadas = reservas.filter(r => {
      if (r.status !== 'confirmada') return true;
      contagem[r.tipo_refeicao] = (contagem[r.tipo_refeicao] || 0) + 1;
      return contagem[r.tipo_refeicao] <= limite;
    });

    res.json({
      reservas: selecionadas,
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
      QUERY_BASE + `
        ORDER BY r.tipo_refeicao ASC,
                 r.status = 'confirmada' DESC,
                 u.prioridade = 'sim' DESC,
                 r.id ASC`
    );
    res.json(reservas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar reservas' });
  }
});

// POST /api/reservas → cadastrar usuario + reserva (almoco/jantar)
router.post('/', async (req, res) => {
  const { nome, matricula, prioridade, tipo_refeicao } = req.body;

  if (!nome || !matricula) {
    return res.status(400).json({ error: 'Nome e matricula sao obrigatorios' });
  }

  if (!TIPOS_VALIDOS.includes(tipo_refeicao)) {
    return res.status(400).json({ error: 'Tipo de refeicao invalido (almoco ou jantar)' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Busca ou cria o usuario pela matricula
    let [usuarios] = await conn.query(
      'SELECT id FROM usuarios WHERE matricula = ?', [matricula]
    );

    let usuarioId;
    if (usuarios.length > 0) {
      usuarioId = usuarios[0].id;
      await conn.query(
        'UPDATE usuarios SET nome = ?, prioridade = ? WHERE id = ?',
        [nome, prioridade || 'nao', usuarioId]
      );
    } else {
      const [result] = await conn.query(
        'INSERT INTO usuarios (nome, matricula, prioridade) VALUES (?, ?, ?)',
        [nome, matricula, prioridade || 'nao']
      );
      usuarioId = result.insertId;
    }

    // Verifica reserva duplicada para hoje
    const [duplicadas] = await conn.query(
      `SELECT id FROM reservas
        WHERE usuario_id = ? AND tipo_refeicao = ? AND data_reserva = CURDATE()`,
      [usuarioId, tipo_refeicao]
    );

    if (duplicadas.length > 0) {
      await conn.rollback();
      return res.status(409).json({ error: 'Reserva ja cadastrada para hoje nesta refeicao' });
    }

    const [result] = await conn.query(
      `INSERT INTO reservas (usuario_id, tipo_refeicao, data_reserva)
       VALUES (?, ?, CURDATE())`,
      [usuarioId, tipo_refeicao]
    );

    await conn.commit();

    res.status(201).json({
      id: result.insertId,
      usuario_id: usuarioId,
      nome,
      matricula,
      prioridade: prioridade || 'nao',
      tipo_refeicao
    });
  } catch (err) {
    await conn.rollback();
    console.error(err);
    res.status(500).json({ error: 'Erro ao cadastrar reserva' });
  } finally {
    conn.release();
  }
});

// DELETE /api/reservas → resetar lista (reservas + usuarios)
router.delete('/', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM reservas');
    await conn.query('DELETE FROM usuarios');
    await conn.commit();
    res.json({ message: 'Lista resetada com sucesso' });
  } catch (err) {
    await conn.rollback();
    console.error(err);
    res.status(500).json({ error: 'Erro ao resetar lista' });
  } finally {
    conn.release();
  }
});

module.exports = router;
