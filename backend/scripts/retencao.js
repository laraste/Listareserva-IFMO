// npm run retencao             -> mostra o que seria apagado
// npm run retencao -- --aplicar -> apaga (faca um backup antes)
const pool = require('../db');
const { limpar } = require('../services/retencao');

const aplicar = process.argv.includes('--aplicar');

limpar({ aplicar })
  .then(({ corte, totais }) => {
    console.log(`${aplicar ? 'Apagados' : 'Seriam apagados'} os dados anteriores a ${corte}:`);
    console.table(totais);
    if (!aplicar) console.log('Nada foi alterado. Para apagar: npm run retencao -- --aplicar');
  })
  .catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
