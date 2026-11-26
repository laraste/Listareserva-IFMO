// Le o horario de aulas no formato do SUAP e descobre em que dias o estudante
// tem aula nos dois turnos em volta de uma refeicao.
//
// Formato: dias (2 = segunda ... 7 = sabado), turno (M, V ou N) e aulas.
// Ex.: "2M12 / 4V34" = segunda de manha e quarta a tarde.
const BLOCO = /([2-7]+)([MVN])[1-9]+/gi;

// Turnos antes e depois de cada refeicao.
const TURNOS = { almoco: ['M', 'V'], jantar: ['V', 'N'] };

// Recebe a lista de textos de horario e devolve, por refeicao, os dias da
// semana (0 = domingo) em que ha aula antes E depois dela.
function diasDeContraturno(horarios) {
  const aulas = new Set(); // "1M" = segunda de manha
  for (const texto of horarios || []) {
    for (const [, dias, turno] of String(texto).matchAll(BLOCO)) {
      for (const d of dias) aulas.add(`${Number(d) - 1}${turno.toUpperCase()}`);
    }
  }
  return Object.fromEntries(Object.entries(TURNOS).map(([refeicao, [antes, depois]]) => [
    refeicao,
    [1, 2, 3, 4, 5, 6].filter(d => aulas.has(`${d}${antes}`) && aulas.has(`${d}${depois}`))
  ]));
}

module.exports = { diasDeContraturno };
