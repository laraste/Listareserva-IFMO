// npm run migrar -> cria ou atualiza o banco sem apagar dados.
require('dotenv').config();
const { migrar } = require('../services/migracoes');

migrar({ log: console.log })
  .then(novas => console.log(novas.length ? 'Banco atualizado.' : 'O banco já está atualizado.'))
  .catch(err => {
    console.error('Falha na migração:', err.message);
    console.error('Restaure o backup antes de tentar de novo, se algo ficou pela metade.');
    process.exit(1);
  });
