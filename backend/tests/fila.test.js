// Regras da fila: janela, prioridade, fechamento, cancelamento, presenca,
// calendario, relatorios e carga simultanea.
const test = require('node:test');
const assert = require('node:assert/strict');
const { HOJE, ctx, subir, descer, zerar, relogio, chamar, logar, reservar, minha } = require('./ajuda');

test.before(subir);
test.after(descer);
test.beforeEach(zerar);

const resumo = async (cookie, data = HOJE) =>
  (await chamar(`/api/admin/resumo?data=${data}`, { cookie })).json.refeicoes;
const regrasAtuais = async (cookie) => (await chamar('/api/admin/regras', { cookie })).json.regras;
const salvarRegras = async (cookie, mudancas) => {
  const r = await chamar('/api/admin/regras', {
    metodo: 'PUT', cookie, corpo: { ...await regrasAtuais(cookie), ...mudancas }
  });
  assert.equal(r.status, 200, r.texto);
};
const ajustarDia = (cookie, data, refeicao, extra = {}) =>
  chamar('/api/admin/dias', { metodo: 'PUT', cookie, corpo: { data, refeicoes: [refeicao], ...extra } });
const darPrioridade = (cookie, texto) => chamar('/api/admin/prioridades', {
  metodo: 'POST', cookie,
  corpo: { categoria: 'auxilio_alimentacao', texto, data_inicio: '2026-01-01', data_fim: '2026-12-31' }
});
const cancelar = (cookie, id) => chamar(`/api/reservas/${id}`, { metodo: 'DELETE', cookie });

// Tres alunos no almoco de hoje, com 2 vagas: o terceiro fica na espera.
async function listaCheia() {
  const cookies = [];
  for (const m of ['2023001', '2023002', '2023003']) {
    const c = await logar(m);
    assert.equal((await reservar(c)).status, 201);
    cookies.push(c);
  }
  return cookies;
}

test('so aceita reservas dentro da janela', async () => {
  const a = await logar('2023001');
  relogio('11:59');
  assert.match((await reservar(a)).json.error, /abrem às 12:00/);
  relogio('12:20');
  assert.match((await reservar(a)).json.error, /encerraram/);
  relogio('12:19');
  assert.equal((await reservar(a)).status, 201);
});

test('fila: auxilio vem primeiro, posicao provisoria, duplicada e volta para o fim', async () => {
  const adm = await logar('900001');
  await darPrioridade(adm, '2023003');
  const [a1, a2, a3] = await listaCheia();

  assert.equal((await minha(a3)).posicao, 1);
  assert.equal((await minha(a3)).prioridade, true);
  assert.equal((await minha(a1)).posicao, 2);
  const segundo = await minha(a2);
  assert.equal(segundo.situacao, 'espera');
  assert.equal(segundo.provisoria, true);
  assert.equal((await reservar(a1)).status, 409);

  // Quem cancela e reserva de novo vai para o fim.
  const primeira = await minha(a1);
  assert.equal((await cancelar(a2, primeira.id)).status, 404, 'nao cancela a de outra pessoa');
  assert.equal((await cancelar(a1, primeira.id)).status, 200);
  assert.equal((await minha(a2)).situacao, 'confirmada');
  assert.equal((await reservar(a1)).status, 201);
  assert.equal((await minha(a1)).posicao, 3);

  // Nada do historico se perde.
  const eventos = (await chamar(`/api/admin/reservas/${primeira.id}/eventos`, { cookie: adm })).json.eventos;
  assert.deepEqual(eventos.map(e => e.evento), ['criada', 'cancelada', 'reativada']);
});

test('lista fechada nao muda quando o padrao de vagas ou as prioridades mudam', async () => {
  const adm = await logar('900001');
  const [a1, , a3] = await listaCheia();
  relogio('12:21');
  assert.equal((await minha(a1)).provisoria, false);
  assert.equal((await minha(a3)).situacao, 'espera');

  await salvarRegras(adm, { vagas_padrao: { almoco: 50, jantar: 50 } });
  await darPrioridade(adm, '2023003');
  assert.equal((await minha(a3)).situacao, 'espera');
  assert.equal((await minha(a3)).posicao, 3);

  // No dia seguinte o historico continua igual.
  relogio('12:05', '2026-11-26');
  await salvarRegras(adm, { vagas_padrao: { almoco: 0, jantar: 0 } });
  const r = await resumo(adm, HOJE);
  assert.equal(r.almoco.vagas, 2);
  assert.equal(r.almoco.confirmados, 2);
  assert.equal(r.almoco.espera, 1);
});

test('ajuste de vagas de um dia ja fechado redistribui so aquele dia', async () => {
  const adm = await logar('900001');
  const [, , a3] = await listaCheia();
  relogio('12:30');
  await minha(a3);
  assert.equal((await ajustarDia(adm, HOJE, { tipo: 'almoco', vagas: 3 })).status, 200);
  assert.equal((await minha(a3)).situacao, 'confirmada');
});

test('cancelamento depois do fechamento promove a espera e respeita o prazo', async () => {
  const [a1, a2, a3] = await listaCheia();
  relogio('12:40');
  const r1 = await minha(a1);
  assert.equal(r1.pode_cancelar, true);
  assert.equal((await cancelar(a1, r1.id)).status, 200);
  assert.equal((await minha(a3)).situacao, 'confirmada');

  relogio('13:00');
  const r2 = await minha(a2);
  assert.equal(r2.pode_cancelar, false);
  assert.match((await cancelar(a2, r2.id)).json.error, /13:00/);
});

test('cantina: QR, matricula, repeticao, espera, faltas, justificativa e suspensao', async () => {
  const adm = await logar('900001');
  const [a1, , a3] = await listaCheia();
  const presenca = (codigo, extra = {}) => chamar('/api/cantina/presenca', {
    metodo: 'POST', cookie: adm, corpo: { codigo, tipo: 'almoco', ...extra }
  });
  const encerrar = () => chamar('/api/cantina/encerrar', { metodo: 'POST', cookie: adm, corpo: { tipo: 'almoco' } });

  assert.equal((await presenca('2023001')).status, 409, 'lista ainda aberta');
  relogio('12:30');
  assert.match((await encerrar()).json.error, /Nenhuma presença/);

  const r1 = await minha(a1);
  const qr = await chamar(`/api/reservas/${r1.id}/qr`, { cookie: a1 });
  assert.equal(qr.status, 200);
  assert.match(qr.headers.get('content-type'), /svg/);
  assert.equal((await chamar(`/api/reservas/${r1.id}/qr`, { cookie: a3 })).status, 404);

  const { gerarCodigo } = require('../lib/codigo');
  assert.equal((await presenca(`RSV.${r1.id}.${'x'.repeat(22)}`)).status, 400, 'QR falso');
  assert.equal((await presenca(gerarCodigo(r1.id))).json.reserva.presenca, 'presente');
  const repetida = await presenca('2023001');
  assert.equal(repetida.status, 409);
  assert.equal(repetida.json.codigo, 'repetida');
  assert.equal((await presenca('2029999')).status, 404);

  const espera = await presenca('2023003');
  assert.equal(espera.json.codigo, 'espera');
  assert.equal(espera.json.reserva.nome, 'Aluno Tres');

  assert.equal((await encerrar()).json.faltas, 1, 'so o confirmado ausente leva falta');
  const doDia = await resumo(adm);
  assert.equal(doDia.almoco.presentes, 1);
  assert.equal(doDia.almoco.faltas, 1);

  // Suspensao so quando a regra esta ligada.
  const a2 = await logar('2023002');
  relogio('18:05');
  assert.equal((await reservar(a2, 'jantar')).status, 201);
  relogio('12:05', '2026-11-26');
  await salvarRegras(adm, { faltas_limite: 1, suspensao_dias: 7 });
  const bloqueado = await reservar(a2);
  assert.equal(bloqueado.status, 403);
  assert.match(bloqueado.json.error, /suspensas até 02\/12\/2026/);

  const [[falta]] = await ctx.pool.query('SELECT id FROM reservas WHERE falta = 1');
  const just = await chamar(`/api/admin/reservas/${falta.id}/justificar-falta`, {
    metodo: 'POST', cookie: adm, corpo: { justificativa: 'Atestado' }
  });
  assert.equal(just.status, 200);
  assert.equal((await reservar(a2)).status, 201);
});

test('liberar alguem da espera fica registrado e pode ser desfeito', async () => {
  const adm = await logar('900001');
  const [, , a3] = await listaCheia();
  relogio('12:30');
  const r = await chamar('/api/cantina/presenca', {
    metodo: 'POST', cookie: adm, corpo: { codigo: '2023003', tipo: 'almoco', forcar: true }
  });
  assert.equal(r.status, 200, r.texto);
  assert.equal(r.json.reserva.situacao, 'confirmada');
  await chamar(`/api/cantina/presenca/${r.json.reserva.id}`, { metodo: 'DELETE', cookie: adm });
  assert.equal((await minha(a3)).situacao, 'espera');
});

test('calendario: fim de semana, excecao, dia sem refeicao, horario e passado', async () => {
  const adm = await logar('900001');
  const a = await logar('2023001');

  relogio('12:05', '2026-11-29'); // domingo
  assert.match((await reservar(a)).json.error, /Não há almoço/);
  await ajustarDia(adm, '2026-11-29', { tipo: 'almoco', funcionamento: 'com_refeicao' });
  assert.equal((await reservar(a)).status, 201);

  relogio('12:05');
  assert.equal((await reservar(a)).status, 201);
  const sem = await ajustarDia(adm, HOJE, { tipo: 'almoco', funcionamento: 'sem_refeicao' },
    { observacao: 'Feriado' });
  assert.equal(sem.json.canceladas, 1);
  assert.equal((await reservar(a)).status, 403);

  await ajustarDia(adm, HOJE, { tipo: 'jantar', abre_em: '12:00', fecha_em: '12:30' });
  assert.equal((await reservar(a, 'jantar')).status, 201);
  assert.equal((await ajustarDia(adm, HOJE, { tipo: 'jantar', abre_em: '13:00', fecha_em: '12:30' })).status, 400);
  assert.equal((await ajustarDia(adm, '2026-11-24', { tipo: 'jantar', vagas: 1 })).status, 409);

  const cal = await chamar('/api/admin/calendario?de=2026-11-28&ate=2026-11-30', { cookie: adm });
  assert.deepEqual(cal.json.dias.map(d => d.com_refeicao), [false, false, true, false, true, true]);
});

test('setor inclui manualmente (no fim da fila) e nao altera listas passadas', async () => {
  const adm = await logar('900001');
  await listaCheia();
  relogio('12:30');
  const incluir = (corpo) => chamar('/api/admin/reservas', {
    metodo: 'POST', cookie: adm, corpo: { tipo: 'almoco', justificativa: 'Sem celular', ...corpo }
  });

  assert.equal((await incluir({ matricula: '2029999' })).status, 400, 'precisa do nome');
  assert.equal((await incluir({ matricula: '2023004', nome: 'Quatro', justificativa: '' })).status, 400);
  const r = await incluir({ matricula: '2029999', nome: 'Aluna Nova' });
  assert.equal(r.status, 201, r.texto);
  assert.equal(r.json.reserva.posicao, 4);
  assert.equal(r.json.reserva.situacao, 'espera');
  assert.equal(r.json.reserva.origem, 'setor');
  assert.equal((await incluir({ matricula: '2023001' })).status, 409);
  relogio('17:00');
  const cedo = await incluir({ matricula: '2023004', nome: 'Q', tipo: 'jantar' });
  assert.match(cedo.json.error, /Aguarde a abertura/);

  relogio('09:00', '2026-11-26');
  assert.equal((await chamar(`/api/admin/reservas/${r.json.reserva.id}`, { metodo: 'DELETE', cookie: adm })).status, 409);
  assert.equal((await chamar(`/api/admin/lista?data=${HOJE}&tipo=almoco`, { metodo: 'DELETE', cookie: adm })).status, 409);
});

test('relatorio CSV completo e protegido contra formulas; lista paginada', async () => {
  const adm = await logar('900001');
  await ctx.pool.query('INSERT INTO usuarios (matricula, nome) VALUES ?',
    [Array.from({ length: 130 }, (_, i) => [`r${1000 + i}`, i === 0 ? '=HYPERLINK("x")' : `Pessoa; ${i}`])]);
  await ctx.pool.query(
    `INSERT INTO reservas (usuario_id, tipo_refeicao, data_reserva)
     SELECT id, 'jantar', '2024-05-10' FROM usuarios WHERE matricula LIKE 'r1%'`);

  const p2 = (await chamar('/api/admin/reservas?ano=2024&pagina=2', { cookie: adm })).json;
  assert.equal(p2.total, 130);
  assert.equal(p2.paginas, 2);
  assert.equal(p2.reservas.length, 30);

  const csv = await chamar('/api/admin/reservas.csv?ano=2024', { cookie: adm });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-disposition'), /reservas-2024\.csv/);
  assert.equal(csv.texto.trim().split('\r\n').length, 131);
  assert.ok(csv.texto.includes(`"'=HYPERLINK(""x"")"`));

  const logs = (await chamar('/api/admin/logs', { cookie: adm })).json.logs;
  assert.equal(logs[0].acao, 'exportar_csv');
});

// 180 de uma vez: o Windows de uso pessoal recusa mais de ~200 conexoes no
// mesmo instante (bem acima das 10 conexoes de banco, que travavam o sistema).
test('pico de acesso: 180 reservas simultaneas, sem travar e sem posicao repetida', { timeout: 60000 }, async () => {
  const jwt = require('jsonwebtoken');
  await ctx.pool.query('INSERT INTO usuarios (matricula, nome, tipo_usuario, campus) VALUES ?',
    [Array.from({ length: 180 }, (_, i) => [`c${1000 + i}`, `Carga ${i}`, 'Aluno', 'MO'])]);
  const [us] = await ctx.pool.query('SELECT id FROM usuarios ORDER BY id');
  const cookies = us.map(u => `sessao_reserva=${jwt.sign({ uid: u.id, v: 0 }, process.env.JWT_SECRET)}`);

  const respostas = await Promise.all(cookies.map(c => reservar(c)));
  assert.deepEqual([...new Set(respostas.map(r => r.status))], [201]);

  // Fechamento disputado por varias consultas ao mesmo tempo.
  relogio('12:21');
  await Promise.all(cookies.slice(0, 40).map(c => minha(c)));
  const [[r]] = await ctx.pool.query(
    `SELECT COUNT(*) AS total, COUNT(DISTINCT posicao_final) AS posicoes,
            SUM(situacao_final = 'confirmada') AS confirmadas FROM reservas`);
  assert.equal(Number(r.total), 180);
  assert.equal(Number(r.posicoes), 180);
  assert.equal(Number(r.confirmadas), 2);

  // Cancelamentos simultaneos nao podem promover gente demais.
  const [confirmadas] = await ctx.pool.query(
    "SELECT id, usuario_id FROM reservas WHERE situacao_final = 'confirmada'");
  const porUsuario = new Map(us.map((u, i) => [u.id, cookies[i]]));
  await Promise.all(confirmadas.map(c => cancelar(porUsuario.get(c.usuario_id), c.id)));
  const [[depois]] = await ctx.pool.query(
    "SELECT COUNT(*) AS n FROM reservas WHERE status = 'ativa' AND situacao_final = 'confirmada'");
  assert.equal(Number(depois.n), 2);
});

test('retencao: primeiro so mostra, depois apaga apenas o que passou do prazo', async () => {
  await logar('2023001');
  await ctx.pool.query("INSERT INTO usuarios (matricula, nome, ultimo_login) VALUES ('antigo', 'A', '2020-01-01')");
  await ctx.pool.query(
    `INSERT INTO reservas (usuario_id, tipo_refeicao, data_reserva)
     SELECT id, 'jantar', '2020-01-02' FROM usuarios WHERE matricula = 'antigo'`);
  const { limpar } = require('../services/retencao');
  const previa = await limpar({ meses: 24 });
  assert.equal(previa.totais.reservas, 1);
  const contar = async () => Number((await ctx.pool.query('SELECT COUNT(*) AS n FROM usuarios'))[0][0].n);
  assert.equal(await contar(), 2);
  await limpar({ meses: 24, aplicar: true });
  assert.equal(await contar(), 1);
});
