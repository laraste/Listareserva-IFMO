const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const config = require('./config');
const pool = require('./db');

const authRoutes = require('./routes/auth');
const reservasRoutes = require('./routes/reservas');
const adminRoutes = require('./routes/admin');

const app = express();
app.disable('x-powered-by');

// O frontend e servido por este mesmo servidor (mesma origem), entao nao ha
// CORS aberto: a sessao e um cookie httpOnly + SameSite=Lax.
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.use('/api/auth', authRoutes);
app.use('/api/reservas', reservasRoutes);
app.use('/api/admin', adminRoutes);

// API inexistente -> JSON (nao HTML)
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota nao encontrada.' }));

// Frontend estatico
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// Erros nao tratados
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON invalido.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Erro interno do servidor.' });
});

async function semearAdministradores() {
  for (const matricula of config.adminMatriculas) {
    await pool.query(
      'INSERT IGNORE INTO administradores (matricula, criado_por) VALUES (?, ?)',
      [matricula, 'env']
    );
  }
  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM administradores');
  if (rows[0].n === 0) {
    console.warn('[aviso] Nenhum administrador cadastrado. Defina ADMIN_MATRICULAS no .env.');
  }
}

async function iniciar() {
  try {
    await pool.query('SELECT 1');
    await semearAdministradores();
  } catch (err) {
    console.error('Nao foi possivel usar o banco de dados:', err.message);
    console.error('Confira o .env e se o schema.sql foi importado.');
    process.exit(1);
  }
  app.listen(config.porta, () => {
    console.log(`Servidor rodando em http://localhost:${config.porta}`);
    if (!config.validarJanela) console.warn('[aviso] VALIDAR_JANELA=false: inscricoes liberadas fora do horario.');
  });
}

if (require.main === module) iniciar();

module.exports = app;
