(async function () {
  const { api, esc, toast, iniciarPagina } = Reserva;
  await iniciarPagina();

  const tipo = new URLSearchParams(location.search).get('refeicao') === 'jantar' ? 'jantar' : 'almoco';
  const jantar = tipo === 'jantar';

  document.getElementById('mealName').textContent = jantar ? 'Jantar' : 'Almoço';
  document.getElementById('mealIcon').innerHTML = `<i class="bx ${jantar ? 'bx-moon' : 'bx-sun'}"></i>`;
  document.getElementById('periodBadge').textContent = jantar ? 'PERÍODO 2' : 'PERÍODO 1';

  const form = document.getElementById('registrationForm');
  const erro = document.getElementById('formError');
  const botao = form.querySelector('button[type="submit"]');

  function mostrarErro(msg) { erro.textContent = msg; erro.hidden = false; }

  let dados;
  try {
    dados = await api('/api/reservas/hoje');
  } catch (err) {
    mostrarErro(err.message);
    botao.disabled = true;
    return;
  }

  const ref = dados.refeicoes.find(r => r.tipo === tipo);
  document.getElementById('mealTime').textContent =
    `${ref.janela.inicio.replace(':', 'h')} às ${ref.janela.fim.replace(':', 'h')}`;

  document.getElementById('priorityTitle').textContent =
    dados.prioridade ? 'Você tem prioridade' : 'Você participa da lista geral';
  document.getElementById('priorityText').textContent =
    dados.prioridade
      ? 'Auxílio estudantil ativo: você é atendido(a) antes na fila.'
      : 'Nenhum auxílio estudantil ativo encontrado para este ano. Se isso estiver errado, procure o setor de reservas.';

  // Ja reservou? vai direto para a posicao
  if (ref.minha_reserva && ref.minha_reserva.status === 'ativa') {
    window.location.replace('posicao.html');
    return;
  }

  if (!dados.pode_reservar) {
    mostrarErro('Apenas estudantes podem reservar refeições.');
    botao.disabled = true;
  } else if (!ref.janela.aberta) {
    mostrarErro(ref.janela.estado === 'antes'
      ? `As inscrições abrem às ${ref.janela.inicio.replace(':', 'h')}.`
      : 'As inscrições de hoje já encerraram.');
    botao.disabled = true;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    botao.disabled = true;
    try {
      const { reserva } = await api('/api/reservas', { method: 'POST', body: { tipo_refeicao: tipo } });

      document.getElementById('successMeal').textContent = jantar ? 'jantar' : 'almoço';
      document.getElementById('successMealSummary').textContent = jantar ? 'Jantar' : 'Almoço';
      document.getElementById('successPriority').textContent = reserva.prioridade ? 'Sim (auxílio)' : 'Não (lista geral)';
      document.getElementById('successPosition').textContent =
        reserva.situacao === 'confirmada' ? `${reserva.posicao}º (dentro das vagas)` : `${reserva.posicao}º (lista de espera)`;

      document.getElementById('registrationCard').hidden = true;
      document.getElementById('successCard').hidden = false;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      mostrarErro(err.message);
      if (err.status === 409) setTimeout(() => location.replace('posicao.html'), 1500);
      else botao.disabled = false;
    }
  });
})().catch(() => {});
