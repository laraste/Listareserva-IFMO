// Regras e consultas das reservas.
//
// Ordem da fila: 1) prioridade (auxilio) 2) hora da reserva 3) id.
// Enquanto a lista esta aberta a posicao e calculada na hora (provisoria);
// depois do fechamento vale o que ficou gravado.
const pool = require('../db');
const config = require('../config');
const { TIPOS, NOMES, hoje, agoraSql, minutosAgora } = require('../lib/datas');
const { ErroApp } = require('../lib/erros');
const dias = require('./dias');
const { obterRegras, suspensao } = require('./regras');
const { prioridadeDe } = require('./prioridades');
const { motivoSemReserva } = require('./usuarios');
const { registrarEvento } = require('./auditoria');

// -------------------------------------------------------------- consultas

function montarFiltros({ id, usuarioId, data, de, ate, ano, tipo, busca, prioridade, categoria, situacao, presenca }) {
  const onde = [];
  const params = [];
  const filtrar = (sql, ...valores) => { onde.push(sql); params.push(...valores); };

  if (id) filtrar('r.id = ?', id);
  if (usuarioId) filtrar('r.usuario_id = ?', usuarioId);
  if (data) filtrar('r.data_reserva = ?', data);
  if (de) filtrar('r.data_reserva >= ?', de);
  if (ate) filtrar('r.data_reserva <= ?', ate);
  if (ano) filtrar('r.data_reserva BETWEEN ? AND ?', `${ano}-01-01`, `${ano}-12-31`);
  if (tipo) filtrar('r.tipo_refeicao = ?', tipo);
  if (busca) {
    const like = `%${busca.replace(/[\\%_]/g, c => '\\' + c)}%`;
    filtrar('(u.nome LIKE ? OR u.matricula LIKE ?)', like, like);
  }
  if (prioridade) filtrar(prioridade === 'sim' ? 'r.prioridade > 0' : 'r.prioridade = 0');
  if (categoria) filtrar('r.prioridade_categoria = ?', categoria);
  if (presenca === 'presente') filtrar('r.compareceu_em IS NOT NULL');
  if (presenca === 'falta') filtrar('r.falta = 1');
  return { onde, params, situacao };
}

// A numeracao provisoria considera apenas as reservas ainda nao fechadas, entao
// o historico nao e recalculado a cada consulta.
function montarSql(filtros) {
  const { onde, params, situacao } = montarFiltros(filtros);
  const sql = `
    SELECT * FROM (
      SELECT r.id, r.usuario_id, r.tipo_refeicao, r.data_reserva, r.prioridade, r.status,
             r.prioridade_categoria AS categoria,
             r.criada_em, r.cancelada_em, r.compareceu_em, r.falta, r.origem, r.justificativa,
             u.nome, u.matricula, u.curso, u.foto_url,
             IF(r.status = 'ativa', COALESCE(r.posicao_final, p.pos), NULL) AS posicao,
             r.status = 'ativa' AND r.posicao_final IS NULL AS provisoria,
             CASE
               WHEN r.status = 'cancelada' THEN 'cancelada'
               WHEN r.situacao_final IS NOT NULL THEN r.situacao_final
               WHEN p.pos <= COALESCE(d.vagas, CAST(c.valor AS UNSIGNED), 0) THEN 'confirmada'
               ELSE 'espera'
             END AS situacao
        FROM reservas r
        JOIN usuarios u ON u.id = r.usuario_id
        LEFT JOIN refeicoes_dia d
               ON d.data_ref = r.data_reserva AND d.tipo_refeicao = r.tipo_refeicao
        LEFT JOIN configuracao c ON c.chave = CONCAT('vagas_padrao_', r.tipo_refeicao)
        LEFT JOIN (
          SELECT id, ROW_NUMBER() OVER (
                   PARTITION BY data_reserva, tipo_refeicao
                   ORDER BY prioridade DESC, criada_em, id) AS pos
            FROM reservas
           WHERE status = 'ativa' AND posicao_final IS NULL
        ) p ON p.id = r.id
       ${onde.length ? 'WHERE ' + onde.join(' AND ') : ''}
    ) t
    ${situacao ? 'WHERE t.situacao = ?' : ''}`;
  if (situacao) params.push(situacao);
  return { sql, params };
}

const ORDEM = `ORDER BY t.data_reserva DESC, t.tipo_refeicao, t.status = 'ativa' DESC, t.posicao, t.id`;

function formatar(r) {
  const { compareceu_em: compareceu, falta, ...resto } = r;
  return {
    ...resto,
    prioridade: !!r.prioridade,
    provisoria: !!r.provisoria,
    posicao: r.posicao === null ? null : Number(r.posicao),
    presenca: compareceu ? 'presente' : (falta ? 'falta' : null),
    compareceu_em: compareceu
  };
}

async function consultar(filtros = {}, { limite, deslocamento = 0 } = {}) {
  const { sql, params } = montarSql(filtros);
  const corte = limite ? `LIMIT ${Number(limite)} OFFSET ${Number(deslocamento)}` : '';
  const [rows] = await pool.query(`${sql} ${ORDEM} ${corte}`, params);
  return rows.map(formatar);
}

// Pagina de resultados com o total, para nada ser cortado sem aviso.
async function paginar(filtros, pagina, porPagina) {
  const { sql, params } = montarSql(filtros);
  const [[contagem], reservas] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS total, COALESCE(SUM(x.status = 'ativa'), 0) AS ativas FROM (${sql}) x`, params
    ).then(([r]) => r),
    consultar(filtros, { limite: porPagina, deslocamento: (pagina - 1) * porPagina })
  ]);
  return {
    reservas,
    total: Number(contagem.total),
    ativas: Number(contagem.ativas),
    pagina,
    paginas: Math.max(1, Math.ceil(Number(contagem.total) / porPagina))
  };
}

// Totais do dia por refeicao
async function resumoDia(data) {
  const [doDia, reservas] = await Promise.all([dias.obterDoisDoDia(data), consultar({ data })]);
  return Object.fromEntries(TIPOS.map(tipo => {
    const todas = reservas.filter(r => r.tipo_refeicao === tipo);
    const ativas = todas.filter(r => r.status === 'ativa');
    return [tipo, {
      ...doDia[tipo],
      inscritos: ativas.length,
      confirmados: ativas.filter(r => r.situacao === 'confirmada').length,
      espera: ativas.filter(r => r.situacao === 'espera').length,
      prioritarios: ativas.filter(r => r.prioridade).length,
      canceladas: todas.length - ativas.length,
      presentes: ativas.filter(r => r.presenca === 'presente').length,
      faltas: ativas.filter(r => r.presenca === 'falta').length
    }];
  }));
}

// -------------------------------------------------------------- aluno

// O aluno pode cancelar enquanto a janela esta aberta ou ate o prazo.
function podeCancelar(reserva, dia, regras) {
  if (reserva.status !== 'ativa' || reserva.presenca || reserva.data_reserva !== hoje()) return false;
  if (dia.janela.aberta) return true;
  return minutosAgora() < config.lerHora(regras.prazo_cancelamento[reserva.tipo_refeicao]);
}

// Cria a reserva ou reativa uma cancelada (que volta para o fim da fila).
async function gravar(conn, { usuarioId, tipo, data, prioridade, origem, justificativa }) {
  const { nivel, categoria } = prioridade;
  const quando = agoraSql();
  try {
    const [r] = await conn.query(
      `INSERT INTO reservas (usuario_id, tipo_refeicao, data_reserva, prioridade, prioridade_categoria,
         origem, justificativa, criada_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [usuarioId, tipo, data, nivel, categoria, origem, justificativa, quando]
    );
    return { id: r.insertId, reativada: false };
  } catch (err) {
    if (err.code !== 'ER_DUP_ENTRY') throw err;
  }
  const [[existente]] = await conn.query(
    `SELECT id, status FROM reservas
      WHERE usuario_id = ? AND tipo_refeicao = ? AND data_reserva = ? FOR UPDATE`,
    [usuarioId, tipo, data]
  );
  if (existente.status === 'ativa') return null;
  await conn.query(
    `UPDATE reservas
        SET status = 'ativa', prioridade = ?, prioridade_categoria = ?, origem = ?, justificativa = ?, criada_em = ?,
            cancelada_em = NULL, cancelada_por = NULL, posicao_final = NULL,
            situacao_final = NULL, compareceu_em = NULL, presenca_por = NULL, falta = 0
      WHERE id = ?`,
    [nivel, categoria, origem, justificativa, quando, existente.id]
  );
  return { id: existente.id, reativada: true };
}

async function criar(usuario, tipo) {
  const motivo = motivoSemReserva(usuario);
  if (motivo) throw new ErroApp(403, motivo);

  const bloqueio = await suspensao(usuario.id);
  if (bloqueio) {
    const [a, m, d] = bloqueio.ate.split('-');
    throw new ErroApp(403, `Suas reservas estão suspensas até ${d}/${m}/${a} por faltas. Procure o setor de reservas.`);
  }

  const data = hoje();
  await dias.garantirLinha(data, tipo);

  const id = await pool.transacao(async (conn) => {
    // Trava compartilhada: varias reservas entram juntas, mas o fechamento da
    // lista espera todas terminarem.
    const dia = await dias.obterDia(data, tipo, conn, 'LOCK IN SHARE MODE');
    if (!dia.com_refeicao) throw new ErroApp(403, `Não há ${NOMES[tipo]} hoje.`);
    if (!dia.janela.aberta) {
      throw new ErroApp(403, dia.janela.estado === 'antes'
        ? `As inscrições do ${NOMES[tipo]} abrem às ${dia.janela.inicio}.`
        : `As inscrições do ${NOMES[tipo]} já encerraram.`);
    }
    const prioridade = await prioridadeDe(usuario.matricula, data, tipo, conn);
    const gravada = await gravar(conn, {
      usuarioId: usuario.id, tipo, data, prioridade, origem: 'aluno', justificativa: null
    });
    if (!gravada) throw new ErroApp(409, 'Você já possui reserva para esta refeição hoje.');
    await registrarEvento(conn, gravada.id, gravada.reativada ? 'reativada' : 'criada', usuario.matricula);
    return gravada.id;
  });

  const [reserva] = await consultar({ id });
  return reserva;
}

// -------------------------------------------------------------- operacoes comuns

// Trava o dia e depois a reserva (sempre nessa ordem) e executa "fn".
async function comReserva(id, fn) {
  const [[ref]] = await pool.query(
    'SELECT data_reserva AS data, tipo_refeicao AS tipo FROM reservas WHERE id = ?', [id]
  );
  if (!ref) throw new ErroApp(404, 'Reserva não encontrada.');
  await dias.garantirLinha(ref.data, ref.tipo);
  return pool.transacao(async (conn) => {
    const dia = await dias.travarDia(conn, ref.data, ref.tipo);
    const [[reserva]] = await conn.query('SELECT * FROM reservas WHERE id = ? FOR UPDATE', [id]);
    return fn(conn, reserva, dia);
  });
}

async function marcarCancelada(conn, reserva, dia, matricula, detalhes) {
  await conn.query(
    `UPDATE reservas SET status = 'cancelada', cancelada_em = ?, cancelada_por = ? WHERE id = ?`,
    [agoraSql(), matricula, reserva.id]
  );
  await registrarEvento(conn, reserva.id, 'cancelada', matricula, detalhes);
  // Lista fechada: a primeira pessoa da espera assume a vaga.
  if (dia.fechada) await dias.redistribuir(conn, dia, matricula);
}

async function cancelarPeloAluno(usuario, id) {
  await dias.fecharPendentes();
  await comReserva(id, async (conn, reserva, dia) => {
    if (reserva.usuario_id !== usuario.id || reserva.status !== 'ativa' || reserva.data_reserva !== hoje()) {
      throw new ErroApp(404, 'Reserva não encontrada ou já cancelada.');
    }
    if (reserva.compareceu_em) throw new ErroApp(409, 'Sua presença já foi registrada.');
    const regras = await obterRegras(conn);
    if (!podeCancelar(reserva, dia, regras)) {
      throw new ErroApp(403,
        `O prazo para cancelar o ${NOMES[reserva.tipo_refeicao]} terminou às ${regras.prazo_cancelamento[reserva.tipo_refeicao]}.`);
    }
    await marcarCancelada(conn, reserva, dia, usuario.matricula, null);
  });
}

// -------------------------------------------------------------- setor

async function cancelarPeloSetor(id, matricula, justificativa) {
  await dias.fecharPendentes();
  return comReserva(id, async (conn, reserva, dia) => {
    if (reserva.status !== 'ativa') throw new ErroApp(404, 'Reserva não encontrada ou já cancelada.');
    if (reserva.data_reserva < hoje()) throw new ErroApp(409, 'Listas de dias passados não podem ser canceladas.');
    if (reserva.compareceu_em) throw new ErroApp(409, 'A presença já foi registrada. Desfaça antes de cancelar.');
    await marcarCancelada(conn, reserva, dia, matricula, justificativa || 'Cancelada pelo setor');
    return reserva;
  });
}

async function cancelarLista(data, tipo, matricula) {
  if (data < hoje()) throw new ErroApp(409, 'Listas de dias passados não podem ser canceladas.');
  await dias.garantirLinha(data, tipo);
  return pool.transacao(async (conn) => {
    await dias.travarDia(conn, data, tipo);
    const [ativas] = await conn.query(
      `SELECT id FROM reservas WHERE data_reserva = ? AND tipo_refeicao = ?
        AND status = 'ativa' AND compareceu_em IS NULL FOR UPDATE`,
      [data, tipo]
    );
    if (ativas.length) {
      const ids = ativas.map(r => r.id);
      await conn.query(
        `UPDATE reservas SET status = 'cancelada', cancelada_em = ?, cancelada_por = ? WHERE id IN (?)`,
        [agoraSql(), matricula, ids]
      );
      await registrarEvento(conn, ids, 'cancelada', matricula, 'Lista cancelada pelo setor');
    }
    return ativas.length;
  });
}

// Inclusao manual (aluno sem celular, erro de sistema etc.), com justificativa.
// So no proprio dia e depois que as inscricoes abrem: assim ninguem e colocado
// na frente de quem ainda vai se inscrever.
async function adicionarPeloSetor({ matricula, nome, tipo, justificativa }, admin) {
  const data = hoje();
  const agoraDia = await dias.obterDia(data, tipo);
  if (config.validarJanela && agoraDia.janela.estado === 'antes') {
    throw new ErroApp(409, `Aguarde a abertura das inscrições, às ${agoraDia.janela.inicio}.`);
  }

  let [[usuario]] = await pool.query('SELECT id FROM usuarios WHERE matricula = ?', [matricula]);
  if (!usuario) {
    if (!nome) throw new ErroApp(400, 'Esta matrícula ainda não entrou no sistema: informe também o nome.');
    // Cadastro provisorio, completado no primeiro login pelo SUAP.
    await pool.query(
      'INSERT IGNORE INTO usuarios (matricula, nome, data_cadastro) VALUES (?, ?, ?)',
      [matricula, nome, agoraSql()]
    );
    [[usuario]] = await pool.query('SELECT id FROM usuarios WHERE matricula = ?', [matricula]);
  }

  await dias.fecharPendentes();
  await dias.garantirLinha(data, tipo);
  const id = await pool.transacao(async (conn) => {
    const dia = await dias.travarDia(conn, data, tipo);
    if (!dia.com_refeicao) throw new ErroApp(409, 'Este dia está marcado sem refeição.');
    const prioridade = await prioridadeDe(matricula, data, tipo, conn);
    const gravada = await gravar(conn, {
      usuarioId: usuario.id, tipo, data, prioridade, origem: 'setor', justificativa
    });
    if (!gravada) throw new ErroApp(409, 'Esta pessoa já está na lista desta refeição.');
    await registrarEvento(conn, gravada.id, 'incluida_setor', admin, justificativa);
    if (dia.fechada) await dias.redistribuir(conn, dia, admin);
    return gravada.id;
  });

  const [reserva] = await consultar({ id });
  return reserva;
}

// -------------------------------------------------------------- cantina

async function registrarPresenca(id, operador, { forcar = false } = {}) {
  await dias.fecharPendentes();
  await comReserva(id, async (conn, reserva, dia) => {
    if (reserva.data_reserva !== hoje()) throw new ErroApp(409, 'Esta reserva não é de hoje.');
    if (reserva.status !== 'ativa') throw new ErroApp(409, 'Esta reserva foi cancelada.');
    if (reserva.compareceu_em) {
      throw new ErroApp(409, `Presença já registrada às ${reserva.compareceu_em.slice(11, 16)}.`, { codigo: 'repetida' });
    }
    if (!dia.fechada && config.validarJanela) {
      throw new ErroApp(409, 'A lista ainda está aberta. Aguarde o fim das inscrições.');
    }
    const consulta = montarSql({ id });
    const [[atual]] = await conn.query(consulta.sql, consulta.params);
    if (atual.situacao !== 'confirmada' && !forcar) {
      throw new ErroApp(409, `Está na lista de espera (posição ${atual.posicao}).`, { codigo: 'espera' });
    }
    await conn.query(
      `UPDATE reservas SET compareceu_em = ?, presenca_por = ?, falta = 0,
              situacao_final = IF(posicao_final IS NULL, NULL, 'confirmada')
        WHERE id = ?`,
      [agoraSql(), operador, id]
    );
    await registrarEvento(conn, id, 'presenca', operador,
      atual.situacao === 'confirmada' ? null : 'Liberada a partir da lista de espera');
  });
  const [reserva] = await consultar({ id });
  return reserva;
}

async function desfazerPresenca(id, operador) {
  await comReserva(id, async (conn, reserva, dia) => {
    if (reserva.data_reserva !== hoje() || !reserva.compareceu_em) {
      throw new ErroApp(404, 'Não há presença de hoje para desfazer.');
    }
    await conn.query(
      'UPDATE reservas SET compareceu_em = NULL, presenca_por = NULL, falta = ? WHERE id = ?',
      [dia.presenca_encerrada ? 1 : 0, id]
    );
    await registrarEvento(conn, id, 'presenca_desfeita', operador);
    if (dia.fechada) await dias.redistribuir(conn, dia, operador);
  });
}

// Fim do atendimento: confirmados que nao apareceram ficam com falta.
async function encerrarPresenca(data, tipo, operador) {
  if (data > hoje()) throw new ErroApp(409, 'Este dia ainda não aconteceu.');
  await dias.fecharPendentes();
  await dias.garantirLinha(data, tipo);
  return pool.transacao(async (conn) => {
    const dia = await dias.travarDia(conn, data, tipo);
    if (!dia.fechada) throw new ErroApp(409, 'A lista desta refeição ainda não foi fechada.');
    if (dia.presenca_encerrada) throw new ErroApp(409, 'A presença desta refeição já foi encerrada.');
    const [[p]] = await conn.query(
      `SELECT COUNT(*) AS n FROM reservas WHERE data_reserva = ? AND tipo_refeicao = ?
        AND compareceu_em IS NOT NULL`, [data, tipo]
    );
    // Protege contra marcar falta em todo mundo quando a cantina nao registrou.
    if (Number(p.n) === 0) {
      throw new ErroApp(409, 'Nenhuma presença foi registrada nesta refeição, então não é possível marcar faltas.');
    }
    const [ausentes] = await conn.query(
      `SELECT id FROM reservas WHERE data_reserva = ? AND tipo_refeicao = ? AND status = 'ativa'
        AND situacao_final = 'confirmada' AND compareceu_em IS NULL FOR UPDATE`, [data, tipo]
    );
    if (ausentes.length) {
      const ids = ausentes.map(r => r.id);
      await conn.query('UPDATE reservas SET falta = 1 WHERE id IN (?)', [ids]);
      await registrarEvento(conn, ids, 'falta', operador);
    }
    await conn.query(
      'UPDATE refeicoes_dia SET presenca_encerrada_em = ? WHERE data_ref = ? AND tipo_refeicao = ?',
      [agoraSql(), data, tipo]
    );
    return ausentes.length;
  });
}

async function justificarFalta(id, matricula, justificativa) {
  await comReserva(id, async (conn, reserva) => {
    if (!reserva.falta) throw new ErroApp(404, 'Esta reserva não tem falta.');
    await conn.query('UPDATE reservas SET falta = 0, justificativa = ? WHERE id = ?', [justificativa, id]);
    await registrarEvento(conn, id, 'falta_justificada', matricula, justificativa);
  });
}

module.exports = {
  consultar, paginar, resumoDia, podeCancelar, criar, cancelarPeloAluno, cancelarPeloSetor,
  cancelarLista, adicionarPeloSetor, registrarPresenca, desfazerPresenca, encerrarPresenca,
  justificarFalta
};
