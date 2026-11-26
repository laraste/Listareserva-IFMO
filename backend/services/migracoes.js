// Migracoes do banco: cada arquivo de database/migrations roda uma unica vez.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const PASTA = path.join(__dirname, '..', '..', 'database', 'migrations');

function arquivos() {
  return fs.readdirSync(PASTA).filter(f => f.endsWith('.sql')).sort();
}

// Usa um usuario com permissao de criar tabelas (DB_ADMIN_USER, se definido).
// "ate" para em um arquivo especifico (usado nos testes de atualizacao).
async function migrar({ banco = process.env.DB_NAME, ate, log = () => {} } = {}) {
  if (!/^\w+$/.test(banco || '')) throw new Error('Defina DB_NAME (letras, números e _).');
  const env = process.env;
  const conn = await mysql.createConnection({
    host: env.DB_HOST,
    port: env.DB_PORT || 3306,
    user: env.DB_ADMIN_USER || env.DB_USER,
    password: (env.DB_ADMIN_USER ? env.DB_ADMIN_PASSWORD : env.DB_PASSWORD) || '',
    charset: 'utf8mb4',
    multipleStatements: true
  });
  try {
    const [existe] = await conn.query('SHOW DATABASES LIKE ?', [banco.replace(/_/g, '\\_')]);
    if (existe.length === 0) {
      await conn.query(`CREATE DATABASE \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    }
    await conn.query(`USE \`${banco}\``);
    await conn.query(`CREATE TABLE IF NOT EXISTS migracoes (
      versao VARCHAR(100) NOT NULL PRIMARY KEY,
      aplicada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB`);
    const [feitas] = await conn.query('SELECT versao FROM migracoes');
    const aplicadas = new Set(feitas.map(r => r.versao));

    const novas = [];
    for (const arquivo of arquivos()) {
      if (ate && arquivo > ate) break;
      if (aplicadas.has(arquivo)) continue;
      log(`aplicando ${arquivo}…`);
      await conn.query(fs.readFileSync(path.join(PASTA, arquivo), 'utf8'));
      await conn.query('INSERT INTO migracoes (versao) VALUES (?)', [arquivo]);
      novas.push(arquivo);
    }
    return novas;
  } finally {
    await conn.end();
  }
}

// Migracoes que ainda nao foram aplicadas no banco em uso.
async function pendentes(pool) {
  let feitas = [];
  try {
    [feitas] = await pool.query('SELECT versao FROM migracoes');
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') throw err;
  }
  const aplicadas = new Set(feitas.map(r => r.versao));
  return arquivos().filter(f => !aplicadas.has(f));
}

module.exports = { migrar, pendentes };
