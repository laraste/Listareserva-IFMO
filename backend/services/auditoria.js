// Quem fez o que: acoes administrativas e historico de cada reserva.
const pool = require('../db');
const { agoraSql } = require('../lib/datas');

async function registrarLog(req, acao, detalhes, conn = pool) {
  await conn.query(
    'INSERT INTO logs_admin (admin_matricula, acao, detalhes, ip, criado_em) VALUES (?, ?, ?, ?, ?)',
    [req.usuario.matricula, acao, detalhes ? String(detalhes).slice(0, 500) : null,
      req.ip ? String(req.ip).slice(0, 45) : null, agoraSql()]
  );
}

async function registrarEvento(conn, reservaIds, evento, matricula, detalhes = null) {
  const ids = [].concat(reservaIds);
  if (ids.length === 0) return;
  const quando = agoraSql();
  const texto = detalhes ? String(detalhes).slice(0, 255) : null;
  await conn.query(
    'INSERT INTO reserva_eventos (reserva_id, evento, por_matricula, detalhes, criado_em) VALUES ?',
    [ids.map(id => [id, evento, matricula, texto, quando])]
  );
}

module.exports = { registrarLog, registrarEvento };
