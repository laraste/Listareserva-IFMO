// Codigo do QR da reserva: "RSV.<id>.<assinatura>". A assinatura impede que
// alguem invente o codigo de outra pessoa.
const crypto = require('crypto');
const config = require('../config');

function assinar(id) {
  return crypto.createHmac('sha256', config.jwtSecret).update(`qr:${id}`).digest('base64url').slice(0, 22);
}

const gerarCodigo = (id) => `RSV.${id}.${assinar(id)}`;

// Devolve o id da reserva, ou null se o codigo for falso.
function lerCodigo(codigo) {
  const m = /^RSV\.(\d{1,10})\.([A-Za-z0-9_-]{22})$/.exec(codigo);
  if (!m) return null;
  const esperado = Buffer.from(assinar(m[1]));
  return crypto.timingSafeEqual(esperado, Buffer.from(m[2])) ? Number(m[1]) : null;
}

module.exports = { gerarCodigo, lerCodigo };
