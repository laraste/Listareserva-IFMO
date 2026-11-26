// npm run backup -> copia compactada do banco em ../backups (ou BACKUP_DIR).
// XAMPP: defina MYSQLDUMP=C:\xampp\mysql\bin\mysqldump.exe no .env.
require('dotenv').config();
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');

async function main() {
  const env = process.env;
  const banco = env.DB_NAME;
  if (!/^\w+$/.test(banco || '')) throw new Error('Defina DB_NAME no .env.');
  const pasta = path.resolve(env.BACKUP_DIR || path.join(__dirname, '..', '..', 'backups'));
  const manter = Number(env.BACKUP_MANTER) || 30;
  fs.mkdirSync(pasta, { recursive: true });

  const marca = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const destino = path.join(pasta, `${banco}-${marca}.sql.gz`);

  const dump = spawn(env.MYSQLDUMP || 'mysqldump', [
    `--host=${env.DB_HOST || 'localhost'}`,
    `--port=${env.DB_PORT || 3306}`,
    `--user=${env.DB_BACKUP_USER || env.DB_USER}`,
    '--protocol=tcp',
    '--single-transaction',
    '--default-character-set=utf8mb4',
    banco
  ], {
    // A senha vai pelo ambiente para nao aparecer na lista de processos.
    env: { ...env, MYSQL_PWD: (env.DB_BACKUP_USER ? env.DB_BACKUP_PASSWORD : env.DB_PASSWORD) || '' },
    stdio: ['ignore', 'pipe', 'inherit']
  });

  const terminou = new Promise((resolver, rejeitar) => {
    dump.on('error', rejeitar);
    dump.on('close', codigo => codigo === 0 ? resolver() : rejeitar(new Error(`mysqldump terminou com código ${codigo}`)));
  });

  // Espera os dois terminarem antes de apagar o arquivo de um backup que falhou.
  const resultados = await Promise.allSettled(
    [terminou, pipeline(dump.stdout, zlib.createGzip(), fs.createWriteStream(destino))]
  );
  const falha = resultados.find(r => r.status === 'rejected');
  if (falha) {
    fs.rmSync(destino, { force: true });
    throw falha.reason;
  }
  console.log(`Backup salvo em ${destino}`);

  const antigos = fs.readdirSync(pasta)
    .filter(f => f.startsWith(`${banco}-`) && f.endsWith('.sql.gz'))
    .sort().reverse().slice(manter);
  antigos.forEach(f => fs.rmSync(path.join(pasta, f)));
}

main().catch(err => {
  console.error('Falha no backup:', err.message);
  process.exit(1);
});
