// Confirmacao de presenca na cantina (papeis: cantina, setor, admin).
const express = require('express');
const pool = require('../db');
const { exigirLogin, exigirPapel } = require('../middleware/auth');
const { hoje } = require('../lib/datas');
const { ErroApp, rota } = require('../lib/erros');
const v = require('../lib/validacao');
const { lerCodigo } = require('../lib/codigo');
const dias = require('../services/dias');
const reservas = require('../services/reservas');
const { registrarLog } = require('../services/auditoria');

const router = express.Router();
router.use(exigirLogin, exigirPapel('setor', 'cantina'));

// So o necessario para conferir a identidade.
function paraCantina(r) {
  return {
    id: r.id,
    matricula: r.matricula,
    nome: r.nome,
    foto_url: r.foto_url,
    tipo: r.tipo_refeicao,
    posicao: r.posicao,
    situacao: r.situacao,
    prioridade: r.prioridade,
    categoria: r.categoria,
    presenca: r.presenca,
    compareceu_em: r.compareceu_em
  };
}

// GET /api/cantina/lista?tipo= -> lista de hoje
router.get('/lista', rota(async (req, res) => {
  const { tipo } = v.validar(v.z.object({ tipo: v.tipo }), req.query);
  await dias.fecharPendentes();
  const data = hoje();
  const [dia, lista] = await Promise.all([
    dias.obterDia(data, tipo),
    reservas.consultar({ data, tipo })
  ]);
  res.json({ data, dia, reservas: lista.filter(r => r.status === 'ativa').map(paraCantina) });
}));

// POST /api/cantina/presenca { codigo, tipo, forcar }
// "codigo" e o conteudo do QR ou a matricula (digitada ou lida do cartao).
const entrada = v.z.object({
  codigo: v.z.string('Informe a matrícula ou o QR.').trim().min(3, 'Informe a matrícula ou o QR.').max(60, 'Código inválido.'),
  tipo: v.tipo,
  forcar: v.z.boolean().default(false)
});

router.post('/presenca', rota(async (req, res) => {
  const { codigo, tipo, forcar } = v.validar(entrada, req.body);
  let id;
  if (codigo.startsWith('RSV.')) {
    id = lerCodigo(codigo);
    if (!id) throw new ErroApp(400, 'QR inválido.');
    const [[r]] = await pool.query('SELECT tipo_refeicao AS tipo FROM reservas WHERE id = ?', [id]);
    if (r && r.tipo !== tipo) throw new ErroApp(409, 'Este QR é de outra refeição.');
  } else {
    const [[r]] = await pool.query(
      `SELECT r.id FROM reservas r JOIN usuarios u ON u.id = r.usuario_id
        WHERE u.matricula = ? AND r.data_reserva = ? AND r.tipo_refeicao = ? AND r.status = 'ativa'`,
      [codigo, hoje(), tipo]
    );
    if (!r) throw new ErroApp(404, 'Não há reserva ativa desta matrícula para a refeição.');
    id = r.id;
  }
  try {
    const r = await reservas.registrarPresenca(id, req.usuario.matricula, { forcar });
    if (forcar) await registrarLog(req, 'liberar_espera', `${r.matricula} ${tipo} ${r.data_reserva}`);
    res.json({ reserva: paraCantina(r) });
  } catch (err) {
    // Mostra quem e a pessoa junto com o aviso (ex.: lista de espera).
    if (err instanceof ErroApp && err.extra.codigo) {
      const [r] = await reservas.consultar({ id });
      err.extra.reserva = paraCantina(r);
    }
    throw err;
  }
}));

router.delete('/presenca/:id', rota(async (req, res) => {
  const id = v.validar(v.id, req.params.id);
  await reservas.desfazerPresenca(id, req.usuario.matricula);
  await registrarLog(req, 'desfazer_presenca', `reserva ${id}`);
  res.json({ message: 'Presença desfeita.' });
}));

// POST /api/cantina/encerrar { tipo, data? } -> marca falta de quem nao veio
router.post('/encerrar', rota(async (req, res) => {
  const { tipo, data = hoje() } = v.validar(v.z.object({ tipo: v.tipo, data: v.opcional(v.data) }), req.body);
  const faltas = await reservas.encerrarPresenca(data, tipo, req.usuario.matricula);
  await registrarLog(req, 'encerrar_presenca', `${tipo} ${data}: ${faltas} falta(s)`);
  res.json({ message: 'Presença encerrada.', faltas });
}));

module.exports = router;
