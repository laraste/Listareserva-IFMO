// Teste de integracao: precisa de um MySQL acessivel (veja DB_* no ambiente).
// Usa um banco SEPARADO ("lista_reserva_teste") e um SUAP simulado local.
//   DB_HOST=localhost DB_PORT=3307 DB_USER=root npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

process.env.DB_NAME = 'lista_reserva_teste';
process.env.VALIDAR_JANELA = 'false';
process.env.JWT_SECRET = 'segredo-de-teste';
process.env.ADMIN_MATRICULAS = '900001';
process.env.DB_HOST = process.env.DB_HOST || 'localhost';
process.env.DB_USER = process.env.DB_USER || 'root';

// ---- SUAP simulado ----
const USUARIOS = {
  '900001': { senha: 'admin', nome: 'Setor Reservas', tipo: 'Servidor' },
  '2023001': { senha: 'a', nome: 'Aluno Um', tipo: 'Aluno' },
  '2023002': { senha: 'b', nome: 'Aluno Dois', tipo: 'Aluno' },
  '2023003': { senha: 'c', nome: 'Aluno Tres (auxilio)', tipo: 'Aluno' }
};
const suapFalso = http.createServer((req, res) => {
  let corpo = '';
  req.on('data', d => { corpo += d; });
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/token/pair') {
      const { username, password } = JSON.parse(corpo);
      const u = USUARIOS[username];
      if (!u || u.senha !== password) { res.statusCode = 401; return res.end('{"detail":"no"}'); }
      return res.end(JSON.stringify({ access: 'tok-' + username, refresh: 'x' }));
    }
    const matricula = (req.headers.authorization || '').replace('Bearer tok-', '');
    const u = USUARIOS[matricula];
    if (!u) { res.statusCode = 401; return res.end('{}'); }
    if (req.url === '/api/rh/eu/') {
      return res.end(JSON.stringify({
        identificacao: matricula, nome_usual: u.nome, campus: 'MO',
        tipo_usuario: u.tipo, email: matricula + '@ifrn.edu.br', foto: '/media/f.jpg'
      }));
    }
    if (req.url === '/api/ensino/meus-dados-aluno/') {
      if (u.tipo !== 'Aluno') { res.statusCode = 404; return res.end('{}'); }
      return res.end(JSON.stringify({ curso: 'Informatica' }));
    }
    res.statusCode = 404; res.end('{}');
  });
});

let base, servidor, pool;

async function chamar(caminho, { metodo = 'GET', corpo, cookie } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: {
      ...(corpo ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  let json = null;
  try { json = await r.json(); } catch (_) {}
  return { status: r.status, json, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}

async function logar(matricula) {
  const r = await chamar('/api/auth/login', { metodo: 'POST', corpo: { matricula, senha: USUARIOS[matricula].senha } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.cookie;
}

test.before(async () => {
  await new Promise(r => suapFalso.listen(0, r));
  process.env.SUAP_URL = `http://127.0.0.1:${suapFalso.address().port}`;

  // Cria o banco de teste a partir do schema real
  const admin = await mysql.createConnection({
    host: process.env.DB_HOST, port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD || '', multipleStatements: true
  });
  await admin.query('DROP DATABASE IF EXISTS lista_reserva_teste');
  const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'schema.sql'), 'utf8')
    .replace(/lista_reserva/g, 'lista_reserva_teste');
  await admin.query(sql);
  await admin.end();

  pool = require('../db');
  const app = require('../server');
  await pool.query("INSERT IGNORE INTO administradores (matricula) VALUES ('900001')");
  await new Promise(r => { servidor = app.listen(0, r); });
  base = `http://127.0.0.1:${servidor.address().port}`;
});

test.after(async () => {
  servidor?.close();
  suapFalso.close();
  await pool?.end();
});

test('rotas protegidas exigem login', async () => {
  assert.equal((await chamar('/api/reservas/hoje')).status, 401);
  assert.equal((await chamar('/api/admin/resumo')).status, 401);
});

test('login com senha errada e rejeitado', async () => {
  const r = await chamar('/api/auth/login', { metodo: 'POST', corpo: { matricula: '2023001', senha: 'errada' } });
  assert.equal(r.status, 401);
});

test('login valida no SUAP, cria usuario e nao guarda senha', async () => {
  const cookie = await logar('2023001');
  const me = await chamar('/api/auth/me', { cookie });
  assert.equal(me.json.usuario.matricula, '2023001');
  assert.equal(me.json.usuario.curso, 'Informatica');
  assert.equal(me.json.usuario.admin, false);

  const [cols] = await pool.query("SHOW COLUMNS FROM usuarios WHERE Field LIKE '%senha%'");
  assert.equal(cols.length, 0);
});

test('aluno nao acessa o painel admin; admin acessa', async () => {
  const aluno = await logar('2023001');
  assert.equal((await chamar('/api/admin/resumo', { cookie: aluno })).status, 403);
  const adm = await logar('900001');
  assert.equal((await chamar('/api/admin/resumo', { cookie: adm })).status, 200);
});

test('fila: prioridade (auxilio) vem primeiro, depois ordem de chegada; vagas limitam', async () => {
  const adm = await logar('900001');
  const a1 = await logar('2023001');
  const a2 = await logar('2023002');
  const a3 = await logar('2023003');

  // 2 vagas de almoco hoje; aluno 3 tem auxilio
  const hojeStr = (await chamar('/api/reservas/hoje', { cookie: a1 })).json.data;
  const v = await chamar('/api/admin/vagas', { metodo: 'PUT', cookie: adm, corpo: { data: hojeStr, almoco: 2, jantar: 1 } });
  assert.equal(v.status, 200);
  const aux = await chamar('/api/admin/auxilios', {
    metodo: 'POST', cookie: adm, corpo: { ano: Number(hojeStr.slice(0, 4)), itens: [{ matricula: '2023003', nome: 'Aluno Tres' }] }
  });
  assert.equal(aux.status, 201);

  const r1 = await chamar('/api/reservas', { metodo: 'POST', cookie: a1, corpo: { tipo_refeicao: 'almoco' } });
  assert.equal(r1.status, 201);
  assert.equal(r1.json.reserva.posicao, 1);
  assert.equal(r1.json.reserva.prioridade, false);

  // duplicada
  const dup = await chamar('/api/reservas', { metodo: 'POST', cookie: a1, corpo: { tipo_refeicao: 'almoco' } });
  assert.equal(dup.status, 409);

  const r2 = await chamar('/api/reservas', { metodo: 'POST', cookie: a2, corpo: { tipo_refeicao: 'almoco' } });
  assert.equal(r2.json.reserva.posicao, 2);
  assert.equal(r2.json.reserva.situacao, 'confirmada');

  // aluno 3 chega por ultimo mas tem prioridade -> posicao 1
  const r3 = await chamar('/api/reservas', { metodo: 'POST', cookie: a3, corpo: { tipo_refeicao: 'almoco' } });
  assert.equal(r3.json.reserva.prioridade, true);
  assert.equal(r3.json.reserva.posicao, 1);
  assert.equal(r3.json.reserva.situacao, 'confirmada');

  // aluno 1 foi empurrado para a posicao 2 e o aluno 2 para 3 (espera)
  const h1 = (await chamar('/api/reservas/hoje', { cookie: a1 })).json;
  assert.equal(h1.refeicoes[0].minha_reserva.posicao, 2);
  const h2 = (await chamar('/api/reservas/hoje', { cookie: a2 })).json;
  assert.equal(h2.refeicoes[0].minha_reserva.posicao, 3);
  assert.equal(h2.refeicoes[0].minha_reserva.situacao, 'espera');

  // aluno 1 cancela -> aluno 2 sobe para confirmado
  await chamar(`/api/reservas/${h1.refeicoes[0].minha_reserva.id}`, { metodo: 'DELETE', cookie: a1 });
  const h2b = (await chamar('/api/reservas/hoje', { cookie: a2 })).json;
  assert.equal(h2b.refeicoes[0].minha_reserva.posicao, 2);
  assert.equal(h2b.refeicoes[0].minha_reserva.situacao, 'confirmada');

  // um aluno nao cancela reserva de outro
  const outro = await chamar(`/api/reservas/${h2b.refeicoes[0].minha_reserva.id}`, { metodo: 'DELETE', cookie: a1 });
  assert.equal(outro.status, 404);

  // resumo do admin
  const resumo = (await chamar(`/api/admin/resumo?data=${hojeStr}`, { cookie: adm })).json;
  assert.equal(resumo.refeicoes.almoco.inscritos, 2);
  assert.equal(resumo.refeicoes.almoco.prioritarios, 1);
  assert.equal(resumo.refeicoes.almoco.canceladas, 1);
});

test('vagas por dia: cada data tem seu proprio limite', async () => {
  const adm = await logar('900001');
  await chamar('/api/admin/vagas/padrao', { metodo: 'PUT', cookie: adm, corpo: { almoco: 50, jantar: 40 } });
  const v = (await chamar('/api/admin/vagas?data=2030-01-15', { cookie: adm })).json;
  assert.equal(v.dia.almoco.vagas, 50);
  assert.equal(v.dia.almoco.ajustada, false);
  await chamar('/api/admin/vagas', { metodo: 'PUT', cookie: adm, corpo: { data: '2030-01-15', almoco: 7, jantar: 8 } });
  const v2 = (await chamar('/api/admin/vagas?data=2030-01-15', { cookie: adm })).json;
  assert.equal(v2.dia.almoco.vagas, 7);
  assert.equal((await chamar('/api/admin/vagas?data=2030-01-16', { cookie: adm })).json.dia.almoco.vagas, 50);
});

test('busca por ano e validacoes de entrada', async () => {
  const adm = await logar('900001');
  await pool.query(
    `INSERT INTO reservas (usuario_id, tipo_refeicao, data_reserva)
     SELECT id, 'jantar', '2024-05-10' FROM usuarios WHERE matricula = '2023001'`
  );
  const de2024 = (await chamar('/api/admin/reservas?ano=2024', { cookie: adm })).json.reservas;
  assert.equal(de2024.length, 1);
  assert.equal(de2024[0].data_reserva, '2024-05-10');

  const aluno = await logar('2023001');
  const minhas = (await chamar('/api/reservas/minhas?ano=2024', { cookie: aluno })).json;
  assert.equal(minhas.reservas.length, 1);
  assert.ok(minhas.anos.includes(2024));

  assert.equal((await chamar('/api/admin/reservas?ano=abc', { cookie: adm })).status, 400);
  assert.equal((await chamar('/api/admin/reservas?data=2026-02-31', { cookie: adm })).status, 400);
  assert.equal((await chamar('/api/reservas', { metodo: 'POST', cookie: aluno, corpo: { tipo_refeicao: 'lanche' } })).status, 400);
});

test('servidor nao reserva; busca por nome funciona e trata caracteres especiais', async () => {
  const adm = await logar('900001');
  const r = await chamar('/api/reservas', { metodo: 'POST', cookie: adm, corpo: { tipo_refeicao: 'almoco' } });
  assert.equal(r.status, 403);
  const b = await chamar('/api/admin/reservas?busca=' + encodeURIComponent("%' OR 1=1 --"), { cookie: adm });
  assert.equal(b.status, 200);
  assert.equal(b.json.reservas.length, 0);
});

test('remover auxilio devolve a prioridade das reservas de hoje', async () => {
  const adm = await logar('900001');
  const lista = (await chamar('/api/admin/auxilios', { cookie: adm })).json.auxilios;
  const alvo = lista.find(a => a.matricula === '2023003');
  await chamar(`/api/admin/auxilios/${alvo.id}`, { metodo: 'DELETE', cookie: adm });
  const a3 = await logar('2023003');
  const h = (await chamar('/api/reservas/hoje', { cookie: a3 })).json;
  assert.equal(h.prioridade, false);
  assert.equal(h.refeicoes[0].minha_reserva.prioridade, false);
});

test('logout limpa a sessao', async () => {
  const cookie = await logar('2023001');
  const out = await chamar('/api/auth/logout', { metodo: 'POST', cookie });
  assert.equal(out.status, 200);
});
