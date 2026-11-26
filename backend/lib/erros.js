// Erros com mensagem propria para o usuario e tratamento central.
class ErroApp extends Error {
  constructor(status, mensagem, extra = {}) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

// Encaminha erros de rotas assincronas para o tratador central (o Express 4 nao
// faz isso sozinho e o processo cairia).
const rota = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function tratarErros(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof ErroApp) {
    return res.status(err.status).json({ error: err.message, ...err.extra });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Envio grande demais.' });
  // Nunca registra o corpo da requisicao (pode conter senha).
  console.error(`[erro] ${req.method} ${req.path}:`, err.stack || err.message);
  res.status(500).json({ error: 'Erro interno do servidor.' });
}

module.exports = { ErroApp, rota, tratarErros };
