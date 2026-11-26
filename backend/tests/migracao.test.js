// Atualizacao de um banco da versao anterior sem perder dados.
const test = require('node:test');
const assert = require('node:assert/strict');
const { conexaoRaiz } = require('./ajuda');
const { migrar } = require('../services/migracoes');

const BANCO = 'lista_reserva_atualizacao';

test('banco da versao 2 e atualizado preservando os dados', async () => {
  const raiz = await conexaoRaiz();
  try {
    await raiz.query(`DROP DATABASE IF EXISTS ${BANCO}`);
    await migrar({ banco: BANCO, ate: '001_estrutura_inicial.sql' });
    await raiz.query(`USE ${BANCO}`);
    await raiz.query(`
      INSERT INTO usuarios (matricula, nome, email) VALUES ('2023001', 'Aluno', 'a@b.c');
      INSERT INTO auxilios (matricula, ano) VALUES ('2023001', 2025), ('2023001', 2026);
      INSERT INTO reservas (usuario_id, tipo_refeicao, data_reserva) VALUES (1, 'almoco', '2025-03-10');
      INSERT INTO vagas_dia VALUES ('2025-03-10', 'almoco', 80);
      UPDATE configuracao SET valor = '50' WHERE chave = 'vagas_padrao_jantar';`);

    const novas = await migrar({ banco: BANCO });
    assert.deepEqual(novas, ['002_dias_presenca_papeis.sql', '003_prioridades_por_categoria.sql']);
    assert.deepEqual(await migrar({ banco: BANCO }), [], 'rodar de novo nao muda nada');

    const um = async (sql) => (await raiz.query(sql))[0];
    assert.equal((await um('SELECT * FROM reservas')).length, 1);
    assert.equal((await um('SELECT vagas FROM refeicoes_dia'))[0].vagas, 80);
    const aux = await um(
      "SELECT DATE_FORMAT(data_inicio, '%Y-%m-%d') AS i, DATE_FORMAT(data_fim, '%Y-%m-%d') AS f FROM prioridades ORDER BY i");
    assert.deepEqual(aux.map(a => [a.i, a.f]), [['2025-01-01', '2025-12-31'], ['2026-01-01', '2026-12-31']]);
    const categorias = await um('SELECT categoria, origem, observacao FROM prioridades');
    assert.deepEqual(categorias.map(c => [c.categoria, c.origem, c.observacao]),
      Array(2).fill(['auxilio_alimentacao', 'importacao', null]));
    assert.equal((await um("SELECT valor FROM configuracao WHERE chave = 'vagas_padrao_jantar'"))[0].valor, '50');
  } finally {
    await raiz.query(`DROP DATABASE IF EXISTS ${BANCO}`);
    await raiz.end();
  }
});
