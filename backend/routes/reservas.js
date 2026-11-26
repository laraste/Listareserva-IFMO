// Rotas do estudante. Cada um so enxerga as proprias reservas.
const express = require('express');
const QRCode = require('qrcode');
const pool = require('../db');
const { exigirLogin } = require('../middleware/auth');
const { limitarEscrita } = require('../middleware/seguranca');
const { TIPOS, hoje } = require('../lib/datas');
const { ErroApp, rota } = require('../lib/erros');
const v = require('../lib/validacao');
const { gerarCodigo } = require('../lib/codigo');
const dias = require('../services/dias');
const reservas = require('../services/reservas');
const { obterRegras, suspensao } = require('../services/regras');
const { prioridadeDe } = require('../services/prioridades');
const { motivoSemReserva } = require('../services/usuarios');

const router = express.Router();
router.use(exigirLogin, limitarEscrita);

// O que o aluno pode saber da propria reserva.
function publica(r) {
  return r && {
    id: r.id,
    data: r.data_reserva,
    tipo: r.tipo_refeicao,
    status: r.status,
    situacao: r.situacao,
    posicao: r.posicao,
    provisoria: r.provisoria,
    prioridade: r.prioridade,
    categoria: r.categoria,
    presenca: r.presenca
  };
}

// GET /api/reservas/hoje -> situacao das duas refeicoes de hoje
router.get('/hoje', rota(async (req, res) => {
  await dias.fecharPendentes();
  const data = hoje();
  const [doDia, minhas, totais, prioridades, doSuap, bloqueio, regras] = await Promise.all([
    dias.obterDoisDoDia(data),
    reservas.consultar({ data, usuarioId: req.usuario.id }),
    pool.query(
      `SELECT tipo_refeicao AS tipo, COUNT(*) AS n FROM reservas
        WHERE data_reserva = ? AND status = 'ativa' GROUP BY tipo_refeicao`, [data]
    ).then(([r]) => Object.fromEntries(r.map(x => [x.tipo, Number(x.n)]))),
    Promise.all(TIPOS.map(t => prioridadeDe(req.usuario.matricula, data, t))),
    pool.query(
      `SELECT refeicao, dias_semana FROM prioridades
        WHERE matricula = ? AND origem = 'suap' AND ativo = 1 AND ? BETWEEN data_inicio AND data_fim`,
      [req.usuario.matricula, data]
    ).then(([r]) => r),
    suspensao(req.usuario.id),
    obterRegras()
  ]);

  const motivo = motivoSemReserva(req.usuario);
  res.json({
    data,
    // Dias (0 = domingo) em que o horario do SUAP indica aula nos dois turnos.
    contraturno_suap: regras.contraturno_automatico ? Object.fromEntries(TIPOS.map(t =>
      [t, (doSuap.find(p => p.refeicao === t)?.dias_semana || '').split(',').filter(Boolean).map(Number)])) : null,
    pode_reservar: !motivo && !bloqueio,
    motivo_bloqueio: motivo,
    suspensao: bloqueio,
    refeicoes: TIPOS.map((tipo, i) => {
      const dia = doDia[tipo];
      const minha = minhas.find(r => r.tipo_refeicao === tipo) || null;
      return {
        tipo,
        // Categoria que da prioridade nesta refeicao hoje, ou null.
        prioridade: prioridades[i].categoria,
        com_refeicao: dia.com_refeicao,
        observacao: dia.observacao,
        janela: dia.janela,
        vagas: dia.vagas,
        inscritos: totais[tipo] || 0,
        lista_fechada: dia.fechada,
        prazo_cancelamento: regras.prazo_cancelamento[tipo],
        minha_reserva: minha && { ...publica(minha), pode_cancelar: reservas.podeCancelar(minha, dia, regras) }
      };
    })
  });
}));

// GET /api/reservas/minhas?ano=2026&tipo=almoco&pagina=1 -> historico
const filtroHistorico = v.z.object({ ano: v.opcional(v.ano), tipo: v.opcional(v.tipo), pagina: v.pagina });

router.get('/minhas', rota(async (req, res) => {
  const { ano, tipo, pagina } = v.validar(filtroHistorico, req.query);
  await dias.fecharPendentes();
  const resultado = await reservas.paginar({ usuarioId: req.usuario.id, ano, tipo }, pagina, 30);
  const [anos] = await pool.query(
    'SELECT DISTINCT YEAR(data_reserva) AS ano FROM reservas WHERE usuario_id = ? ORDER BY ano DESC',
    [req.usuario.id]
  );
  res.json({ ...resultado, reservas: resultado.reservas.map(publica), anos: anos.map(a => a.ano) });
}));

// POST /api/reservas  { tipo_refeicao } -> reserva para HOJE
// O usuario vem da sessao; a prioridade e decidida pelo servidor (auxilio).
router.post('/', rota(async (req, res) => {
  const { tipo_refeicao: tipo } = v.validar(v.z.object({ tipo_refeicao: v.tipo }), req.body);
  res.status(201).json({ reserva: publica(await reservas.criar(req.usuario, tipo)) });
}));

// GET /api/reservas/:id/qr -> QR para confirmar presenca na cantina
router.get('/:id/qr', rota(async (req, res) => {
  const id = v.validar(v.id, req.params.id);
  const [r] = await reservas.consultar({ id, usuarioId: req.usuario.id, data: hoje() });
  if (!r || r.status !== 'ativa') throw new ErroApp(404, 'Reserva não encontrada.');
  const svg = await QRCode.toString(gerarCodigo(id), { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
  res.set('Cache-Control', 'no-store').type('image/svg+xml').send(svg);
}));

// DELETE /api/reservas/:id -> o proprio aluno cancela (hoje, dentro do prazo)
router.delete('/:id', rota(async (req, res) => {
  await reservas.cancelarPeloAluno(req.usuario, v.validar(v.id, req.params.id));
  res.json({ message: 'Reserva cancelada.' });
}));

module.exports = router;
