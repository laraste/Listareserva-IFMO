// =============================================
// App.js - Sistema de Reserva IFRN
// Frontend conectado ao backend via API REST
// =============================================

const API = '';

let logado = false;

// -----------------------------------------
// Navegacao entre secoes
// -----------------------------------------
window.mostrar = function (tela) {
  if (tela === 'admin' && !logado) {
    tela = 'adminLogin';
  }

  document.querySelectorAll('section').forEach(sec => sec.style.display = 'none');
  document.getElementById(tela).style.display = 'block';

  if (tela === 'resultados') carregarResultados();
  if (tela === 'admin') carregarAdmin();
};

// -----------------------------------------
// Resultados publicos
// -----------------------------------------
async function carregarResultados() {
  try {
    const res = await fetch(`${API}/api/reservas`);
    const data = await res.json();
    const tbody = document.querySelector('#tabelaResultados tbody');
    tbody.innerHTML = '';

    if (data.reservas.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4">Nenhuma reserva encontrada</td></tr>';
      return;
    }

    data.reservas.forEach(item => {
      const row = `
        <tr>
          <td>${item.nome}</td>
          <td>${item.matricula}</td>
          <td>${item.prioridade}</td>
          <td>${item.tipo_refeicao === 'almoco' ? 'Almoço' : 'Jantar'}</td>
        </tr>`;
      tbody.innerHTML += row;
    });
  } catch (err) {
    console.error('Erro ao carregar resultados:', err);
  }
}

// -----------------------------------------
// Painel admin
// -----------------------------------------
async function carregarAdmin() {
  try {
    const res = await fetch(`${API}/api/reservas/all`);
    const reservas = await res.json();
    const tbody = document.querySelector('#tabelaAdminResultados tbody');
    tbody.innerHTML = '';

    if (reservas.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5">Nenhuma reserva encontrada</td></tr>';
      return;
    }

    reservas.forEach(item => {
      const row = `
        <tr>
          <td>${item.nome}</td>
          <td>${item.matricula}</td>
          <td>${item.prioridade}</td>
          <td>${item.tipo_refeicao === 'almoco' ? 'Almoço' : 'Jantar'}</td>
          <td>${item.status}</td>
        </tr>`;
      tbody.innerHTML += row;
    });

    const configRes = await fetch(`${API}/api/admin/refeicoes`);
    const config = await configRes.json();
    document.getElementById('refeicoes').value = config.refeicoes;
  } catch (err) {
    console.error('Erro ao carregar admin:', err);
  }
}

// -----------------------------------------
// Cadastro de reserva
// -----------------------------------------
document.getElementById('formCadastro').addEventListener('submit', async (e) => {
  e.preventDefault();

  const nome = document.getElementById('nome').value.trim();
  const matricula = document.getElementById('matricula').value.trim();
  const prioridade = document.getElementById('prioridade').value;
  const tipo_refeicao = document.getElementById('tipoRefeicao').value;

  if (!nome || !matricula) {
    alert('Preencha todos os campos!');
    return;
  }

  try {
    const res = await fetch(`${API}/api/reservas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome, matricula, prioridade, tipo_refeicao })
    });
    const data = await res.json();

    if (!res.ok) {
      alert(data.error || 'Erro ao cadastrar');
      return;
    }

    alert('Cadastro enviado com sucesso!');
    e.target.reset();
    mostrar('resultados');
  } catch (err) {
    console.error('Erro ao cadastrar:', err);
    alert('Erro ao enviar cadastro.');
  }
});

// -----------------------------------------
// Login do administrador
// -----------------------------------------
document.getElementById('formLogin').addEventListener('submit', async (e) => {
  e.preventDefault();

  const email = document.getElementById('emailAdmin').value.trim();
  const senha = document.getElementById('senhaAdmin').value;
  const erroEl = document.getElementById('erroLogin');
  erroEl.textContent = '';

  try {
    const res = await fetch(`${API}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, senha })
    });
    const data = await res.json();

    if (!res.ok) {
      erroEl.textContent = data.error || 'Erro no login';
      return;
    }

    logado = true;
    mostrar('admin');
  } catch (err) {
    console.error('Erro no login:', err);
    erroEl.textContent = 'Erro ao conectar ao servidor';
  }
});

// -----------------------------------------
// Logout
// -----------------------------------------
document.getElementById('logoutBtn').addEventListener('click', () => {
  logado = false;
  document.getElementById('emailAdmin').value = '';
  document.getElementById('senhaAdmin').value = '';
  document.getElementById('erroLogin').textContent = '';
  alert('Você saiu do sistema.');
  mostrar('inicio');
});

// -----------------------------------------
// Definir quantidade de refeicoes
// -----------------------------------------
window.definirRefeicoes = async function () {
  const qtd = parseInt(document.getElementById('refeicoes').value);

  if (isNaN(qtd) || qtd < 0) {
    alert('Digite uma quantidade válida.');
    return;
  }

  try {
    const res = await fetch(`${API}/api/admin/refeicoes`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quantidade: qtd })
    });

    if (res.ok) {
      alert('Quantidade definida: ' + qtd);
      carregarAdmin();
    }
  } catch (err) {
    console.error('Erro ao definir refeicoes:', err);
  }
};

// -----------------------------------------
// Resetar lista
// -----------------------------------------
window.resetarLista = async function () {
  if (!confirm('Tem certeza que deseja resetar a lista? Essa ação não pode ser desfeita.')) return;

  try {
    const res = await fetch(`${API}/api/reservas`, { method: 'DELETE' });
    if (res.ok) {
      alert('Lista de reservas resetada com sucesso!');
      carregarAdmin();
      carregarResultados();
    }
  } catch (err) {
    console.error('Erro ao resetar:', err);
    alert('Erro ao resetar a lista.');
  }
};

// -----------------------------------------
// Gerar relatorio (janela nova)
// -----------------------------------------
window.gerarRelatorio = async function () {
  try {
    const res = await fetch(`${API}/api/admin/relatorio`);
    const data = await res.json();

    let relatorio = ` RELATÓRIO DO DIA\n\n`;
    relatorio += `Refeições disponíveis (por tipo): ${data.refeicoes}\n\n`;

    relatorio += `Almoço - Total: ${data.almoco.total}\n`;
    if (data.almoco.selecionados.length === 0) {
      relatorio += `Nenhum aluno selecionado.\n`;
    } else {
      data.almoco.selecionados.forEach((item, i) => {
        relatorio += `${i + 1}. ${item.nome} (${item.matricula}) - [${item.prioridade}]\n`;
      });
    }

    relatorio += `\nJantar - Total: ${data.jantar.total}\n`;
    if (data.jantar.selecionados.length === 0) {
      relatorio += `Nenhum aluno selecionado.`;
    } else {
      data.jantar.selecionados.forEach((item, i) => {
        relatorio += `${i + 1}. ${item.nome} (${item.matricula}) - [${item.prioridade}]\n`;
      });
    }

    const novaJanela = window.open("", "_blank");
    novaJanela.document.write(`
      <html lang="pt-BR">
        <head>
          <meta charset="UTF-8">
          <title>Relatório de Reservas</title>
          <style>
            body {
              font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
              background-color: #f4f7f4;
              margin: 0;
              padding: 30px;
              color: #2d4739;
            }
            h1 {
              color: #2d4739;
              text-align: center;
              margin-bottom: 30px;
            }
            .container {
              background-color: #ffffff;
              border-radius: 12px;
              padding: 20px;
              max-width: 800px;
              margin: 0 auto;
              box-shadow: 0 4px 10px rgba(0, 0, 0, 0.1);
              white-space: pre-wrap;
            }
            .emoji {
              font-size: 24px;
              margin-right: 10px;
            }
            .assinatura {
              text-align: center;
              margin-top: 40px;
              color: #555;
              font-size: 0.9em;
            }
          </style>
        </head>
        <body>
          <h1><span class="emoji"></span>Relatório do Dia</h1>
          <div class="container">
            ${relatorio}
          </div>
          <div class="assinatura">
            Sistema de Reservas - IFRN IFMO
          </div>
        </body>
      </html>
    `);
    novaJanela.document.close();
  } catch (err) {
    console.error('Erro ao gerar relatório:', err);
    alert('Erro ao gerar relatório.');
  }
};

// -----------------------------------------
// Exportar PDF
// -----------------------------------------
window.exportarPDF = async function () {
  try {
    const res = await fetch(`${API}/api/admin/relatorio`);
    const data = await res.json();

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    let y = 20;

    function textoCentralizado(texto, yPos, tamanhoFonte = 16, negrito = false) {
      if (negrito) doc.setFont(undefined, 'bold');
      else doc.setFont(undefined, 'normal');
      doc.setFontSize(tamanhoFonte);
      const textWidth = doc.getTextWidth(texto);
      const x = (pageWidth - textWidth) / 2;
      doc.text(texto, x, yPos);
    }

    textoCentralizado("RELATÓRIO DO DIA", y, 18, true);
    y += 12;
    doc.setFontSize(12);
    doc.setFont(undefined, 'normal');
    textoCentralizado(`Refeições disponíveis (por tipo): ${data.refeicoes}`, y);
    y += 14;

    function secaoRefeicao(titulo, secao, yPos) {
      textoCentralizado(titulo, yPos, 14, true);
      yPos += 10;
      doc.setFontSize(11);
      doc.setFont(undefined, 'normal');
      if (secao.selecionados.length === 0) {
        textoCentralizado("Nenhum aluno selecionado.", yPos);
        return yPos + 10;
      }
      secao.selecionados.forEach((item, i) => {
        const linha = `${i + 1}. ${item.nome} (${item.matricula}) - [${item.prioridade}]`;
        if (yPos > doc.internal.pageSize.getHeight() - 20) {
          doc.addPage();
          yPos = 20;
        }
        doc.text(linha, 15, yPos);
        yPos += 8;
      });
      return yPos + 6;
    }

    y = secaoRefeicao(`ALMOÇO - Total: ${data.almoco.total}`, data.almoco, y);
    y = secaoRefeicao(`JANTAR - Total: ${data.jantar.total}`, data.jantar, y);

    doc.save('relatorio_reservas.pdf');
  } catch (err) {
    console.error('Erro ao exportar PDF:', err);
    alert('Erro ao gerar o PDF.');
  }
};

// -----------------------------------------
// Inicializacao
// -----------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  mostrar('inicio');
});
