// Listas de docentes: estudantes com aula no contraturno.
const express = require('express');
const pool = require('../db');
const { exigirLogin } = require('../middleware/auth');
const { limitarEscrita } = require('../middleware/seguranca');
const { hoje, somarDias } = require('../lib/datas');
const { ErroApp, rota } = require('../lib/erros');
const v = require('../lib/validacao');
const { extrairMatriculas } = require('../lib/matriculas');
const prioridades = require('../services/prioridades');
const { registrarLog } = require('../services/auditoria');

const router = express.Router();
router.use(exigirLogin, (req, res, next) => next(
  req.usuario.professor || ['admin', 'setor'].includes(req.usuario.papel)
    ? undefined : new ErroApp(403, 'Área exclusiva para docentes.')
), limitarEscrita);

const MAXIMO = 200;

// GET /api/professor/listas -> o que eu enviei e ainda vale
router.get('/listas', rota(async (req, res) => {
  const [listas] = await pool.query(
    `SELECT p.id, p.matricula, COALESCE(u.nome, p.nome) AS nome, p.refeicao, p.dias_semana,
            p.data_inicio, p.data_fim, p.observacao
       FROM prioridades p LEFT JOIN usuarios u ON u.matricula = p.matricula
      WHERE p.origem = 'professor' AND p.criado_por = ? AND p.ativo = 1 AND p.data_fim >= ?
      ORDER BY p.data_inicio DESC, nome, p.matricula LIMIT 500`,
    [req.usuario.matricula, hoje()]
  );
  res.json({ listas });
}));

const envio = v.z.object({
  texto: v.z.string('Informe as matrículas.').max(40000, 'Lista grande demais.'),
  refeicao: v.tipo,
  data_inicio: v.data,
  data_fim: v.data,
  dias_semana: v.z.array(v.z.number().int().min(0).max(6), 'Escolha os dias da semana.')
    .min(1, 'Escolha pelo menos um dia da semana.').max(7),
  observacao: v.z.string('Informe a disciplina ou o motivo.').trim()
    .min(3, 'Informe a disciplina ou o motivo.').max(255, 'Texto longo demais.'),
  simular: v.z.boolean().default(false)
});

// POST /api/professor/listas
router.post('/listas', rota(async (req, res) => {
  const { texto, simular, ...dados } = v.validar(envio, req.body);
  if (dados.data_fim < dados.data_inicio) throw new ErroApp(400, 'O fim do período é anterior ao início.');
  if (dados.data_fim < hoje()) throw new ErroApp(400, 'O período já terminou.');
  if (dados.data_fim > somarDias(dados.data_inicio, 200)) {
    throw new ErroApp(400, 'O período pode ter no máximo um semestre (200 dias).');
  }
  const { itens, ignoradas } = extrairMatriculas(texto);
  if (itens.length === 0) throw new ErroApp(400, 'Nenhuma matrícula foi encontrada no texto.');
  if (itens.length > MAXIMO) throw new ErroApp(400, `Envie no máximo ${MAXIMO} matrículas por vez.`);
  if (simular) return res.json({ total: itens.length, ignoradas });

  const resultado = await prioridades.enviarLista({ ...dados, itens }, req.usuario.matricula);
  await registrarLog(req, 'lista_contraturno',
    `${resultado.total} matrícula(s), ${dados.refeicao}, ${dados.data_inicio} a ${dados.data_fim}: ${dados.observacao}`);
  res.status(201).json({ ...resultado, ignoradas });
}));

// DELETE /api/professor/listas/:id -> retira um estudante da propria lista
router.delete('/listas/:id', rota(async (req, res) => {
  const id = v.validar(v.id, req.params.id);
  const removida = await prioridades.desativar(id, req.usuario.matricula, { autor: req.usuario.matricula });
  if (!removida) throw new ErroApp(404, 'Registro não encontrado.');
  await registrarLog(req, 'remover_da_lista_contraturno', removida.matricula);
  res.json({ message: 'Removido da lista.' });
}));

module.exports = router;
