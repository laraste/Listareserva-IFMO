// Calendario das refeicoes, fechamento da lista e distribuicao das vagas.
//
// Enquanto a janela de inscricao esta aberta, a posicao e PROVISORIA (calculada
// na hora). Quando a janela encerra, a lista e FECHADA: posicao, situacao e
// numero de vagas ficam gravados e nao mudam mais com ajustes posteriores.
const pool = require('../db');
const config = require('../config');
const { TIPOS, NOMES, hoje, agoraSql, minutosAgora, hhmm, diaDaSemana, somarDias } = require('../lib/datas');
const { obterRegras } = require('./regras');
const { registrarEvento } = require('./auditoria');
const { ErroApp } = require('../lib/erros');

function montarDia(data, tipo, linha, regras) {
  const funcionamento = linha?.funcionamento || null;
  const naSemana = regras.dias_semana.includes(diaDaSemana(data));
  const comRefeicao = funcionamento ? funcionamento === 'com_refeicao' : naSemana;
  const fechada = Boolean(linha?.fechada_em);

  const padraoJanela = config.janelas[tipo];
  const inicio = linha?.abre_em ? config.lerHora(linha.abre_em.slice(0, 5)) : padraoJanela.inicio;
  const fim = linha?.fecha_em ? config.lerHora(linha.fecha_em.slice(0, 5)) : padraoJanela.fim;

  const atual = hoje();
  const minutos = minutosAgora();
  let estado = 'aberta';
  if (data > atual || (data === atual && minutos < inicio)) estado = 'antes';
  else if (data < atual || minutos >= fim) estado = 'encerrada';
  // Testes manuais (VALIDAR_JANELA=false): a lista de hoje fica sempre aberta.
  const liberada = !config.validarJanela && data === atual;
  const aberta = comRefeicao && !fechada && (liberada || (data === atual && estado === 'aberta'));

  const vagas = fechada ? linha.vagas_finais : (linha?.vagas ?? regras.vagas_padrao[tipo]);

  return {
    data,
    tipo,
    com_refeicao: comRefeicao,
    funcionamento,
    observacao: linha?.observacao || null,
    vagas: Number(vagas) || 0,
    vagas_ajustada: linha?.vagas !== null && linha?.vagas !== undefined,
    janela: { inicio: hhmm(inicio), fim: hhmm(fim), estado, aberta },
    janela_ajustada: Boolean(linha?.abre_em || linha?.fecha_em),
    fechada,
    presenca_encerrada: Boolean(linha?.presenca_encerrada_em)
  };
}

async function obterDia(data, tipo, conn = pool, trava = '') {
  const [rows] = await conn.query(
    `SELECT * FROM refeicoes_dia WHERE data_ref = ? AND tipo_refeicao = ? ${trava}`,
    [data, tipo]
  );
  return montarDia(data, tipo, rows[0], await obterRegras(conn));
}

// Lista os dias de um periodo (as duas refeicoes de cada dia).
async function obterPeriodo(de, ate) {
  const [rows] = await pool.query(
    'SELECT * FROM refeicoes_dia WHERE data_ref BETWEEN ? AND ?', [de, ate]
  );
  const regras = await obterRegras();
  const mapa = new Map(rows.map(r => [`${r.data_ref}|${r.tipo_refeicao}`, r]));
  const dias = [];
  for (let d = de; d <= ate; d = somarDias(d, 1)) {
    for (const t of TIPOS) dias.push(montarDia(d, t, mapa.get(`${d}|${t}`), regras));
  }
  return dias;
}

async function obterDoisDoDia(data) {
  const dias = await obterPeriodo(data, data);
  return Object.fromEntries(dias.map(d => [d.tipo, d]));
}

// Cria o registro do dia (fora de transacao) para que ele possa ser travado.
async function garantirLinha(data, tipo) {
  await pool.query(
    'INSERT IGNORE INTO refeicoes_dia (data_ref, tipo_refeicao) VALUES (?, ?)', [data, tipo]
  );
}

// Trava o dia ate o fim da transacao. Todas as operacoes que mexem na lista
// travam o dia ANTES das reservas, sempre nessa ordem.
function travarDia(conn, data, tipo) {
  return obterDia(data, tipo, conn, 'FOR UPDATE');
}

// Numa lista ja fechada, distribui as vagas entre as reservas ativas seguindo a
// posicao gravada. Quem entrou depois do fechamento vai para o fim. Usado apos
// cancelamentos (a espera sobe), inclusoes manuais e mudanca de vagas.
async function redistribuir(conn, dia, matricula = null) {
  const [ativas] = await conn.query(
    `SELECT id, posicao_final, situacao_final, compareceu_em FROM reservas
      WHERE data_reserva = ? AND tipo_refeicao = ? AND status = 'ativa'
      ORDER BY posicao_final IS NULL, posicao_final, criada_em, id FOR UPDATE`,
    [dia.data, dia.tipo]
  );
  const [[maior]] = await conn.query(
    'SELECT COALESCE(MAX(posicao_final), 0) AS n FROM reservas WHERE data_reserva = ? AND tipo_refeicao = ?',
    [dia.data, dia.tipo]
  );
  let proxima = Number(maior.n) + 1;
  // Quem ja comeu continua confirmado e ocupa vaga.
  let livres = dia.vagas - ativas.filter(r => r.compareceu_em).length;
  const promovidas = [];

  for (const r of ativas) {
    const posicao = r.posicao_final ?? proxima++;
    let situacao = 'confirmada';
    if (!r.compareceu_em) situacao = livres-- > 0 ? 'confirmada' : 'espera';
    if (situacao !== r.situacao_final || posicao !== r.posicao_final) {
      await conn.query(
        'UPDATE reservas SET posicao_final = ?, situacao_final = ? WHERE id = ?',
        [posicao, situacao, r.id]
      );
      if (r.situacao_final === 'espera' && situacao === 'confirmada') promovidas.push(r.id);
    }
  }
  await registrarEvento(conn, promovidas, 'promovida', matricula, 'Saiu da lista de espera');
}

// Grava o resultado final da lista de um dia.
async function fechar(data, tipo) {
  await garantirLinha(data, tipo);
  return pool.transacao(async (conn) => {
    const dia = await travarDia(conn, data, tipo);
    if (dia.fechada) return false;
    await conn.query(
      `UPDATE reservas r
         JOIN (SELECT id, ROW_NUMBER() OVER (ORDER BY prioridade DESC, criada_em, id) AS pos
                 FROM reservas
                WHERE data_reserva = ? AND tipo_refeicao = ? AND status = 'ativa') x ON x.id = r.id
          SET r.posicao_final = x.pos,
              r.situacao_final = IF(x.pos <= ?, 'confirmada', 'espera')`,
      [data, tipo, dia.vagas]
    );
    await conn.query(
      'UPDATE refeicoes_dia SET fechada_em = ?, vagas_finais = ? WHERE data_ref = ? AND tipo_refeicao = ?',
      [agoraSql(), dia.vagas, data, tipo]
    );
    return true;
  });
}

// Fecha todas as listas cuja janela ja terminou. Chamado periodicamente pelo
// servidor e antes das operacoes que dependem do resultado final.
async function fecharPendentes() {
  const [abertas] = await pool.query(
    `SELECT DISTINCT data_reserva AS data, tipo_refeicao AS tipo FROM reservas
      WHERE status = 'ativa' AND posicao_final IS NULL AND data_reserva <= ?`,
    [hoje()]
  );
  let fechadas = 0;
  for (const { data, tipo } of abertas) {
    const dia = await obterDia(data, tipo);
    const terminou = data < hoje() || (config.validarJanela && dia.janela.estado === 'encerrada');
    if (terminou && !dia.fechada && await fechar(data, tipo)) fechadas++;
  }
  return fechadas;
}

// Ajuste de um dia pelo setor. Campos ausentes nao mudam; null volta ao padrao.
// Exige que a linha do dia ja exista (garantirLinha).
async function salvarDia(conn, { data, tipo, ...mudancas }, matricula) {
  if (data < hoje()) throw new ErroApp(409, 'Dias passados não podem ser alterados.');
  const antes = await travarDia(conn, data, tipo);

  const colunas = {};
  for (const campo of ['funcionamento', 'vagas', 'abre_em', 'fecha_em', 'observacao']) {
    if (mudancas[campo] !== undefined) colunas[campo] = mudancas[campo];
  }
  if (Object.keys(colunas).length === 0) return { canceladas: 0 };
  await conn.query(
    `UPDATE refeicoes_dia SET ${Object.keys(colunas).map(c => `${c} = ?`).join(', ')}
      WHERE data_ref = ? AND tipo_refeicao = ?`,
    [...Object.values(colunas), data, tipo]
  );

  let dia = await obterDia(data, tipo, conn);
  if (dia.janela.fim <= dia.janela.inicio) {
    throw new ErroApp(400, `A janela do ${NOMES[tipo]} precisa terminar depois de começar.`);
  }

  // Dia marcado sem refeicao: as reservas sao canceladas.
  let canceladas = 0;
  if (!dia.com_refeicao && antes.com_refeicao) {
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
      await registrarEvento(conn, ids, 'cancelada', matricula, 'Dia sem refeição');
      canceladas = ids.length;
    }
  }

  if (dia.fechada) {
    const mudouJanela = colunas.fecha_em !== undefined || colunas.abre_em !== undefined;
    if (mudouJanela && dia.janela.estado !== 'encerrada') {
      // Janela estendida no proprio dia: reabre, se ninguem compareceu ainda.
      const [[p]] = await conn.query(
        `SELECT COUNT(*) AS n FROM reservas WHERE data_reserva = ? AND tipo_refeicao = ?
          AND compareceu_em IS NOT NULL`, [data, tipo]
      );
      if (Number(p.n) > 0) throw new ErroApp(409, 'Já há presenças registradas: a lista não pode ser reaberta.');
      await conn.query(
        'UPDATE reservas SET posicao_final = NULL, situacao_final = NULL WHERE data_reserva = ? AND tipo_refeicao = ?',
        [data, tipo]
      );
      await conn.query(
        'UPDATE refeicoes_dia SET fechada_em = NULL, vagas_finais = NULL WHERE data_ref = ? AND tipo_refeicao = ?',
        [data, tipo]
      );
    } else if (colunas.vagas !== undefined) {
      const regras = await obterRegras(conn);
      const vagas = colunas.vagas ?? regras.vagas_padrao[tipo];
      await conn.query(
        'UPDATE refeicoes_dia SET vagas_finais = ? WHERE data_ref = ? AND tipo_refeicao = ?',
        [vagas, data, tipo]
      );
      dia = { ...dia, vagas };
      await redistribuir(conn, dia, matricula);
    }
  }
  return { canceladas };
}

module.exports = {
  obterDia, obterPeriodo, obterDoisDoDia, garantirLinha, travarDia, redistribuir,
  fechar, fecharPendentes, salvarDia
};
