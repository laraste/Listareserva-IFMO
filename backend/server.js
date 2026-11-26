const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const config = require('./config');
const pool = require('./db');
const { cabecalhos, mesmaOrigem } = require('./middleware/seguranca');
const { tratarErros, rota } = require('./lib/erros');
const { pendentes } = require('./services/migracoes');
const { fecharPendentes } = require('./services/dias');

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', config.trustProxy);

// O frontend e servido por este mesmo servidor (mesma origem), entao nao ha
// CORS aberto: a sessao e um cookie httpOnly + SameSite=Lax.
app.use(cabecalhos);

const api = express.Router();
api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
api.use(mesmaOrigem);
api.use(express.json({ limit: '300kb' }));
api.use(cookieParser());
api.get('/saude', rota(async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (_) {
    res.status(503).json({ ok: false });
  }
}));
api.use('/auth', require('./routes/auth'));
api.use('/reservas', require('./routes/reservas'));
api.use('/cantina', require('./routes/cantina'));
api.use('/professor', require('./routes/professor'));
api.use('/admin', require('./routes/admin'));
// API inexistente -> JSON (nao HTML)
api.use((req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));
app.use('/api', api);

// Fontes e icones servidos pelo proprio site (sem CDN de terceiros).
const pacote = (nome) => path.dirname(require.resolve(`${nome}/package.json`));
app.use('/vendor/poppins', express.static(pacote('@fontsource/poppins'), { maxAge: '7d' }));
app.use('/vendor/boxicons', express.static(pacote('boxicons'), { maxAge: '7d' }));

// Frontend estatico
app.use(express.static(path.join(__dirname, '..', 'frontend')));

app.use(tratarErros);

async function iniciar() {
  try {
    const faltando = await pendentes(pool);
    if (faltando.length) {
      console.error(`O banco está desatualizado (${faltando.join(', ')}). Rode: npm run migrar`);
      process.exit(1);
    }
    await fecharPendentes();
  } catch (err) {
    console.error('Não foi possível usar o banco de dados:', err.message);
    console.error('Confira o .env e rode "npm run migrar".');
    process.exit(1);
  }

  // Fecha as listas assim que a janela de inscricao termina.
  const relogio = setInterval(() => {
    fecharPendentes().catch(err => console.error('Erro ao fechar listas:', err.message));
  }, 20000);

  const servidor = app.listen(config.porta, () => {
    console.log(`Servidor rodando em http://localhost:${config.porta}`);
    if (!config.validarJanela) console.warn('[aviso] VALIDAR_JANELA=false: inscrições liberadas fora do horário.');
    if (!config.suapOAuthAtivo) {
      console.warn('[aviso] Login desligado: defina SUAP_CLIENT_ID e SUAP_CLIENT_SECRET no .env (veja o README).');
    }
    if (config.adminMatriculas.length === 0) {
      console.warn('[aviso] Nenhum administrador configurado. Defina ADMIN_MATRICULAS no .env.');
    }
  });

  const parar = () => {
    clearInterval(relogio);
    servidor.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.once('SIGTERM', parar);
  process.once('SIGINT', parar);
}

if (require.main === module) iniciar();

module.exports = app;
