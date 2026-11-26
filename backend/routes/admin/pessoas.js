// Papeis de acesso e registro de acoes.
const express = require('express');
const pool = require('../../db');
const config = require('../../config');
const { exigirPapel } = require('../../middleware/auth');
const { agoraSql } = require('../../lib/datas');
const { ErroApp, rota } = require('../../lib/erros');
const v = require('../../lib/validacao');
const { PAPEIS } = require('../../services/usuarios');
const { registrarLog } = require('../../services/auditoria');

const router = express.Router();

// GET /api/admin/papeis -> administradores fixos (.env) + cadastrados
router.get('/papeis', rota(async (req, res) => {
  const [banco] = await pool.query(
    `SELECT p.matricula, p.papel, COALESCE(u.nome, p.nome) AS nome
       FROM papeis p LEFT JOIN usuarios u ON u.matricula = p.matricula
      ORDER BY p.papel, nome`
  );
  const [fixos] = config.adminMatriculas.length
    ? await pool.query('SELECT matricula, nome FROM usuarios WHERE matricula IN (?)', [config.adminMatriculas])
    : [[]];
  res.json({
    papeis: [
      ...config.adminMatriculas.map(matricula => ({
        matricula, papel: 'admin', fixo: true,
        nome: fixos.find(u => u.matricula === matricula)?.nome || null
      })),
      ...banco.filter(p => !config.adminMatriculas.includes(p.matricula)).map(p => ({ ...p, fixo: false }))
    ]
  });
}));

// So administradores mudam acessos.
const soAdmin = exigirPapel();

function matriculaEditavel(req) {
  const matricula = v.validar(v.matricula, req.params.matricula);
  if (config.adminMatriculas.includes(matricula)) {
    throw new ErroApp(409, 'Este administrador é definido no servidor (.env) e não pode ser alterado aqui.');
  }
  if (matricula === req.usuario.matricula) throw new ErroApp(409, 'Você não pode alterar o próprio acesso.');
  return matricula;
}

router.put('/papeis/:matricula', soAdmin, rota(async (req, res) => {
  const matricula = matriculaEditavel(req);
  const { papel, nome } = v.validar(v.z.object({
    papel: v.z.enum(PAPEIS, 'Papel inválido.'),
    nome: v.opcional(v.texto(150))
  }), req.body);
  await pool.query(
    `INSERT INTO papeis (matricula, papel, nome, criado_por, criado_em) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE papel = VALUES(papel), nome = COALESCE(VALUES(nome), nome)`,
    [matricula, papel, nome || null, req.usuario.matricula, agoraSql()]
  );
  await registrarLog(req, 'definir_papel', `${matricula}: ${papel}`);
  res.json({ message: 'Acesso salvo.' });
}));

router.delete('/papeis/:matricula', soAdmin, rota(async (req, res) => {
  const matricula = matriculaEditavel(req);
  const [r] = await pool.query('DELETE FROM papeis WHERE matricula = ?', [matricula]);
  if (r.affectedRows === 0) throw new ErroApp(404, 'Acesso não encontrado.');
  await registrarLog(req, 'remover_papel', matricula);
  res.json({ message: 'Acesso removido.' });
}));

// GET /api/admin/logs?pagina=
router.get('/logs', rota(async (req, res) => {
  const { pagina } = v.validar(v.z.object({ pagina: v.pagina }), req.query);
  const porPagina = 50;
  const [[[{ total }]], [logs]] = await Promise.all([
    pool.query('SELECT COUNT(*) AS total FROM logs_admin'),
    pool.query(
      `SELECT l.criado_em, l.admin_matricula, u.nome, l.acao, l.detalhes
         FROM logs_admin l LEFT JOIN usuarios u ON u.matricula = l.admin_matricula
        ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      [porPagina, (pagina - 1) * porPagina]
    )
  ]);
  res.json({ logs, pagina, paginas: Math.max(1, Math.ceil(Number(total) / porPagina)) });
}));

module.exports = router;
