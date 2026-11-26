// Prazo de guarda dos dados (LGPD): apaga o que passou do limite.
const pool = require('../db');
const config = require('../config');
const { hoje, somarDias } = require('../lib/datas');

// Com aplicar = false apenas conta o que seria apagado.
async function limpar({ meses = config.retencaoMeses, aplicar = false } = {}) {
  if (!Number.isInteger(meses) || meses < 6) throw new Error('O prazo mínimo de guarda é de 6 meses.');
  const corte = somarDias(hoje(), -Math.round(meses * 30.44));

  const alvos = {
    reservas: ['reservas', 'data_reserva < ?', [corte]],
    dias: ['refeicoes_dia', 'data_ref < ?', [corte]],
    prioridades: ['prioridades', 'data_fim < ?', [corte]],
    logs: ['logs_admin', 'criado_em < ?', [corte]],
    // Quem nao acessa ha muito tempo e nao tem reserva dentro do prazo.
    usuarios: ['usuarios', `COALESCE(ultimo_login, data_cadastro) < ?
      AND NOT EXISTS (SELECT 1 FROM reservas r WHERE r.usuario_id = usuarios.id AND r.data_reserva >= ?)`,
    [corte, corte]]
  };

  const totais = {};
  await pool.transacao(async (conn) => {
    for (const [nome, [tabela, onde, params]] of Object.entries(alvos)) {
      if (aplicar) {
        const [r] = await conn.query(`DELETE FROM ${tabela} WHERE ${onde}`, params);
        totais[nome] = r.affectedRows;
      } else {
        const [[r]] = await conn.query(`SELECT COUNT(*) AS n FROM ${tabela} WHERE ${onde}`, params);
        totais[nome] = Number(r.n);
      }
    }
  });
  return { corte, totais };
}

module.exports = { limpar };
