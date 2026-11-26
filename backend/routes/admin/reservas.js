// Resumo, listas, relatorios e ajustes em reservas.
const express = require('express');
const pool = require('../../db');
const { NOMES, hoje } = require('../../lib/datas');
const { rota } = require('../../lib/erros');
const v = require('../../lib/validacao');
const { gerarCsv } = require('../../lib/csv');
const dias = require('../../services/dias');
const reservas = require('../../services/reservas');
const { registrarLog } = require('../../services/auditoria');
const { CATEGORIAS } = require('../../services/regras');

const router = express.Router();

// GET /api/admin/resumo?data=YYYY-MM-DD
router.get('/resumo', rota(async (req, res) => {
  const { data = hoje() } = v.validar(v.z.object({ data: v.opcional(v.data) }), req.query);
  await dias.fecharPendentes();
  res.json({ data, hoje: hoje(), refeicoes: await reservas.resumoDia(data) });
}));

const filtros = v.z.object({
  data: v.opcional(v.data),
  de: v.opcional(v.data),
  ate: v.opcional(v.data),
  ano: v.opcional(v.ano),
  tipo: v.opcional(v.tipo),
  busca: v.opcional(v.texto(60)),
  prioridade: v.opcional(v.z.enum(['sim', 'nao'], 'Filtro de prioridade inválido.')),
  categoria: v.opcional(v.z.enum(CATEGORIAS, 'Categoria inválida.')),
  situacao: v.opcional(v.z.enum(['confirmada', 'espera', 'cancelada'], 'Situação inválida.')),
  presenca: v.opcional(v.z.enum(['presente', 'falta'], 'Filtro de presença inválido.')),
  pagina: v.pagina
});

// GET /api/admin/reservas?...&pagina=1
router.get('/reservas', rota(async (req, res) => {
  const { pagina, ...f } = v.validar(filtros, req.query);
  await dias.fecharPendentes();
  res.json(await reservas.paginar(f, pagina, 100));
}));

const ROTULO = { confirmada: 'Confirmada', espera: 'Em espera', cancelada: 'Cancelada' };
const PRESENCA = { presente: 'Presente', falta: 'Falta' };
const CATEGORIA = {
  auxilio_alimentacao: 'Auxílio alimentação', bolsista: 'Bolsista',
  gremista: 'Grêmio', contraturno: 'Contraturno'
};
const br = (d) => d.split('-').reverse().join('/');

// GET /api/admin/reservas.csv?... -> mesmos filtros, sem corte de linhas
router.get('/reservas.csv', rota(async (req, res) => {
  const { pagina, ...f } = v.validar(filtros, req.query);
  await dias.fecharPendentes();
  const lista = await reservas.consultar(f);
  const csv = gerarCsv(
    ['Posição', 'Data', 'Refeição', 'Matrícula', 'Nome', 'Curso', 'Prioridade', 'Motivo', 'Situação', 'Presença', 'Inscrição', 'Origem'],
    lista.map(r => [
      r.posicao, br(r.data_reserva), NOMES[r.tipo_refeicao], r.matricula, r.nome, r.curso,
      r.prioridade ? 'Sim' : 'Não', CATEGORIA[r.categoria], ROTULO[r.situacao], PRESENCA[r.presenca],
      r.criada_em.slice(11, 19), r.origem === 'setor' ? 'Setor' : 'Aluno'
    ])
  );
  await registrarLog(req, 'exportar_csv', `${lista.length} linha(s)`);
  const nome = `reservas-${f.data || f.ano || hoje()}.csv`;
  res.attachment(nome).type('text/csv; charset=utf-8').send(csv);
}));

// GET /api/admin/anos -> anos com reservas (para os filtros)
router.get('/anos', rota(async (req, res) => {
  const [rows] = await pool.query('SELECT DISTINCT YEAR(data_reserva) AS ano FROM reservas ORDER BY ano DESC');
  const anos = rows.map(r => r.ano);
  const atual = Number(hoje().slice(0, 4));
  if (!anos.includes(atual)) anos.unshift(atual);
  res.json({ anos });
}));

// POST /api/admin/reservas { matricula, nome?, tipo, justificativa } -> hoje
const inclusao = v.z.object({
  matricula: v.matricula,
  nome: v.opcional(v.texto(150)),
  tipo: v.tipo,
  justificativa: v.justificativa
});

router.post('/reservas', rota(async (req, res) => {
  const dados = v.validar(inclusao, req.body);
  const r = await reservas.adicionarPeloSetor(dados, req.usuario.matricula);
  await registrarLog(req, 'incluir_reserva',
    `${r.matricula} ${r.tipo_refeicao} ${r.data_reserva}: ${dados.justificativa}`);
  res.status(201).json({ reserva: r });
}));

// DELETE /api/admin/reservas/:id { justificativa? }
router.delete('/reservas/:id', rota(async (req, res) => {
  const id = v.validar(v.id, req.params.id);
  const { justificativa } = v.validar(v.z.object({ justificativa: v.opcional(v.texto(255)) }), req.body);
  await reservas.cancelarPeloSetor(id, req.usuario.matricula, justificativa);
  await registrarLog(req, 'cancelar_reserva', `reserva ${id}${justificativa ? `: ${justificativa}` : ''}`);
  res.json({ message: 'Reserva cancelada.' });
}));

// POST /api/admin/reservas/:id/justificar-falta { justificativa }
router.post('/reservas/:id/justificar-falta', rota(async (req, res) => {
  const id = v.validar(v.id, req.params.id);
  const { justificativa } = v.validar(v.z.object({ justificativa: v.justificativa }), req.body);
  await reservas.justificarFalta(id, req.usuario.matricula, justificativa);
  await registrarLog(req, 'justificar_falta', `reserva ${id}: ${justificativa}`);
  res.json({ message: 'Falta justificada.' });
}));

// GET /api/admin/reservas/:id/eventos -> historico de uma reserva
router.get('/reservas/:id/eventos', rota(async (req, res) => {
  const id = v.validar(v.id, req.params.id);
  const [eventos] = await pool.query(
    'SELECT evento, por_matricula, detalhes, criado_em FROM reserva_eventos WHERE reserva_id = ? ORDER BY id',
    [id]
  );
  res.json({ eventos });
}));

// DELETE /api/admin/lista?data=&tipo= -> cancela todas as reservas ativas
router.delete('/lista', rota(async (req, res) => {
  const { data, tipo } = v.validar(v.z.object({ data: v.data, tipo: v.tipo }), req.query);
  const canceladas = await reservas.cancelarLista(data, tipo, req.usuario.matricula);
  await registrarLog(req, 'cancelar_lista', `${tipo} ${data}: ${canceladas} reserva(s)`);
  res.json({ message: 'Lista cancelada.', canceladas });
}));

module.exports = router;
