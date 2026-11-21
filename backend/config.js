require('dotenv').config();
const crypto = require('crypto');

function lerJanela(valor, padrao) {
  const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec((valor || padrao).trim());
  if (!m) throw new Error(`Janela invalida: "${valor}". Use HH:MM-HH:MM`);
  return {
    inicio: Number(m[1]) * 60 + Number(m[2]),
    fim: Number(m[3]) * 60 + Number(m[4])
  };
}

const producao = process.env.NODE_ENV === 'production';

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  if (producao) {
    console.error('JWT_SECRET nao definido. Defina no .env antes de rodar em producao.');
    process.exit(1);
  }
  jwtSecret = crypto.randomBytes(32).toString('hex');
  console.warn('[aviso] JWT_SECRET nao definido: usando chave temporaria (os logins caem a cada reinicio).');
}

module.exports = {
  producao,
  porta: process.env.PORT || 3000,
  jwtSecret,
  sessaoHoras: Number(process.env.SESSAO_HORAS) || 8,
  suapUrl: (process.env.SUAP_URL || 'https://suap.ifrn.edu.br').replace(/\/+$/, ''),
  fuso: process.env.FUSO || 'America/Fortaleza',
  validarJanela: process.env.VALIDAR_JANELA !== 'false',
  adminMatriculas: (process.env.ADMIN_MATRICULAS || '')
    .split(',').map(s => s.trim()).filter(Boolean),
  // minutos desde 00:00
  janelas: {
    almoco: lerJanela(process.env.JANELA_ALMOCO, '12:00-12:20'),
    jantar: lerJanela(process.env.JANELA_JANTAR, '18:00-18:20')
  }
};
