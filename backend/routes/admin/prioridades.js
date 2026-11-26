// Prioridades: listas do setor e consulta de todas as origens.
const express = require('express');
const pool = require('../../db');
const { ErroApp, rota } = require('../../lib/erros');
const v = require('../../lib/validacao');
const { extrairMatriculas } = require('../../lib/matriculas');
const prioridades = require('../../services/prioridades');
const { CATEGORIAS } = require('../../services/regras');
const { registrarLog } = require('../../services/auditoria');

const router = express.Router();
const POR_PAGINA = 100;
const MAXIMO = 3000;
const categoria = v.z.enum(CATEGORIAS, 'Categoria inválida.');

// GET /api/admin/prioridades?categoria=&origem=&busca=&inativos=sim&pagina=
const filtro = v.z.object({
  categoria: v.opcional(categoria),
  origem: v.opcional(v.z.enum(['importacao', 'professor', 'suap'], 'Origem inválida.')),
  busca: v.opcional(v.texto(60)),
  inativos: v.opcional(v.z.enum(['sim', 'nao'])),
  pagina: v.pagina
});

router.get('/prioridades', rota(async (req, res) => {
  const f = v.validar(filtro, req.query);
  const where = [];
  const params = [];
  if (f.categoria) { where.push('p.categoria = ?'); params.push(f.categoria); }
  if (f.origem) { where.push('p.origem = ?'); params.push(f.origem); }
  if (f.inativos !== 'sim') where.push('p.ativo = 1');
  if (f.busca) {
    where.push('(p.matricula LIKE ? OR p.nome LIKE ? OR u.nome LIKE ?)');
    const like = `%${f.busca.replace(/[\\%_]/g, c => '\\' + c)}%`;
    params.push(like, like, like);
  }
  const base = `FROM prioridades p
                LEFT JOIN usuarios u ON u.matricula = p.matricula
                LEFT JOIN usuarios autor ON autor.matricula = p.criado_por
                ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
  const [[[{ total }]], [linhas]] = await Promise.all([
    pool.query(`SELECT COUNT(*) AS total ${base}`, params),
    pool.query(
      `SELECT p.id, p.matricula, COALESCE(u.nome, p.nome) AS nome, p.categoria, p.origem, p.refeicao,
              p.dias_semana, p.data_inicio, p.data_fim, p.observacao, p.ativo,
              COALESCE(autor.nome, p.criado_por) AS autor ${base}
        ORDER BY p.ativo DESC, nome, p.matricula, p.id DESC LIMIT ? OFFSET ?`,
      [...params, POR_PAGINA, (f.pagina - 1) * POR_PAGINA]
    )
  ]);
  res.json({
    prioridades: linhas.map(l => ({ ...l, ativo: !!l.ativo })),
    total: Number(total),
    pagina: f.pagina,
    paginas: Math.max(1, Math.ceil(Number(total) / POR_PAGINA))
  });
}));

// POST /api/admin/prioridades
//   { categoria, data_inicio, data_fim, texto, observacao?, completa?, simular? }
const lista = v.z.object({
  categoria,
  data_inicio: v.data,
  data_fim: v.data,
  texto: v.z.string('Informe as matrículas.').max(250000, 'Lista grande demais.'),
  observacao: v.opcional(v.texto(255)),
  completa: v.z.boolean().default(false),
  simular: v.z.boolean().default(false)
});

router.post('/prioridades', rota(async (req, res) => {
  const { texto, ...dados } = v.validar(lista, req.body);
  if (dados.data_fim < dados.data_inicio) throw new ErroApp(400, 'O fim do período é anterior ao início.');
  const { itens, ignoradas } = extrairMatriculas(texto);
  if (itens.length === 0) throw new ErroApp(400, 'Nenhuma matrícula foi encontrada no texto.');
  if (itens.length > MAXIMO) throw new ErroApp(400, `Envie no máximo ${MAXIMO} matrículas por vez.`);

  const resumo = await prioridades.importar({ ...dados, itens }, req.usuario.matricula);
  if (!dados.simular) {
    await registrarLog(req, 'importar_prioridades',
      `${dados.categoria}: ${resumo.total} matrícula(s) de ${dados.data_inicio} a ${dados.data_fim}` +
      (resumo.removidas ? `; ${resumo.removidas} removida(s)` : ''));
  }
  res.status(dados.simular ? 200 : 201).json({ ...resumo, ignoradas });
}));

// DELETE /api/admin/prioridades/:id -> desativa
router.delete('/prioridades/:id', rota(async (req, res) => {
  const id = v.validar(v.id, req.params.id);
  const removida = await prioridades.desativar(id, req.usuario.matricula);
  if (!removida) throw new ErroApp(404, 'Registro não encontrado ou já desativado.');
  await registrarLog(req, 'desativar_prioridade',
    `${removida.matricula} ${removida.categoria} (${removida.data_inicio} a ${removida.data_fim})`);
  res.json({ message: 'Prioridade desativada.' });
}));

module.exports = router;
