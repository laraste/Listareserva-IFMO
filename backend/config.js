require('dotenv').config();
const crypto = require('crypto');

function lerHora(texto) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(texto).trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function lerJanela(valor, padrao) {
  const [a, b] = String(valor || padrao).split('-');
  const inicio = lerHora(a);
  const fim = lerHora(b);
  if (inicio === null || fim === null || fim <= inicio) {
    throw new Error(`Janela inválida: "${valor}". Use HH:MM-HH:MM`);
  }
  return { inicio, fim }; // minutos desde 00:00
}

function lista(valor) {
  return String(valor || '').split(',').map(s => s.trim()).filter(Boolean);
}

const env = process.env;
const producao = env.NODE_ENV === 'production';

const suapUrl = (env.SUAP_URL || 'https://suap.ifrn.edu.br').replace(/\/+$/, '');
const suapClientId = (env.SUAP_CLIENT_ID || '').trim();
const suapClientSecret = (env.SUAP_CLIENT_SECRET || '').trim();
const suapOAuthAtivo = Boolean(suapClientId && suapClientSecret);

// Nao existe administrador padrao: quem manda vem do .env (ou e cadastrado
// por um desses administradores no painel).
const adminMatriculas = lista(env.ADMIN_MATRICULAS);

// Em producao, configuracao insegura impede o servidor de subir.
if (producao) {
  const erros = [];
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
    erros.push('JWT_SECRET precisa ter pelo menos 32 caracteres.');
  }
  if (adminMatriculas.length === 0) erros.push('Defina ADMIN_MATRICULAS.');
  if (env.VALIDAR_JANELA === 'false') erros.push('VALIDAR_JANELA=false não é permitido em produção.');
  if (!suapUrl.startsWith('https://')) erros.push('SUAP_URL precisa usar https.');
  if (!suapOAuthAtivo) {
    erros.push('Login não configurado: defina SUAP_CLIENT_ID e SUAP_CLIENT_SECRET.');
  }
  if (erros.length) {
    console.error('Configuração insegura ou incompleta para produção:\n - ' + erros.join('\n - '));
    process.exit(1);
  }
}

let jwtSecret = env.JWT_SECRET;
if (!jwtSecret) {
  jwtSecret = crypto.randomBytes(32).toString('hex');
  console.warn('[aviso] JWT_SECRET não definido: usando chave temporária (os logins caem a cada reinício).');
}

const porta = env.PORT || 3000;

module.exports = {
  producao,
  porta,
  jwtSecret,
  sessaoHoras: Number(env.SESSAO_HORAS) || 8,
  // Quantos proxies existem na frente do Node (nginx = 1). Necessario para
  // enxergar o IP real de quem acessa.
  trustProxy: Number(env.TRUST_PROXY) || 0,
  fuso: env.FUSO || 'America/Fortaleza',
  validarJanela: env.VALIDAR_JANELA !== 'false',
  adminMatriculas,

  suapUrl,
  suapClientId,
  suapClientSecret,
  suapRedirectUri: (env.SUAP_REDIRECT_URI || `http://localhost:${porta}/api/auth/suap/callback`).trim(),
  suapOAuthAtivo,
  suapScope: (env.SUAP_SCOPE || '').trim(),

  // Quem pode reservar (comparado sem diferenciar maiusculas).
  // CAMPUS_PERMITIDOS vazio libera qualquer campus.
  campusPermitidos: lista(env.CAMPUS_PERMITIDOS ?? 'MO').map(s => s.toUpperCase()),
  tiposAluno: lista(env.TIPOS_ALUNO || 'Aluno').map(s => s.toLowerCase()),
  // Quem tiver um destes termos no tipo de vinculo do SUAP pode enviar listas
  // de contraturno (tambem da para dar o papel "professor" no painel).
  tiposProfessor: lista(env.TIPOS_PROFESSOR ?? 'Docente,Professor').map(s => s.toLowerCase()),

  retencaoMeses: Number(env.RETENCAO_MESES) || 24,

  janelas: {
    almoco: lerJanela(env.JANELA_ALMOCO, '12:00-12:20'),
    jantar: lerJanela(env.JANELA_JANTAR, '18:00-18:20')
  },
  lerHora
};
