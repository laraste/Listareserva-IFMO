const express = require('express');
const pool = require('../db');
const config = require('../config');
const { exigirLogin } = require('../middleware/auth');
const { TIPOS, hoje, estadoJanela, anoValido } = require('../lib/datas');
const fila = require('../services/fila');

const router = express.Router();
router.use(exigirLogin);

function podeReservar(usuario) {
  // Servidores usam o sistema so como administradores/consulta.
  return !/servidor|professor|t[eé]cnico/i.test(usuario.tipo_usuario || '');
}

// GET /api/reservas/hoje -> situacao das duas refeicoes de hoje para o usuario
router.get('/hoje', async (req, res) => {
  try {
    const data = hoje();
    const [resumo, minhas, prioridade] = await Promise.all([
      fila.resumoDia(data),
      fila.consultar({ data, usuarioId: req.usuario.id }),
      fila.temPrioridade(req.usuario.matricula, data)
    ]);

    const refeicoes = TIPOS.map(tipo => {
      const minha = minhas.find(r => r.tipo_refeicao === tipo) || null;
      const r = resumo[tipo];
      return {
        tipo,
        janela: estadoJanela(tipo),
        vagas: r.vagas,
        inscritos: r.inscritos,
        minha_reserva: minha && {
          id: minha.id,
          status: minha.status,
          situacao: minha.situacao,
          posicao: minha.posicao,
          prioridade: minha.prioridade
        }
      };
    });

    res.json({
      data,
      prioridade,
      pode_reservar: podeReservar(req.usuario),
      validar_janela: config.validarJanela,
      refeicoes
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao consultar as refeicoes de hoje.' });
  }
});

// GET /api/reservas/minhas?ano=2026&tipo=almoco -> historico do usuario
router.get('/minhas', async (req, res) => {
  try {
    const ano = req.query.ano ? anoValido(req.query.ano) : null;
    if (req.query.ano && !ano) return res.status(400).json({ error: 'Ano invalido.' });
    const tipo = TIPOS.includes(req.query.tipo) ? req.query.tipo : null;

    const reservas = await fila.consultar({ usuarioId: req.usuario.id, ano, tipo, limite: 500 });

    const [anos] = await pool.query(
      `SELECT DISTINCT YEAR(data_reserva) AS ano FROM reservas
        WHERE usuario_id = ? ORDER BY ano DESC`,
      [req.usuario.id]
    );
    res.json({ reservas, anos: anos.map(a => a.ano) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar o historico.' });
  }
});

// GET /api/reservas/fila?tipo=almoco|jantar -> lista do dia com as posicoes
// Visivel para qualquer estudante logado (e a fila que aparece em
// "Minha posicao"). Nao devolve matricula nem dados de contato.
router.get('/fila', async (req, res) => {
  const tipo = TIPOS.includes(req.query.tipo) ? req.query.tipo : 'almoco';
  try {
    const data = hoje();
    const [lista, vagas] = await Promise.all([
      fila.consultar({ data, tipo }),
      fila.vagasDoDia(data)
    ]);

    const ativas = lista.filter(r => r.status === 'ativa');
    res.json({
      data,
      tipo,
      vagas: vagas[tipo]?.vagas || 0,
      inscritos: ativas.length,
      reservas: ativas.map(r => ({
        posicao: r.posicao,
        nome: r.nome,
        prioridade: r.prioridade,
        situacao: r.situacao,
        sou_eu: r.usuario_id === req.usuario.id
      }))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar a lista de posicoes.' });
  }
});

// POST /api/reservas  { tipo_refeicao } -> reserva para HOJE
// O usuario vem da sessao; a prioridade e decidida pelo servidor (auxilio).
router.post('/', async (req, res) => {
  const tipo = req.body?.tipo_refeicao;
  if (!TIPOS.includes(tipo)) {
    return res.status(400).json({ error: 'Refeicao invalida (almoco ou jantar).' });
  }
  if (!podeReservar(req.usuario)) {
    return res.status(403).json({ error: 'Apenas estudantes podem reservar refeicoes.' });
  }

  const janela = estadoJanela(tipo);
  if (!janela.aberta) {
    const msg = janela.estado === 'antes'
      ? `As inscricoes do ${tipo === 'almoco' ? 'almoco' : 'jantar'} abrem as ${janela.inicio}.`
      : `As inscricoes do ${tipo === 'almoco' ? 'almoco' : 'jantar'} encerraram as ${janela.fim}.`;
    return res.status(403).json({ error: msg });
  }

  const data = hoje();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const prioridade = await fila.temPrioridade(req.usuario.matricula, data, conn) ? 1 : 0;

    const [existente] = await conn.query(
      `SELECT id, status FROM reservas
        WHERE usuario_id = ? AND tipo_refeicao = ? AND data_reserva = ? FOR UPDATE`,
      [req.usuario.id, tipo, data]
    );

    let id;
    if (existente.length > 0) {
      if (existente[0].status === 'ativa') {
        await conn.rollback();
        return res.status(409).json({ error: 'Voce ja possui reserva para esta refeicao hoje.' });
      }
      // Reserva cancelada antes: reativa, mas entra no fim da fila.
      id = existente[0].id;
      await conn.query(
        `UPDATE reservas
            SET status = 'ativa', prioridade = ?, criada_em = NOW(3),
                cancelada_em = NULL, cancelada_por = NULL
          WHERE id = ?`,
        [prioridade, id]
      );
    } else {
      const [r] = await conn.query(
        `INSERT INTO reservas (usuario_id, tipo_refeicao, data_reserva, prioridade)
         VALUES (?, ?, ?, ?)`,
        [req.usuario.id, tipo, data, prioridade]
      );
      id = r.insertId;
    }

    await conn.commit();

    const [reserva] = await fila.consultar({ data, tipo, usuarioId: req.usuario.id });
    res.status(201).json({ reserva });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Voce ja possui reserva para esta refeicao hoje.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Erro ao registrar a reserva.' });
  } finally {
    conn.release();
  }
});

// DELETE /api/reservas/:id -> o proprio usuario cancela (so reservas de hoje)
router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Reserva invalida.' });

  try {
    const [r] = await pool.query(
      `UPDATE reservas
          SET status = 'cancelada', cancelada_em = NOW(), cancelada_por = ?
        WHERE id = ? AND usuario_id = ? AND status = 'ativa' AND data_reserva = ?`,
      [req.usuario.matricula, id, req.usuario.id, hoje()]
    );
    if (r.affectedRows === 0) {
      return res.status(404).json({ error: 'Reserva nao encontrada ou ja cancelada.' });
    }
    res.json({ message: 'Reserva cancelada.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao cancelar a reserva.' });
  }
});

module.exports = router;
