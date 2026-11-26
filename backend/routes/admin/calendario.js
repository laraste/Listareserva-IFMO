// Calendario (dias, vagas, horarios) e regras gerais.
const express = require('express');
const pool = require('../../db');
const { TIPOS, hoje, somarDias } = require('../../lib/datas');
const { ErroApp, rota } = require('../../lib/erros');
const v = require('../../lib/validacao');
const dias = require('../../services/dias');
const { obterRegras, salvarRegras, CATEGORIAS } = require('../../services/regras');
const { sincronizar } = require('../../services/prioridades');
const { registrarLog } = require('../../services/auditoria');

const router = express.Router();

// GET /api/admin/calendario?de=&ate= (padrao: proximos 14 dias)
router.get('/calendario', rota(async (req, res) => {
  const q = v.validar(v.z.object({ de: v.opcional(v.data), ate: v.opcional(v.data) }), req.query);
  const de = q.de || hoje();
  const ate = q.ate || somarDias(de, 13);
  if (ate < de || ate > somarDias(de, 62)) throw new ErroApp(400, 'Escolha um período de até 63 dias.');
  res.json({ de, ate, dias: await dias.obterPeriodo(de, ate) });
}));

// PUT /api/admin/dias
//   { data, ate?, refeicoes: [{ tipo, funcionamento?, vagas?, abre_em?, fecha_em? }], observacao? }
// null volta ao padrao; campo ausente nao muda. "ate" aplica a um periodo.
const ajuste = v.z.object({
  tipo: v.tipo,
  funcionamento: v.z.enum(['com_refeicao', 'sem_refeicao'], 'Funcionamento inválido.').nullable().optional(),
  vagas: v.quantidade.nullable().optional(),
  abre_em: v.hora.nullable().optional(),
  fecha_em: v.hora.nullable().optional()
});
const corpoDias = v.z.object({
  data: v.data,
  ate: v.opcional(v.data),
  observacao: v.texto(200).nullable().optional(),
  refeicoes: v.z.array(ajuste, 'Informe as refeições.').min(1, 'Informe as refeições.').max(2)
});

router.put('/dias', rota(async (req, res) => {
  const { data, ate = data, observacao, refeicoes } = v.validar(corpoDias, req.body);
  if (data < hoje()) throw new ErroApp(409, 'Dias passados não podem ser alterados.');
  if (ate < data || ate > somarDias(data, 62)) throw new ErroApp(400, 'Escolha um período de até 63 dias.');

  await dias.fecharPendentes();
  const alvos = [];
  for (let d = data; d <= ate; d = somarDias(d, 1)) {
    for (const r of refeicoes) alvos.push({ ...r, data: d, observacao });
  }
  for (const a of alvos) await dias.garantirLinha(a.data, a.tipo);

  // Tudo ou nada.
  const canceladas = await pool.transacao(async (conn) => {
    let total = 0;
    for (const a of alvos) total += (await dias.salvarDia(conn, a, req.usuario.matricula)).canceladas;
    await registrarLog(req, 'ajustar_dia',
      `${data}${ate !== data ? ` a ${ate}` : ''}: ${JSON.stringify(refeicoes)}${observacao ? ` (${observacao})` : ''}`, conn);
    return total;
  });
  // A janela pode ter sido encurtada.
  await dias.fecharPendentes();
  res.json({ message: 'Calendário atualizado.', canceladas });
}));

// GET /api/admin/regras
router.get('/regras', rota(async (req, res) => {
  res.json({ regras: await obterRegras() });
}));

const porRefeicao = (schema) => v.z.object(Object.fromEntries(TIPOS.map(t => [t, schema])), 'Informe almoço e jantar.');
const inteiro = (min, max, msg) => v.z.number(msg).int(msg).min(min, msg).max(max, msg);
const corpoRegras = v.z.object({
  vagas_padrao: porRefeicao(v.quantidade),
  prazo_cancelamento: porRefeicao(v.hora),
  dias_semana: v.z.array(inteiro(0, 6, 'Dia da semana inválido.'), 'Informe os dias da semana.'),
  faltas_limite: inteiro(0, 100, 'Limite de faltas inválido.'),
  faltas_janela_dias: inteiro(1, 365, 'Período de faltas inválido.'),
  suspensao_dias: inteiro(1, 365, 'Duração da suspensão inválida.'),
  niveis: v.z.object(Object.fromEntries(CATEGORIAS.map(k => [k, inteiro(0, 9, 'O nível vai de 0 a 9.')])),
    'Informe os níveis de prioridade.'),
  contraturno_automatico: v.z.boolean('Informe se o contraturno automático está ligado.')
});

// PUT /api/admin/regras -> padroes dos dias ainda nao fechados
router.put('/regras', rota(async (req, res) => {
  const regras = v.validar(corpoRegras, req.body);
  // Listas que ja terminaram sao gravadas com a regra antiga.
  await dias.fecharPendentes();
  await pool.transacao(async (conn) => {
    await salvarRegras(conn, regras);
    // Listas ainda abertas passam a seguir os novos niveis.
    await sincronizar(conn);
    await registrarLog(req, 'alterar_regras', JSON.stringify(regras), conn);
  });
  res.json({ message: 'Regras salvas.', regras: await obterRegras() });
}));

module.exports = router;
