// Encontra as matriculas em um texto colado ou em um arquivo CSV, para que
// ninguem precise formatar a lista. Aceita, por linha:
//   20231012030001
//   20231012030001;Maria da Silva
//   uma linha copiada de uma tabela do SUAP, com a matricula no meio
const COLUNAS = /[;,\t|]/;

function extrairMatriculas(texto) {
  const achadas = new Map();
  let ignoradas = 0;

  for (const linha of String(texto || '').split(/\r?\n/)) {
    if (!linha.trim()) continue;
    const colunas = linha.split(COLUNAS).map(c => c.trim().replace(/^"|"$/g, '').trim());
    // 1) uma coluna que e so a matricula; 2) senao, um numero longo no meio do texto.
    let posicao = colunas.findIndex(c => /^\d{6,20}$/.test(c));
    const matriculas = posicao >= 0 ? [colunas[posicao]] : (linha.match(/(?<![\d.-])\d{12,20}(?![\d.-])/g) || []);
    if (matriculas.length === 0) { ignoradas++; continue; }
    if (posicao < 0) posicao = colunas.findIndex(c => c.includes(matriculas[0]));
    const nome = matriculas.length === 1
      ? colunas.slice(posicao + 1).concat(colunas.slice(0, posicao)).find(c => /^\p{L}[\p{L} .'-]{2,}$/u.test(c))
      : undefined;
    for (const matricula of matriculas) {
      achadas.set(matricula, { matricula, nome: nome?.slice(0, 150) || achadas.get(matricula)?.nome || null });
    }
  }
  return { itens: [...achadas.values()], ignoradas };
}

module.exports = { extrairMatriculas };
