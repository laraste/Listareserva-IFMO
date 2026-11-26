// Quem tem prioridade na fila, e por que. Tres origens:
//   suap       - detectada no horario de aulas quando o estudante entra
//   importacao - listas do setor (auxilio alimentacao, bolsistas, gremio)
//   professor  - listas de docentes com aula no contraturno
const pool = require('../db');
const { hoje, agoraSql, somarDias, diaDaSemana, TIPOS } = require('../lib/datas');
const { obterRegras, CATEGORIAS } = require('./regras');

// Maior nivel entre as prioridades validas para a data e a refeicao.
async function prioridadeDe(matricula, data, tipo, conn = pool, regras = null) {
  const r = regras || await obterRegras(conn);
  const [linhas] = await conn.query(
    `SELECT categoria, origem FROM prioridades
      WHERE matricula = ? AND ativo = 1 AND ? BETWEEN data_inicio AND data_fim
        AND (refeicao IS NULL OR refeicao = ?)
        AND (dias_semana IS NULL OR FIND_IN_SET(?, dias_semana))`,
    [matricula, data, tipo, String(diaDaSemana(data))]
  );
  let melhor = { nivel: 0, categoria: null };
  for (const categoria of CATEGORIAS) {
    const vale = linhas.some(l => l.categoria === categoria &&
      (l.origem !== 'suap' || r.contraturno_automatico));
    if (vale && r.niveis[categoria] > melhor.nivel) melhor = { nivel: r.niveis[categoria], categoria };
  }
  return melhor;
}

// Atualiza a prioridade das reservas de hoje em diante cuja lista ainda nao foi
// fechada (listas fechadas nao mudam). Sem "matriculas", revisa todas.
async function sincronizar(conn, matriculas = null) {
  if (matriculas && matriculas.length === 0) return;
  const [abertas] = await conn.query(
    `SELECT r.id, r.data_reserva AS data, r.tipo_refeicao AS tipo, r.prioridade,
            r.prioridade_categoria AS categoria, u.matricula
       FROM reservas r JOIN usuarios u ON u.id = r.usuario_id
      WHERE r.data_reserva >= ? AND r.posicao_final IS NULL
        ${matriculas ? 'AND u.matricula IN (?)' : ''}`,
    matriculas ? [hoje(), matriculas] : [hoje()]
  );
  if (abertas.length === 0) return;
  const regras = await obterRegras(conn);
  for (const r of abertas) {
    const p = await prioridadeDe(r.matricula, r.data, r.tipo, conn, regras);
    if (p.nivel !== r.prioridade || p.categoria !== r.categoria) {
      await conn.query(
        'UPDATE reservas SET prioridade = ?, prioridade_categoria = ? WHERE id = ?',
        [p.nivel, p.categoria, r.id]
      );
    }
  }
}

async function desativarIds(conn, ids, por) {
  if (ids.length === 0) return;
  await conn.query(
    'UPDATE prioridades SET ativo = 0, desativado_em = ?, desativado_por = ? WHERE id IN (?)',
    [agoraSql(), por, ids]
  );
}

async function inserir(conn, p, por) {
  await conn.query(
    `INSERT INTO prioridades (matricula, nome, categoria, refeicao, dias_semana, origem,
       data_inicio, data_fim, observacao, ativo, criado_por, criado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    [p.matricula, p.nome || null, p.categoria, p.refeicao || null, p.dias_semana || null, p.origem,
      p.data_inicio, p.data_fim, p.observacao || null, por, agoraSql()]
  );
}

// ------------------------------------------------------------ listas do setor

// Tudo ou nada. Um registro importado que se sobreponha (mesma matricula e
// categoria) e substituido. Com "completa", a lista vale como a relacao inteira:
// quem nao esta nela perde a prioridade daquela categoria no periodo.
// Com "simular", apenas conta o que aconteceria.
async function importar({ categoria, data_inicio, data_fim, observacao, itens, completa, simular }, por) {
  return pool.transacao(async (conn) => {
    const [atuais] = await conn.query(
      `SELECT id, matricula, nome FROM prioridades
        WHERE categoria = ? AND origem = 'importacao' AND ativo = 1
          AND data_inicio <= ? AND data_fim >= ? FOR UPDATE`,
      [categoria, data_fim, data_inicio]
    );
    const novas = new Set(itens.map(i => i.matricula));
    const fora = completa ? atuais.filter(a => !novas.has(a.matricula)) : [];
    const resumo = {
      total: itens.length,
      ja_cadastradas: new Set(atuais.filter(a => novas.has(a.matricula)).map(a => a.matricula)).size,
      removidas: new Set(fora.map(a => a.matricula)).size
    };
    if (simular) return resumo;

    const substituidas = atuais.filter(a => novas.has(a.matricula));
    await desativarIds(conn, [...substituidas, ...fora].map(a => a.id), por);
    for (const { matricula, nome } of itens) {
      await inserir(conn, {
        matricula, categoria, origem: 'importacao', data_inicio, data_fim, observacao,
        nome: nome || substituidas.find(a => a.matricula === matricula)?.nome
      }, por);
    }
    await sincronizar(conn, [...novas, ...fora.map(a => a.matricula)]);
    return resumo;
  });
}

// --------------------------------------------------------- listas de docentes

async function enviarLista({ itens, refeicao, data_inicio, data_fim, dias_semana, observacao }, por) {
  const dias = [...new Set(dias_semana)].sort().join(',');
  return pool.transacao(async (conn) => {
    let novas = 0;
    for (const { matricula, nome } of itens) {
      const [iguais] = await conn.query(
        `SELECT id FROM prioridades WHERE matricula = ? AND origem = 'professor' AND ativo = 1
           AND criado_por = ? AND refeicao = ? AND dias_semana = ? AND data_inicio = ? AND data_fim = ?`,
        [matricula, por, refeicao, dias, data_inicio, data_fim]
      );
      if (iguais.length) continue;
      await inserir(conn, {
        matricula, nome, categoria: 'contraturno', origem: 'professor', refeicao,
        dias_semana: dias, data_inicio, data_fim, observacao
      }, por);
      novas++;
    }
    await sincronizar(conn, itens.map(i => i.matricula));
    return { total: itens.length, novas };
  });
}

// ------------------------------------------------------------- horario do SUAP

// Substitui o que foi detectado antes pelo horario atual do estudante.
// "dias" = { almoco: [1, 3], jantar: [] }
async function atualizarContraturno(matricula, nome, dias) {
  return pool.transacao(async (conn) => {
    const [atuais] = await conn.query(
      `SELECT id, refeicao, dias_semana FROM prioridades
        WHERE matricula = ? AND origem = 'suap' AND ativo = 1 FOR UPDATE`,
      [matricula]
    );
    // Vale por um semestre; e conferido de novo a cada entrada no sistema.
    const fim = somarDias(hoje(), 180);
    let mudou = false;
    for (const refeicao of TIPOS) {
      const novo = dias[refeicao].join(',');
      const antigos = atuais.filter(a => a.refeicao === refeicao);
      if (antigos.length === 1 && antigos[0].dias_semana === novo) {
        await conn.query('UPDATE prioridades SET data_fim = ? WHERE id = ?', [fim, antigos[0].id]);
        continue;
      }
      if (antigos.length === 0 && !novo) continue;
      mudou = true;
      await desativarIds(conn, antigos.map(a => a.id), 'suap');
      if (novo) {
        await inserir(conn, {
          matricula, nome, categoria: 'contraturno', origem: 'suap', refeicao,
          dias_semana: novo, data_inicio: hoje(), data_fim: fim,
          observacao: 'Horário de aulas do SUAP'
        }, 'suap');
      }
    }
    if (mudou) await sincronizar(conn, [matricula]);
  });
}

// O registro permanece no historico. "autor" limita um docente as proprias listas.
async function desativar(id, por, { autor } = {}) {
  return pool.transacao(async (conn) => {
    const [[linha]] = await conn.query(
      `SELECT id, matricula, categoria, data_inicio, data_fim FROM prioridades
        WHERE id = ? AND ativo = 1 ${autor ? "AND origem = 'professor' AND criado_por = ?" : ''} FOR UPDATE`,
      autor ? [id, autor] : [id]
    );
    if (!linha) return null;
    await desativarIds(conn, [linha.id], por);
    await sincronizar(conn, [linha.matricula]);
    return linha;
  });
}

module.exports = { prioridadeDe, sincronizar, importar, enviarLista, atualizarContraturno, desativar };
