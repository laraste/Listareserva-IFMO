// Apoio aos testes: SUAP simulado, banco separado e relogio controlado.
// Precisa de um MySQL/MariaDB acessivel (veja DB_* no ambiente):
//   DB_HOST=127.0.0.1 DB_PORT=3306 DB_USER=root DB_PASSWORD=... npm test
const http = require('node:http');
const assert = require('node:assert/strict');
const mysql = require('mysql2/promise');

const BANCO = 'lista_reserva_teste';

Object.assign(process.env, {
  DB_NAME: BANCO,
  DB_HOST: process.env.DB_HOST || 'localhost',
  DB_USER: process.env.DB_USER || 'root',
  NODE_ENV: 'test',
  VALIDAR_JANELA: 'true',
  JWT_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres',
  ADMIN_MATRICULAS: '900001',
  CAMPUS_PERMITIDOS: 'MO',
  TIPOS_ALUNO: 'Aluno',
  TIPOS_PROFESSOR: 'Docente,Professor',
  SUAP_CLIENT_ID: 'cliente-teste',
  SUAP_CLIENT_SECRET: 'segredo-oauth',
  JANELA_ALMOCO: '12:00-12:20',
  JANELA_JANTAR: '18:00-18:20',
  FUSO: 'America/Fortaleza',
  TRUST_PROXY: '0'
});
delete process.env.DB_ADMIN_USER;

// 25/11/2026 e uma quarta-feira.
const HOJE = '2026-11-25';
const as = (hora, data = HOJE) => `${data}T${hora}:00-03:00`;

// "horarios" segue o formato do SUAP (2 = segunda, 4 = quarta; M/V/N = turno).
const USUARIOS = {
  '900001': { nome: 'Administradora', tipo: 'Servidor' },
  '900002': { nome: 'Pessoa do Setor', tipo: 'Servidor' },
  '900003': { nome: 'Pessoa da Cantina', tipo: 'Prestador de Serviço' },
  '900004': { nome: 'Docente Exemplo', tipo: 'Servidor (Docente)' },
  '2023001': { nome: 'Aluno Um' },
  '2023002': { nome: 'Aluno Dois' },
  '2023003': { nome: 'Aluno Tres' },
  '2023004': { nome: 'Aluno Quatro', horarios: ['2M12 / 4M34', '4V12'] },
  '2023099': { nome: 'Aluno de Outro Campus', campus: 'CNAT' }
};

function dadosSuap(matricula) {
  const u = USUARIOS[matricula];
  return {
    identificacao: matricula, nome_usual: u.nome, campus: u.campus || 'MO',
    tipo_usuario: u.tipo || 'Aluno', email: `${matricula}@ifrn.edu.br`, foto: '/media/f.jpg'
  };
}

const suapFalso = http.createServer((req, res) => {
  let corpo = '';
  req.on('data', d => { corpo += d; });
  req.on('end', () => {
    const responder = (status, json) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(json));
    };
    const url = new URL(req.url, 'http://suap');
    // Tela de login do SUAP: no teste, entra direto como "suapFalso.proximo".
    if (url.pathname === '/o/authorize/') {
      const volta = new URL(url.searchParams.get('redirect_uri'));
      volta.searchParams.set('code', `codigo-${suapFalso.proximo}`);
      volta.searchParams.set('state', url.searchParams.get('state'));
      res.writeHead(302, { Location: volta.href });
      return res.end();
    }
    if (url.pathname === '/o/token/') {
      const code = new URLSearchParams(corpo).get('code');
      const matricula = String(code).replace('codigo-', '');
      return USUARIOS[matricula] ? responder(200, { access_token: `tok-${matricula}` }) : responder(400, {});
    }
    const matricula = (req.headers.authorization || '').replace('Bearer tok-', '');
    if (!USUARIOS[matricula]) return responder(401, {});
    if (url.pathname === '/api/rh/eu/') return responder(200, dadosSuap(matricula));
    if (url.pathname === '/api/ensino/meus-dados-aluno/') return responder(200, { curso: 'Informática' });
    const horarios = USUARIOS[matricula].horarios || [];
    if (url.pathname === '/api/ensino/meus-periodos-letivos/') {
      return horarios === 'erro' ? responder(500, {}) : responder(200, {
        results: [{ ano_letivo: 2025, periodo_letivo: 2 }, { ano_letivo: 2026, periodo_letivo: 1 }], next: null
      });
    }
    if (url.pathname === '/api/ensino/minhas-turmas-virtuais/2026/1/') {
      return responder(200, { results: horarios.map(h => ({ horarios_de_aula: h })), next: null });
    }
    responder(404, {});
  });
});

const ctx = { base: '', pool: null };
let servidor;

function conexaoRaiz() {
  return mysql.createConnection({
    host: process.env.DB_HOST, port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD || '', multipleStatements: true
  });
}

// Uma porta livre, escolhida antes para montar o endereco de retorno do login.
async function portaLivre() {
  const s = http.createServer();
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const { port } = s.address();
  await new Promise(r => s.close(r));
  return port;
}

async function subir() {
  await new Promise(r => suapFalso.listen(0, '127.0.0.1', r));
  process.env.SUAP_URL = `http://127.0.0.1:${suapFalso.address().port}`;
  const porta = await portaLivre();
  process.env.SUAP_REDIRECT_URI = `http://127.0.0.1:${porta}/api/auth/suap/callback`;

  const raiz = await conexaoRaiz();
  await raiz.query(`DROP DATABASE IF EXISTS ${BANCO}`);
  await raiz.end();
  await require('../services/migracoes').migrar({ banco: BANCO });

  ctx.pool = require('../db');
  const app = require('../server');
  await new Promise(r => { servidor = app.listen(porta, '127.0.0.1', r); });
  ctx.base = `http://127.0.0.1:${porta}`;
}

async function descer() {
  servidor?.closeAllConnections();
  servidor?.close();
  suapFalso.close();
  await ctx.pool?.end();
}

// Banco vazio com as regras padrao e o relogio dentro da janela do almoco.
async function zerar() {
  const { definirRelogio } = require('../lib/datas');
  definirRelogio(as('12:05'));
  for (const t of ['reserva_eventos', 'reservas', 'refeicoes_dia', 'prioridades', 'papeis', 'logs_admin', 'usuarios']) {
    await ctx.pool.query(`DELETE FROM ${t}`);
  }
  const regras = {
    vagas_padrao_almoco: '2', vagas_padrao_jantar: '2', dias_semana: '1,2,3,4,5',
    prazo_cancelamento_almoco: '13:00', prazo_cancelamento_jantar: '19:00',
    faltas_limite: '0', faltas_janela_dias: '30', suspensao_dias: '7',
    nivel_auxilio_alimentacao: '1', nivel_bolsista: '1', nivel_gremista: '1', nivel_contraturno: '1',
    contraturno_automatico: '1'
  };
  for (const [chave, valor] of Object.entries(regras)) {
    await ctx.pool.query('REPLACE INTO configuracao (chave, valor) VALUES (?, ?)', [chave, valor]);
  }
}

function relogio(hora, data) {
  require('../lib/datas').definirRelogio(as(hora, data));
}

async function chamar(caminho, { metodo = 'GET', corpo, cookie, cabecalhos = {} } = {}) {
  const r = await fetch(ctx.base + caminho, {
    method: metodo,
    redirect: 'manual',
    headers: {
      ...(corpo ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...cabecalhos
    },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  const texto = await r.text();
  let json = null;
  try { json = JSON.parse(texto); } catch (_) { /* nao e JSON */ }
  return {
    status: r.status, json, texto, headers: r.headers,
    cookie: r.headers.getSetCookie().find(c => c.startsWith('sessao_reserva='))?.split(';')[0]
  };
}

// Passa pelo mesmo caminho do botao "Entrar com o SUAP".
async function logar(matricula) {
  const inicio = await chamar('/api/auth/suap');
  const state = new URL(inicio.headers.get('location')).searchParams.get('state');
  const r = await chamar(`/api/auth/suap/callback?code=codigo-${matricula}&state=${state}`,
    { cookie: inicio.headers.getSetCookie()[0].split(';')[0] });
  assert.equal(r.headers.get('location'), '/lista.html', matricula);
  return r.cookie;
}

const reservar = (cookie, tipo = 'almoco') =>
  chamar('/api/reservas', { metodo: 'POST', cookie, corpo: { tipo_refeicao: tipo } });

async function minha(cookie, tipo = 'almoco') {
  const r = await chamar('/api/reservas/hoje', { cookie });
  assert.equal(r.status, 200, r.texto);
  return r.json.refeicoes.find(x => x.tipo === tipo).minha_reserva;
}

module.exports = {
  BANCO, HOJE, USUARIOS, suapFalso, as, ctx, subir, descer, zerar, relogio, chamar, logar, reservar, minha, conexaoRaiz
};
