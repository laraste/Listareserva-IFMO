// Login, acesso e seguranca.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { ctx, subir, descer, zerar, chamar, logar, reservar } = require('./ajuda');

test.before(subir);
test.after(descer);
test.beforeEach(zerar);

test('rotas protegidas exigem login', async () => {
  for (const rota of ['/api/reservas/hoje', '/api/admin/resumo', '/api/cantina/lista?tipo=almoco']) {
    assert.equal((await chamar(rota)).status, 401, rota);
  }
});

test('login pelo SUAP cria o usuario e nao guarda senha nem e-mail', async () => {
  const cookie = await logar('2023001');
  const me = await chamar('/api/auth/me', { cookie });
  assert.equal(me.json.usuario.matricula, '2023001');
  assert.equal(me.json.usuario.curso, 'Informática');
  assert.equal(me.json.usuario.papel, null);

  const [cols] = await ctx.pool.query('SHOW COLUMNS FROM usuarios');
  assert.equal(cols.some(c => /senha|email/.test(c.Field)), false);
});

test('nao existe login por matricula e senha: so o SUAP', async () => {
  const r = await chamar('/api/auth/login', { metodo: 'POST', corpo: { matricula: '2023001', senha: 'x' } });
  assert.equal(r.status, 404);
  const pagina = (await chamar('/index.html')).texto;
  assert.equal(/<input|type="password"/.test(pagina), false);
  assert.match(pagina, /Entrar com o SUAP/);

  const destino = new URL((await chamar('/api/auth/suap')).headers.get('location'));
  assert.equal(destino.pathname, '/o/authorize/');
  assert.equal(destino.searchParams.get('response_type'), 'code');
  assert.equal(destino.searchParams.has('scope'), false);
});

test('logout invalida o token, mesmo que alguem o tenha copiado', async () => {
  const cookie = await logar('2023001');
  assert.equal((await chamar('/api/auth/logout', { metodo: 'POST', cookie })).status, 200);
  assert.equal((await chamar('/api/auth/me', { cookie })).status, 401);
  assert.equal((await chamar('/api/auth/me', { cookie: await logar('2023001') })).status, 200);
});

test('so estudantes do campus reservam', async () => {
  for (const m of ['900001', '900003', '2023099']) {
    const r = await reservar(await logar(m));
    assert.equal(r.status, 403, m);
  }
  assert.equal((await reservar(await logar('2023001'))).status, 201);
});

test('papeis: aluno nao entra; setor, cantina e admin tem alcances diferentes', async () => {
  const adm = await logar('900001');
  const setor = await logar('900002');
  const cantina = await logar('900003');
  const aluno = await logar('2023001');
  const acesso = async (cookie) => [
    (await chamar('/api/admin/resumo', { cookie })).status,
    (await chamar('/api/cantina/lista?tipo=almoco', { cookie })).status
  ];

  assert.deepEqual(await acesso(aluno), [403, 403]);
  assert.deepEqual(await acesso(setor), [403, 403]);

  const definir = (cookie, m, papel) =>
    chamar(`/api/admin/papeis/${m}`, { metodo: 'PUT', cookie, corpo: { papel } });
  assert.equal((await definir(adm, '900002', 'setor')).status, 200);
  assert.equal((await definir(adm, '900003', 'cantina')).status, 200);

  assert.deepEqual(await acesso(setor), [200, 200]);
  assert.deepEqual(await acesso(cantina), [403, 200]);

  // So administrador muda acessos; o administrador do .env e intocavel.
  assert.equal((await definir(setor, '2023001', 'admin')).status, 403);
  assert.equal((await definir(adm, '900001', 'cantina')).status, 409);

  // Revogado na hora.
  await chamar('/api/admin/papeis/900002', { metodo: 'DELETE', cookie: adm });
  assert.deepEqual(await acesso(setor), [403, 403]);
});

test('a lista com nomes e prioridades nao e exposta a estudantes', async () => {
  const cookie = await logar('2023001');
  assert.equal((await chamar('/api/reservas/fila?tipo=almoco', { cookie })).status, 404);
  await reservar(await logar('2023002'));
  const hoje = await chamar('/api/reservas/hoje', { cookie });
  assert.equal(hoje.texto.includes('Aluno Dois'), false);
  assert.equal(hoje.texto.includes('2023002'), false);
});

test('cabecalhos de seguranca e bloqueio de outros sites', async () => {
  const pagina = await chamar('/index.html');
  const csp = pagina.headers.get('content-security-policy');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self';/);
  assert.equal(pagina.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(pagina.headers.get('x-powered-by'), null);

  const cookie = await logar('2023001');
  const r = await chamar('/api/reservas', {
    metodo: 'POST', cookie, corpo: { tipo_refeicao: 'almoco' },
    cabecalhos: { Origin: 'https://site-malicioso.example' }
  });
  assert.equal(r.status, 403);
});

test('entradas invalidas recebem 400, nunca erro interno', async () => {
  const adm = await logar('900001');
  const aluno = await logar('2023001');
  assert.equal((await reservar(aluno, 'lanche')).status, 400);
  for (const q of ['ano=abc', 'data=2026-02-31', 'pagina=0', 'situacao=x', 'busca=a&busca=b']) {
    assert.equal((await chamar(`/api/admin/reservas?${q}`, { cookie: adm })).status, 400, q);
  }
  const busca = await chamar('/api/admin/reservas?busca=' + encodeURIComponent("%' OR 1=1 --"), { cookie: adm });
  assert.equal(busca.status, 200);
  assert.equal(busca.json.total, 0);
  assert.equal((await chamar('/api/reservas/abc', { metodo: 'DELETE', cookie: aluno })).status, 400);
  const quebrado = await fetch(ctx.base + '/api/reservas', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{'
  });
  assert.equal(quebrado.status, 400);
});

test('OAuth2: state conferido, erro do SUAP reconhecido e login completo', async () => {
  const inicio = await chamar('/api/auth/suap');
  assert.equal(inicio.status, 302);
  const destino = new URL(inicio.headers.get('location'));
  const state = destino.searchParams.get('state');
  const cookieState = inicio.headers.getSetCookie()[0].split(';')[0];

  const voltar = (q, cookie = cookieState) => chamar(`/api/auth/suap/callback?${q}`, { cookie });

  const recusado = await voltar(`error=access_denied&state=${state}`);
  assert.equal(recusado.headers.get('location'), '/index.html?login=suap');

  const falso = await voltar('code=codigo-2023001&state=outro');
  assert.equal(falso.headers.get('location'), '/index.html?login=state');
  assert.equal(falso.cookie, undefined);

  const ok = await voltar(`code=codigo-2023001&state=${state}`);
  assert.equal(ok.headers.get('location'), '/lista.html');
  assert.equal((await chamar('/api/auth/me', { cookie: ok.cookie })).json.usuario.matricula, '2023001');
});

test('producao recusa configuracao insegura', () => {
  const rodar = (extra) => {
    const env = {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'production',
      JWT_SECRET: '', ADMIN_MATRICULAS: '', VALIDAR_JANELA: '',
      SUAP_URL: '', SUAP_CLIENT_ID: '', SUAP_CLIENT_SECRET: '', ...extra
    };
    try {
      return execFileSync(process.execPath,
        ['-e', 'const c = require("./config"); console.log(c.suapOAuthAtivo, c.adminMatriculas.length)'],
        { cwd: path.join(__dirname, '..'), env, stdio: 'pipe' }).toString().trim();
    } catch (err) {
      return `falhou: ${err.stderr}`;
    }
  };
  const ruim = rodar({ VALIDAR_JANELA: 'false' });
  for (const trecho of ['JWT_SECRET', 'ADMIN_MATRICULAS', 'VALIDAR_JANELA', 'Login não configurado']) {
    assert.match(ruim, new RegExp(trecho));
  }
  const boa = rodar({
    JWT_SECRET: 'x'.repeat(48), ADMIN_MATRICULAS: '1', SUAP_CLIENT_ID: 'a', SUAP_CLIENT_SECRET: 'b'
  });
  assert.equal(boa, 'true 1');
});
