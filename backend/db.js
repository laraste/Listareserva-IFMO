require('dotenv').config();
const mysql = require('mysql2/promise');
const { deslocamento } = require('./lib/datas');

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME,
  port: process.env.DB_PORT || 3306,
  charset: 'utf8mb4',
  // DATE/DATETIME chegam como texto ("2026-11-21"), sem conversao de fuso.
  dateStrings: true,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONEXOES) || 10
});

// Banco e aplicacao no mesmo fuso, mesmo que o servidor esteja em UTC.
pool.on('connection', (conn) => {
  conn.query(`SET time_zone = '${deslocamento()}'`);
});

const REPETIVEIS = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT', 'ER_CHECKREAD']);

// Executa "fn" dentro de uma transacao e repete em caso de deadlock.
// REGRA: dentro de "fn" use somente a conexao recebida. Pedir outra conexao ao
// pool com uma transacao aberta trava o servidor quando ha muitos acessos.
async function transacao(fn, tentativas = 5) {
  for (let tentativa = 1; ; tentativa++) {
    const conn = await pool.getConnection();
    try {
      await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await conn.beginTransaction();
      const resultado = await fn(conn);
      await conn.commit();
      return resultado;
    } catch (err) {
      await conn.rollback().catch(() => {});
      if (!REPETIVEIS.has(err.code) || tentativa >= tentativas) throw err;
    } finally {
      conn.release();
    }
    await new Promise(r => setTimeout(r, 20 * tentativa + Math.random() * 50));
  }
}

module.exports = pool;
module.exports.transacao = transacao;
