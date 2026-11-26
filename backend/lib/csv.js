// CSV que abre direto no Excel em portugues (separador ";" e BOM UTF-8).
function celula(valor) {
  let s = String(valor ?? '');
  // Impede que um texto seja executado como formula na planilha.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function gerarCsv(cabecalho, linhas) {
  const BOM = '﻿';
  return BOM + [cabecalho, ...linhas].map(l => l.map(celula).join(';')).join('\r\n') + '\r\n';
}

module.exports = { gerarCsv };
