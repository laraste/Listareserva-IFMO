// Regras editaveis pelo painel (tabela configuracao) e suspensao por faltas.
const pool = require('../db');
const { TIPOS, hoje, somarDias } = require('../lib/datas');

// Categorias de prioridade (a ordem desempata niveis iguais).
const CATEGORIAS = ['auxilio_alimentacao', 'bolsista', 'gremista', 'contraturno'];

async function obterRegras(conn = pool) {
  const [rows] = await conn.query('SELECT chave, valor FROM configuracao');
  const c = Object.fromEntries(rows.map(r => [r.chave, r.valor]));
  const porRefeicao = (prefixo, ler) => Object.fromEntries(TIPOS.map(t => [t, ler(c[`${prefixo}_${t}`])]));
  return {
    vagas_padrao: porRefeicao('vagas_padrao', v => Number(v) || 0),
    prazo_cancelamento: porRefeicao('prazo_cancelamento', v => v || '23:59'),
    dias_semana: String(c.dias_semana ?? '1,2,3,4,5').split(',').filter(Boolean).map(Number),
    faltas_limite: Number(c.faltas_limite) || 0,
    faltas_janela_dias: Number(c.faltas_janela_dias) || 30,
    suspensao_dias: Number(c.suspensao_dias) || 7,
    niveis: Object.fromEntries(CATEGORIAS.map(k => [k, Number(c[`nivel_${k}`] ?? 1) || 0])),
    contraturno_automatico: String(c.contraturno_automatico ?? '1') === '1'
  };
}

async function salvarRegras(conn, regras) {
  const pares = [];
  for (const t of TIPOS) {
    pares.push([`vagas_padrao_${t}`, regras.vagas_padrao[t]]);
    pares.push([`prazo_cancelamento_${t}`, regras.prazo_cancelamento[t]]);
  }
  pares.push(['dias_semana', [...new Set(regras.dias_semana)].sort().join(',')]);
  for (const chave of ['faltas_limite', 'faltas_janela_dias', 'suspensao_dias']) {
    pares.push([chave, regras[chave]]);
  }
  for (const categoria of CATEGORIAS) pares.push([`nivel_${categoria}`, regras.niveis[categoria]]);
  pares.push(['contraturno_automatico', regras.contraturno_automatico ? '1' : '0']);
  for (const [chave, valor] of pares) {
    await conn.query(
      'INSERT INTO configuracao (chave, valor) VALUES (?, ?) ON DUPLICATE KEY UPDATE valor = ?',
      [chave, String(valor), String(valor)]
    );
  }
}

// Suspenso quem atingiu o limite de faltas no periodo. Devolve { ate, faltas }
// ou null. Com faltas_limite = 0 a regra fica desligada.
async function suspensao(usuarioId, conn = pool) {
  const regras = await obterRegras(conn);
  if (regras.faltas_limite <= 0) return null;
  const dia = hoje();
  const [[r]] = await conn.query(
    `SELECT COUNT(*) AS faltas, MAX(data_reserva) AS ultima FROM reservas
      WHERE usuario_id = ? AND falta = 1 AND data_reserva >= ?`,
    [usuarioId, somarDias(dia, -regras.faltas_janela_dias)]
  );
  if (Number(r.faltas) < regras.faltas_limite) return null;
  const ate = somarDias(r.ultima, regras.suspensao_dias);
  return dia <= ate ? { ate, faltas: Number(r.faltas) } : null;
}

module.exports = { CATEGORIAS, obterRegras, salvarRegras, suspensao };
