const express = require('express');
const pool = require('../db');
const { exigirLogin, exigirAdmin } = require('../middleware/auth');
const { TIPOS, hoje, dataValida, anoValido } = require('../lib/datas');
const fila = require('../services/fila');

const router = express.Router();
router.use(exigirLogin, exigirAdmin);

const NOMES = { almoco: 'almoco', jantar: 'jantar' };

function dataOuHoje(valor) {
  if (!valor) return hoje();
  return dataValida(valor) ? valor : null;
}

// ---------------------------------------------
// Resumo e listas
// ---------------------------------------------

// GET /api/admin/resumo?data=YYYY-MM-DD
router.get('/resumo', async (req, res) => {
  const data = dataOuHoje(req.query.data);
  if (!data) return res.status(400).json({ error: 'Data invalida.' });
  try {
    res.json({ data, refeicoes: await fila.resumoDia(data) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao gerar o resumo.' });
  }
});

// GET /api/admin/reservas?data=&de=&ate=&ano=&tipo=&busca=&prioridade=&situacao=
router.get('/reservas', async (req, res) => {
  const { data, de, ate, tipo, busca, prioridade, situacao } = req.query;
  for (const d of [data, de, ate]) {
    if (d && !dataValida(d)) return res.status(400).json({ error: 'Data invalida.' });
  }
  const ano = req.query.ano ? anoValido(req.query.ano) : null;
  if (req.query.ano && !ano) return res.status(400).json({ error: 'Ano invalido.' });

  try {
    const reservas = await fila.consultar({
      data, de, ate, ano,
      tipo: TIPOS.includes(tipo) ? tipo : null,
      busca: busca ? String(busca).trim().slice(0, 60) : null,
      prioridade, situacao,
      limite: 5000
    });
    res.json({ reservas });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar reservas.' });
  }
});

// GET /api/admin/anos -> anos com reservas ou auxilios (para os filtros)
router.get('/anos', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT ano FROM (
         SELECT DISTINCT YEAR(data_reserva) AS ano FROM reservas
         UNION SELECT DISTINCT ano FROM auxilios
       ) x ORDER BY ano DESC`
    );
    const anos = rows.map(r => r.ano);
    const atual = Number(hoje().slice(0, 4));
    if (!anos.includes(atual)) anos.unshift(atual);
    res.json({ anos });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar anos.' });
  }
});

// DELETE /api/admin/reservas/:id -> cancela uma reserva
router.delete('/reservas/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Reserva invalida.' });
  try {
    const [r] = await pool.query(
      `UPDATE reservas SET status = 'cancelada', cancelada_em = NOW(), cancelada_por = ?
        WHERE id = ? AND status = 'ativa'`,
      [req.usuario.matricula, id]
    );
    if (r.affectedRows === 0) return res.status(404).json({ error: 'Reserva nao encontrada.' });
    await fila.registrarLog(req.usuario.matricula, 'cancelar_reserva', `reserva ${id}`);
    res.json({ message: 'Reserva cancelada.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao cancelar a reserva.' });
  }
});

// DELETE /api/admin/lista?data=&tipo= -> cancela todas as reservas ativas do dia/refeicao
router.delete('/lista', async (req, res) => {
  const { data, tipo } = req.query;
  if (!dataValida(data) || !TIPOS.includes(tipo)) {
    return res.status(400).json({ error: 'Informe data e refeicao validas.' });
  }
  try {
    const [r] = await pool.query(
      `UPDATE reservas SET status = 'cancelada', cancelada_em = NOW(), cancelada_por = ?
        WHERE data_reserva = ? AND tipo_refeicao = ? AND status = 'ativa'`,
      [req.usuario.matricula, data, tipo]
    );
    await fila.registrarLog(req.usuario.matricula, 'resetar_lista',
      `${tipo} ${data}: ${r.affectedRows} reservas canceladas`);
    res.json({ message: 'Lista cancelada.', canceladas: r.affectedRows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao cancelar a lista.' });
  }
});

// ---------------------------------------------
// Vagas
// ---------------------------------------------

// GET /api/admin/vagas?data=  -> vagas do dia + padroes
router.get('/vagas', async (req, res) => {
  const data = dataOuHoje(req.query.data);
  if (!data) return res.status(400).json({ error: 'Data invalida.' });
  try {
    const [padroes] = await pool.query(
      "SELECT chave, valor FROM configuracao WHERE chave LIKE 'vagas_padrao_%'"
    );
    const padrao = {};
    padroes.forEach(p => { padrao[p.chave.replace('vagas_padrao_', '')] = Number(p.valor); });
    res.json({ data, dia: await fila.vagasDoDia(data), padrao });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar vagas.' });
  }
});

function quantidadeValida(q) {
  return Number.isInteger(q) && q >= 0 && q <= 100000;
}

// PUT /api/admin/vagas  { data, almoco, jantar } -> vagas de um dia especifico
router.put('/vagas', async (req, res) => {
  const { data } = req.body || {};
  if (!dataValida(data)) return res.status(400).json({ error: 'Data invalida.' });
  const valores = {};
  for (const tipo of TIPOS) {
    const q = Number(req.body?.[NOMES[tipo]]);
    if (!quantidadeValida(q)) return res.status(400).json({ error: `Quantidade invalida para ${tipo}.` });
    valores[tipo] = q;
  }
  try {
    for (const tipo of TIPOS) {
      await pool.query(
        `INSERT INTO vagas_dia (data_ref, tipo_refeicao, quantidade) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE quantidade = VALUES(quantidade)`,
        [data, tipo, valores[tipo]]
      );
    }
    await fila.registrarLog(req.usuario.matricula, 'vagas_dia',
      `${data}: almoco=${valores.almoco}, jantar=${valores.jantar}`);
    res.json({ message: 'Vagas salvas.', data, dia: await fila.vagasDoDia(data) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao salvar vagas.' });
  }
});

// PUT /api/admin/vagas/padrao  { almoco, jantar } -> valor usado nos dias sem ajuste
router.put('/vagas/padrao', async (req, res) => {
  const valores = {};
  for (const tipo of TIPOS) {
    const q = Number(req.body?.[NOMES[tipo]]);
    if (!quantidadeValida(q)) return res.status(400).json({ error: `Quantidade invalida para ${tipo}.` });
    valores[tipo] = q;
  }
  try {
    for (const tipo of TIPOS) {
      await pool.query(
        `INSERT INTO configuracao (chave, valor) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE valor = VALUES(valor)`,
        [`vagas_padrao_${tipo}`, String(valores[tipo])]
      );
    }
    await fila.registrarLog(req.usuario.matricula, 'vagas_padrao',
      `almoco=${valores.almoco}, jantar=${valores.jantar}`);
    res.json({ message: 'Vagas padrao salvas.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao salvar vagas padrao.' });
  }
});

// ---------------------------------------------
// Auxilio estudantil (base da prioridade)
// ---------------------------------------------

// Mantem a foto de prioridade das reservas de hoje em diante coerente
// com o cadastro de auxilios.
async function sincronizarPrioridade(matricula) {
  await pool.query(
    `UPDATE reservas r
       JOIN usuarios u ON u.id = r.usuario_id
        SET r.prioridade = EXISTS (
              SELECT 1 FROM auxilios a
               WHERE a.matricula = u.matricula AND a.ativo = 1
                 AND a.ano = YEAR(r.data_reserva))
      WHERE u.matricula = ? AND r.data_reserva >= ?`,
    [matricula, hoje()]
  );
}

function matriculaValida(m) {
  return typeof m === 'string' && /^[A-Za-z0-9.\-]{3,20}$/.test(m);
}

// GET /api/admin/auxilios?ano=&busca=
router.get('/auxilios', async (req, res) => {
  const ano = req.query.ano ? anoValido(req.query.ano) : null;
  if (req.query.ano && !ano) return res.status(400).json({ error: 'Ano invalido.' });
  const busca = req.query.busca ? String(req.query.busca).trim().slice(0, 60) : '';

  const where = [];
  const params = [];
  if (ano) { where.push('a.ano = ?'); params.push(ano); }
  if (busca) {
    where.push('(a.matricula LIKE ? OR a.nome LIKE ? OR u.nome LIKE ?)');
    const like = `%${busca.replace(/[\\%_]/g, c => '\\' + c)}%`;
    params.push(like, like, like);
  }
  try {
    const [rows] = await pool.query(
      `SELECT a.id, a.matricula, COALESCE(u.nome, a.nome) AS nome, a.ano, a.tipo,
              a.observacao, a.ativo, a.criado_em
         FROM auxilios a LEFT JOIN usuarios u ON u.matricula = a.matricula
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY a.ano DESC, nome ASC LIMIT 2000`,
      params
    );
    res.json({ auxilios: rows.map(r => ({ ...r, ativo: !!r.ativo })) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar auxilios.' });
  }
});

// POST /api/admin/auxilios
//   { ano, tipo?, observacao?, itens: [{matricula, nome?}] }  (cadastro em lote)
router.post('/auxilios', async (req, res) => {
  const ano = anoValido(req.body?.ano);
  if (!ano) return res.status(400).json({ error: 'Informe um ano valido.' });
  const itens = Array.isArray(req.body?.itens) ? req.body.itens : [];
  if (itens.length === 0 || itens.length > 2000) {
    return res.status(400).json({ error: 'Informe de 1 a 2000 matriculas.' });
  }
  const tipo = String(req.body?.tipo || 'Auxilio alimentacao').trim().slice(0, 80);
  const observacao = req.body?.observacao ? String(req.body.observacao).trim().slice(0, 255) : null;

  const invalidas = itens.filter(i => !matriculaValida(String(i?.matricula || '').trim()));
  if (invalidas.length) {
    return res.status(400).json({
      error: `Matricula invalida: ${invalidas.slice(0, 5).map(i => i?.matricula).join(', ')}`
    });
  }

  try {
    for (const item of itens) {
      const matricula = String(item.matricula).trim();
      const nome = item.nome ? String(item.nome).trim().slice(0, 150) : null;
      await pool.query(
        `INSERT INTO auxilios (matricula, nome, ano, tipo, observacao, ativo, criado_por)
         VALUES (?, ?, ?, ?, ?, 1, ?)
         ON DUPLICATE KEY UPDATE ativo = 1, tipo = VALUES(tipo),
           nome = COALESCE(VALUES(nome), nome), observacao = VALUES(observacao)`,
        [matricula, nome, ano, tipo, observacao, req.usuario.matricula]
      );
      await sincronizarPrioridade(matricula);
    }
    await fila.registrarLog(req.usuario.matricula, 'cadastrar_auxilio',
      `${itens.length} matricula(s) para ${ano}`);
    res.status(201).json({ message: 'Auxilios cadastrados.', total: itens.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao cadastrar auxilios.' });
  }
});

// DELETE /api/admin/auxilios/:id
router.delete('/auxilios/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Registro invalido.' });
  try {
    const [rows] = await pool.query('SELECT matricula, ano FROM auxilios WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Registro nao encontrado.' });
    await pool.query('DELETE FROM auxilios WHERE id = ?', [id]);
    await sincronizarPrioridade(rows[0].matricula);
    await fila.registrarLog(req.usuario.matricula, 'remover_auxilio',
      `${rows[0].matricula} (${rows[0].ano})`);
    res.json({ message: 'Auxilio removido.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao remover auxilio.' });
  }
});

// ---------------------------------------------
// Administradores
// ---------------------------------------------

router.get('/administradores', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.matricula, u.nome, a.criado_em
         FROM administradores a LEFT JOIN usuarios u ON u.matricula = a.matricula
        ORDER BY a.criado_em`
    );
    res.json({ administradores: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar administradores.' });
  }
});

router.post('/administradores', async (req, res) => {
  const matricula = String(req.body?.matricula || '').trim();
  if (!matriculaValida(matricula)) return res.status(400).json({ error: 'Matricula invalida.' });
  try {
    await pool.query(
      'INSERT IGNORE INTO administradores (matricula, criado_por) VALUES (?, ?)',
      [matricula, req.usuario.matricula]
    );
    await fila.registrarLog(req.usuario.matricula, 'adicionar_admin', matricula);
    res.status(201).json({ message: 'Administrador adicionado.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao adicionar administrador.' });
  }
});

router.delete('/administradores/:matricula', async (req, res) => {
  const matricula = req.params.matricula;
  if (matricula === req.usuario.matricula) {
    return res.status(400).json({ error: 'Voce nao pode remover a si mesmo.' });
  }
  try {
    const [r] = await pool.query('DELETE FROM administradores WHERE matricula = ?', [matricula]);
    if (r.affectedRows === 0) return res.status(404).json({ error: 'Administrador nao encontrado.' });
    await fila.registrarLog(req.usuario.matricula, 'remover_admin', matricula);
    res.json({ message: 'Administrador removido.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao remover administrador.' });
  }
});

module.exports = router;
