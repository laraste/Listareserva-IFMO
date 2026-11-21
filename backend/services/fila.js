// Regras da fila de reservas.
//
// Para cada dia + refeicao, as reservas ATIVAS sao ordenadas por:
//   1) prioridade (quem tem auxilio vem primeiro)
//   2) hora em que a reserva foi feita
//   3) id (desempate)
// As primeiras "vagas" posicoes ficam CONFIRMADAS; o resto fica em ESPERA.
// Reservas canceladas nao ocupam posicao.
const pool = require('../db');
const { TIPOS } = require('../lib/datas');

// Consulta base: devolve cada reserva ja com posicao, vagas do dia e situacao.
// Os filtros internos (data/ano/tipo) so usam colunas da particao, entao nao
// alteram a posicao calculada. Os externos (usuario, busca...) sao aplicados depois.
function montarConsulta({
  usuarioId, data, de, ate, ano, tipo, busca, prioridade, situacao, limite
} = {}) {
  const interno = [];
  const pInterno = [];
  if (data) { interno.push('r.data_reserva = ?'); pInterno.push(data); }
  if (de) { interno.push('r.data_reserva >= ?'); pInterno.push(de); }
  if (ate) { interno.push('r.data_reserva <= ?'); pInterno.push(ate); }
  if (ano) { interno.push('r.data_reserva BETWEEN ? AND ?'); pInterno.push(`${ano}-01-01`, `${ano}-12-31`); }
  if (tipo) { interno.push('r.tipo_refeicao = ?'); pInterno.push(tipo); }

  const externo = [];
  const pExterno = [];
  if (usuarioId) { externo.push('t.usuario_id = ?'); pExterno.push(usuarioId); }
  if (busca) {
    externo.push('(t.nome LIKE ? OR t.matricula LIKE ?)');
    const like = `%${busca.replace(/[\\%_]/g, c => '\\' + c)}%`;
    pExterno.push(like, like);
  }
  if (prioridade === 'sim') externo.push('t.prioridade = 1');
  if (prioridade === 'nao') externo.push('t.prioridade = 0');
  if (['confirmada', 'espera', 'cancelada'].includes(situacao)) {
    externo.push('t.situacao = ?'); pExterno.push(situacao);
  }

  const sql = `
    SELECT * FROM (
      SELECT q.id, q.usuario_id, q.tipo_refeicao, q.data_reserva, q.prioridade,
             q.status, q.criada_em, q.posicao, q.vagas,
             u.nome, u.matricula, u.curso,
             CASE
               WHEN q.status = 'cancelada' THEN 'cancelada'
               WHEN q.posicao <= q.vagas THEN 'confirmada'
               ELSE 'espera'
             END AS situacao
        FROM (
          SELECT r.*,
                 IF(r.status = 'ativa', r.rn, NULL) AS posicao,
                 COALESCE(vd.quantidade, CAST(cfg.valor AS UNSIGNED), 0) AS vagas
            FROM (
              SELECT r.*,
                     ROW_NUMBER() OVER (
                       PARTITION BY r.data_reserva, r.tipo_refeicao, r.status
                       ORDER BY r.prioridade DESC, r.criada_em ASC, r.id ASC
                     ) AS rn
                FROM reservas r
               ${interno.length ? 'WHERE ' + interno.join(' AND ') : ''}
            ) r
            LEFT JOIN vagas_dia vd
                   ON vd.data_ref = r.data_reserva AND vd.tipo_refeicao = r.tipo_refeicao
            LEFT JOIN configuracao cfg
                   ON cfg.chave = CONCAT('vagas_padrao_', r.tipo_refeicao)
        ) q
        INNER JOIN usuarios u ON u.id = q.usuario_id
    ) t
    ${externo.length ? 'WHERE ' + externo.join(' AND ') : ''}
    ORDER BY t.data_reserva DESC, t.tipo_refeicao ASC,
             t.status = 'ativa' DESC, t.posicao ASC, t.id ASC
    ${limite ? 'LIMIT ' + Number(limite) : ''}`;

  return { sql, params: [...pInterno, ...pExterno] };
}

async function consultar(filtros) {
  const { sql, params } = montarConsulta(filtros);
  const [rows] = await pool.query(sql, params);
  return rows.map(r => ({
    ...r,
    prioridade: !!r.prioridade,
    posicao: r.posicao === null ? null : Number(r.posicao),
    vagas: Number(r.vagas)
  }));
}

// Vagas definidas para um dia (ajuste do dia ou padrao)
async function vagasDoDia(data) {
  const [rows] = await pool.query(
    `SELECT t.tipo AS tipo,
            COALESCE(vd.quantidade, CAST(cfg.valor AS UNSIGNED), 0) AS vagas,
            vd.quantidade IS NOT NULL AS ajustada
       FROM (SELECT 'almoco' AS tipo UNION ALL SELECT 'jantar') t
       LEFT JOIN vagas_dia vd ON vd.data_ref = ? AND vd.tipo_refeicao = t.tipo
       LEFT JOIN configuracao cfg ON cfg.chave = CONCAT('vagas_padrao_', t.tipo)`,
    [data]
  );
  const out = {};
  rows.forEach(r => { out[r.tipo] = { vagas: Number(r.vagas), ajustada: !!r.ajustada }; });
  return out;
}

// Totais do dia por refeicao
async function resumoDia(data) {
  const vagas = await vagasDoDia(data);
  const reservas = await consultar({ data });
  const resumo = {};
  for (const tipo of TIPOS) {
    const doTipo = reservas.filter(r => r.tipo_refeicao === tipo);
    const ativas = doTipo.filter(r => r.status === 'ativa');
    const v = vagas[tipo]?.vagas || 0;
    resumo[tipo] = {
      vagas: v,
      vagas_ajustada: !!vagas[tipo]?.ajustada,
      inscritos: ativas.length,
      confirmados: Math.min(ativas.length, v),
      espera: Math.max(ativas.length - v, 0),
      prioritarios: ativas.filter(r => r.prioridade).length,
      canceladas: doTipo.length - ativas.length
    };
  }
  return resumo;
}

// Prioridade = auxilio ativo cadastrado para o ano da data da reserva
async function temPrioridade(matricula, data, conn = pool) {
  const ano = Number(String(data).slice(0, 4));
  const [rows] = await conn.query(
    'SELECT 1 FROM auxilios WHERE matricula = ? AND ano = ? AND ativo = 1 LIMIT 1',
    [matricula, ano]
  );
  return rows.length > 0;
}

async function registrarLog(adminMatricula, acao, detalhes) {
  try {
    await pool.query(
      'INSERT INTO logs_admin (admin_matricula, acao, detalhes) VALUES (?, ?, ?)',
      [adminMatricula, acao, detalhes ? String(detalhes).slice(0, 500) : null]
    );
  } catch (err) {
    console.error('Falha ao registrar log administrativo:', err.message);
  }
}

module.exports = { consultar, vagasDoDia, resumoDia, temPrioridade, registrarLog };
