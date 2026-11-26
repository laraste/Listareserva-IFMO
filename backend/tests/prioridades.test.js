// Prioridade: horario do SUAP, listas do setor, listas de docentes e niveis.
const test = require('node:test');
const assert = require('node:assert/strict');
const { HOJE, USUARIOS, ctx, subir, descer, zerar, relogio, chamar, logar, reservar, minha } = require('./ajuda');
const { diasDeContraturno } = require('../lib/horarios');
const { extrairMatriculas } = require('../lib/matriculas');

test.before(subir);
test.after(descer);
test.beforeEach(zerar);

const importar = (cookie, categoria, texto, extra = {}) => chamar('/api/admin/prioridades', {
  metodo: 'POST', cookie,
  corpo: { categoria, texto, data_inicio: '2026-01-01', data_fim: '2026-12-31', ...extra }
});
const listar = async (cookie, q = '') => (await chamar(`/api/admin/prioridades?${q}`, { cookie })).json;
const hojeDe = async (cookie, tipo = 'almoco') =>
  (await chamar('/api/reservas/hoje', { cookie })).json.refeicoes.find(r => r.tipo === tipo);

test('horario do SUAP: contraturno so quando ha aula nos dois turnos do dia', () => {
  assert.deepEqual(diasDeContraturno(['2M12 / 2V34', '3M1234']), { almoco: [1], jantar: [] });
  assert.deepEqual(diasDeContraturno(['35V12', '5N12', '3M56']), { almoco: [2], jantar: [4] });
  assert.deepEqual(diasDeContraturno(['', null, 'a combinar']), { almoco: [], jantar: [] });
});

test('extrai matriculas de listas coladas, CSV e tabelas copiadas', () => {
  const r = extrairMatriculas([
    'Matrícula;Nome',
    '20231012030001;Maria da Silva',
    '"20231012030002","João Souza"',
    '1\t20231012030003\tAna Lima\tInformática',
    'Aluno: Pedro (20231012030004) - bolsista',
    '20231012030001',
    '123.456.789-00',
    ''
  ].join('\n'));
  assert.deepEqual(r.itens.map(i => i.matricula),
    ['20231012030001', '20231012030002', '20231012030003', '20231012030004']);
  assert.deepEqual(r.itens.slice(0, 3).map(i => i.nome), ['Maria da Silva', 'João Souza', 'Ana Lima']);
  assert.equal(r.ignoradas, 2);
});

test('contraturno e detectado sozinho quando o estudante entra', async () => {
  const comAula = await logar('2023004'); // quarta: manha e tarde
  assert.equal((await hojeDe(comAula)).prioridade, 'contraturno');
  assert.equal((await hojeDe(comAula, 'jantar')).prioridade, null);

  const sem = await logar('2023001');
  await reservar(sem);
  await reservar(comAula);
  assert.equal((await minha(comAula)).posicao, 1);
  assert.equal((await minha(comAula)).categoria, 'contraturno');

  // Em outro dia da semana nao vale.
  relogio('12:05', '2026-11-26');
  assert.equal((await hojeDe(comAula)).prioridade, null);
});

test('o horario e relido a cada entrada, sem duplicar registros', async () => {
  const adm = await logar('900001');
  await logar('2023004');
  await logar('2023004');
  assert.equal((await listar(adm, 'origem=suap')).total, 1);

  const original = USUARIOS['2023004'].horarios;
  try {
    USUARIOS['2023004'].horarios = ['4M12'];
    const c = await logar('2023004');
    assert.equal((await hojeDe(c)).prioridade, null);
    assert.equal((await listar(adm, 'origem=suap')).total, 0);

    // Se o SUAP nao entregar o horario, o que havia e mantido.
    USUARIOS['2023004'].horarios = original;
    await logar('2023004');
    USUARIOS['2023004'].horarios = 'erro';
    const d = await logar('2023004');
    assert.equal((await hojeDe(d)).prioridade, 'contraturno');
  } finally {
    USUARIOS['2023004'].horarios = original;
  }
});

test('lista do setor: simulacao, importacao, lista completa e historico', async () => {
  const adm = await logar('900001');
  const previa = await importar(adm, 'bolsista', '2023001;Um\n2023002', { simular: true });
  assert.equal(previa.status, 200, previa.texto);
  assert.equal(previa.json.total, 2);
  assert.equal((await listar(adm)).total, 0, 'simular nao grava');

  assert.equal((await importar(adm, 'bolsista', '2023001;Um\n2023002')).status, 201);
  const a1 = await logar('2023001');
  const a2 = await logar('2023002');
  assert.equal((await hojeDe(a1)).prioridade, 'bolsista');
  await reservar(a1);
  await reservar(a2);

  // Lista completa nova: quem saiu perde a prioridade; outras categorias ficam.
  await importar(adm, 'gremista', '2023002');
  const troca = await importar(adm, 'bolsista', '2023003', { completa: true, simular: true });
  assert.equal(troca.json.removidas, 2);
  await importar(adm, 'bolsista', '2023003', { completa: true });
  assert.equal((await minha(a1)).prioridade, false);
  assert.equal((await minha(a2)).categoria, 'gremista');

  const todos = await listar(adm, 'inativos=sim');
  assert.equal(todos.total, 4, 'nada e apagado');
  const ativo = (await listar(adm, 'categoria=gremista')).prioridades[0];
  await chamar(`/api/admin/prioridades/${ativo.id}`, { metodo: 'DELETE', cookie: adm });
  assert.equal((await minha(a2)).prioridade, false);

  assert.equal((await importar(adm, 'bolsista', 'sem numeros')).status, 400);
  assert.equal((await importar(adm, 'vip', '2023001')).status, 400);
  assert.equal((await importar(adm, 'bolsista', '2023001', { data_fim: '2025-01-01' })).status, 400);
  assert.equal((await importar(a1, 'bolsista', '2023001')).status, 403);
});

test('niveis: o setor pode colocar uma categoria acima ou desligar', async () => {
  const adm = await logar('900001');
  await importar(adm, 'bolsista', '2023001');
  await importar(adm, 'auxilio_alimentacao', '2023002');
  const a1 = await logar('2023001');
  const a2 = await logar('2023002');
  const a4 = await logar('2023004');
  await reservar(a1);
  await reservar(a2);
  await reservar(a4);
  // Mesmo nivel: ordem de inscricao.
  assert.equal((await minha(a1)).posicao, 1);

  const regras = (await chamar('/api/admin/regras', { cookie: adm })).json.regras;
  const salvar = (mudancas) => chamar('/api/admin/regras', {
    metodo: 'PUT', cookie: adm, corpo: { ...regras, ...mudancas }
  });
  assert.equal((await salvar({ niveis: { ...regras.niveis, auxilio_alimentacao: 3, bolsista: 0 } })).status, 200);
  assert.equal((await minha(a2)).posicao, 1);
  assert.equal((await minha(a4)).posicao, 2);
  assert.equal((await minha(a1)).prioridade, false);

  await salvar({ contraturno_automatico: false });
  assert.equal((await minha(a4)).prioridade, false);
});

test('docente envia a propria lista; vale so nos dias e na refeicao escolhidos', async () => {
  const doc = await logar('900004');
  const outro = await logar('900002');
  const aluno = await logar('2023001');
  assert.equal((await chamar('/api/auth/me', { cookie: doc })).json.usuario.professor, true);
  assert.equal((await chamar('/api/professor/listas', { cookie: aluno })).status, 403);
  assert.equal((await chamar('/api/professor/listas', { cookie: outro })).status, 403);
  assert.equal((await chamar('/api/admin/prioridades', { cookie: doc })).status, 403);

  const enviar = (extra = {}) => chamar('/api/professor/listas', {
    metodo: 'POST', cookie: doc,
    corpo: {
      texto: '2023001\n2023002', refeicao: 'almoco', data_inicio: HOJE, data_fim: '2026-12-18',
      dias_semana: [3], observacao: 'Laboratório de redes', ...extra
    }
  });
  assert.equal((await enviar({ dias_semana: [] })).status, 400);
  assert.equal((await enviar({ data_inicio: '2026-01-01', data_fim: '2026-02-01' })).status, 400);
  assert.equal((await enviar({ data_fim: '2027-12-31' })).status, 400);
  assert.equal((await enviar({ simular: true })).json.total, 2);
  assert.equal((await enviar()).json.novas, 2);
  assert.equal((await enviar()).json.novas, 0, 'reenviar nao duplica');

  assert.equal((await hojeDe(aluno)).prioridade, 'contraturno');
  assert.equal((await hojeDe(aluno, 'jantar')).prioridade, null);
  await reservar(aluno);

  const minhas = (await chamar('/api/professor/listas', { cookie: doc })).json.listas;
  assert.equal(minhas.length, 2);
  const alvo = minhas.find(l => l.matricula === '2023001');

  // Outro docente (papel dado no painel) nao mexe na lista alheia.
  const adm = await logar('900001');
  await chamar('/api/admin/papeis/900002', { metodo: 'PUT', cookie: adm, corpo: { papel: 'professor' } });
  assert.equal((await chamar(`/api/professor/listas/${alvo.id}`, { metodo: 'DELETE', cookie: outro })).status, 404);
  assert.equal((await chamar('/api/professor/listas', { cookie: outro })).json.listas.length, 0);

  assert.equal((await chamar(`/api/professor/listas/${alvo.id}`, { metodo: 'DELETE', cookie: doc })).status, 200);
  assert.equal((await minha(aluno)).prioridade, false);
  const [[log]] = await ctx.pool.query("SELECT COUNT(*) AS n FROM logs_admin WHERE acao = 'lista_contraturno'");
  assert.equal(Number(log.n), 2);
});
