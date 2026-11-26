// Cabecalhos de seguranca, protecao contra requisicoes de outros sites e
// limites de tentativas.
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { ErroApp } = require('../lib/erros');

const cabecalhos = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      fontSrc: ["'self'", 'data:'],
      // As fotos de perfil vem do SUAP.
      imgSrc: ["'self'", 'data:', new URL(config.suapUrl).origin],
      connectSrc: ["'self'"],
      mediaSrc: ["'self'", 'blob:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      ...(config.producao && { upgradeInsecureRequests: [] })
    }
  },
  strictTransportSecurity: config.producao
});

// Alteracoes so sao aceitas quando partem do proprio site (reforco ao cookie
// SameSite=Lax).
function mesmaOrigem(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origem = req.get('origin');
  if (origem) {
    let host = null;
    try { host = new URL(origem).host; } catch (_) { /* origem invalida */ }
    if (host !== req.get('host')) return next(new ErroApp(403, 'Origem da requisição não permitida.'));
  }
  next();
}

function limitador(opcoes) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    standardHeaders: true,
    legacyHeaders: false,
    ...opcoes,
    message: { error: opcoes.message }
  });
}

// Acoes que gravam dados: limite por pessoa logada (nao por IP, porque no
// Wi-Fi do campus muita gente sai pelo mesmo endereco). A senha e conferida
// somente pelo SUAP.
const limitarEscrita = limitador({
  windowMs: 60 * 1000,
  limit: 20,
  keyGenerator: (req) => `u${req.usuario.id}`,
  skip: (req) => req.method === 'GET',
  message: 'Muitas ações seguidas. Aguarde um minuto.'
});

module.exports = { cabecalhos, mesmaOrigem, limitarEscrita };
