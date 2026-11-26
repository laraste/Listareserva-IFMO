// Painel administrativo (papeis: setor e admin).
const express = require('express');
const { exigirLogin, exigirPapel } = require('../../middleware/auth');

const router = express.Router();
router.use(exigirLogin, exigirPapel('setor'));

router.use(require('./reservas'));
router.use(require('./calendario'));
router.use(require('./prioridades'));
router.use(require('./pessoas'));

module.exports = router;
