// Listas de docentes: estudantes com aula no contraturno.
(async function () {
  const {
    api, esc, toast, confirmar, iniciarPagina, dataBonita, hojeIso, nomesDosDias,
    NOMES_REFEICAO, DIAS_CURTOS
  } = Reserva;
  await iniciarPagina({ papeis: ['setor', 'professor'], docente: true });
  const form = document.getElementById('listaForm');
  const tabela = document.getElementById('tabelaListas');

  document.getElementById('dias').innerHTML = [1, 2, 3, 4, 5, 6].map(d =>
    `<label class="check"><input type="checkbox" name="dia" value="${d}"> ${DIAS_CURTOS[d]}</label>`).join('');
  form.data_inicio.value = hojeIso();
  form.data_fim.value = hojeIso();
  // O dia de hoje ja vem marcado.
  const hojeSemana = new Date(`${hojeIso()}T12:00:00Z`).getUTCDay();
  const marcado = form.querySelector(`[name="dia"][value="${hojeSemana}"]`);
  if (marcado) marcado.checked = true;

  async function carregar() {
    const { listas } = await api('/api/professor/listas');
    tabela.innerHTML = listas.length === 0
      ? '<tr><td colspan="4" class="empty-cell">Você ainda não enviou nenhuma lista.</td></tr>'
      : listas.map(l => `<tr>
          <td>${esc(l.nome || '(ainda não entrou no sistema)')}<br><span class="muted">${esc(l.matricula)}</span></td>
          <td>${esc(l.observacao || '')}</td>
          <td>${dataBonita(l.data_inicio)} a ${dataBonita(l.data_fim)}<br>
            <span class="muted">${NOMES_REFEICAO[l.refeicao]} · ${nomesDosDias(l.dias_semana)}</span></td>
          <td><button type="button" class="link-button danger" data-remover="${l.id}"
            data-matricula="${esc(l.matricula)}">Remover</button></td>
        </tr>`).join('');
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const dados = Object.fromEntries(new FormData(form));
      delete dados.dia;
      dados.dias_semana = [...form.querySelectorAll('[name="dia"]:checked')].map(c => Number(c.value));
      const previa = await api('/api/professor/listas', { method: 'POST', body: { ...dados, simular: true } });
      const ok = await confirmar('Enviar esta lista?',
        `${previa.total} estudante(s) terão prioridade no ${NOMES_REFEICAO[dados.refeicao].toLowerCase()} ` +
        `(${nomesDosDias(dados.dias_semana.join(','))}), de ${dataBonita(dados.data_inicio)} a ${dataBonita(dados.data_fim)}. ` +
        `O envio fica registrado com o seu nome.`, 'Enviar lista');
      if (!ok) return;
      const r = await api('/api/professor/listas', { method: 'POST', body: dados });
      toast(r.novas ? `Lista enviada: ${r.novas} estudante(s).` : 'Essa lista já tinha sido enviada.');
      form.texto.value = '';
      await carregar();
    } catch (err) {
      toast(err.message, 'erro');
    }
  });

  tabela.addEventListener('click', async (e) => {
    const { remover, matricula } = e.target.dataset;
    if (!remover) return;
    if (!await confirmar('Remover da lista?', `A matrícula ${matricula} deixa de ter esta prioridade.`, 'Remover', true)) return;
    try {
      await api(`/api/professor/listas/${remover}`, { method: 'DELETE' });
      toast('Removido da lista.');
      await carregar();
    } catch (err) {
      toast(err.message, 'erro');
    }
  });

  await carregar().catch(err => toast(err.message, 'erro'));
})().catch(() => {});
