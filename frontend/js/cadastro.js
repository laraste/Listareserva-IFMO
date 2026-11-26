(async function () {
  const { api, confirmar, iniciarPagina, horaBonita, NOMES_REFEICAO, ICONES_REFEICAO, CATEGORIAS } = Reserva;
  await iniciarPagina();

  const tipo = new URLSearchParams(location.search).get('refeicao') === 'jantar' ? 'jantar' : 'almoco';
  const nome = NOMES_REFEICAO[tipo];
  const $ = (id) => document.getElementById(id);

  $('mealName').textContent = nome;
  $('mealIcon').className = `meal-icon ${tipo}`;
  $('mealIcon').innerHTML = `<i class="bx ${ICONES_REFEICAO[tipo]}" aria-hidden="true"></i>`;

  const form = $('registrationForm');
  const erro = $('formError');
  const botao = form.querySelector('button[type="submit"]');
  const mostrarErro = (msg) => { erro.textContent = msg; erro.hidden = false; };

  let dados;
  try {
    dados = await api('/api/reservas/hoje');
  } catch (err) {
    mostrarErro(err.message);
    return;
  }

  const ref = dados.refeicoes.find(r => r.tipo === tipo);

  // Ja reservou? vai direto para a posicao
  if (ref.minha_reserva && ref.minha_reserva.status === 'ativa') {
    window.location.replace('posicao.html');
    return;
  }

  $('mealTime').textContent =
    `Inscrições das ${horaBonita(ref.janela.inicio)} às ${horaBonita(ref.janela.fim)}`;
  $('priorityTitle').textContent = ref.prioridade
    ? `Você tem prioridade: ${CATEGORIAS[ref.prioridade]}` : 'Você participa da lista geral';
  $('priorityText').textContent = ref.prioridade
    ? 'Você vem antes na fila nesta refeição.'
    : 'Nenhuma prioridade encontrada para hoje. Se isso estiver errado, procure o Serviço Social.';

  if (!ref.com_refeicao) mostrarErro(`Não há ${nome.toLowerCase()} hoje.`);
  else if (dados.motivo_bloqueio) mostrarErro(dados.motivo_bloqueio);
  else if (dados.suspensao) mostrarErro('Suas reservas estão suspensas por faltas. Procure o setor de reservas.');
  else if (!ref.janela.aberta) {
    mostrarErro(ref.janela.estado === 'antes'
      ? `As inscrições abrem às ${horaBonita(ref.janela.inicio)}.`
      : 'As inscrições de hoje já encerraram.');
  } else botao.disabled = false;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    const ok = await confirmar(`Confirmar inscrição no ${nome.toLowerCase()}?`,
      'Reserve apenas se for comer. Se desistir, cancele dentro do prazo para a vaga ficar com outra pessoa.',
      'Confirmar inscrição');
    if (!ok) return;
    botao.disabled = true;
    try {
      const { reserva } = await api('/api/reservas', { method: 'POST', body: { tipo_refeicao: tipo } });

      $('successMeal').textContent = nome;
      $('successPriority').textContent = reserva.prioridade ? CATEGORIAS[reserva.categoria] : 'Não (lista geral)';
      $('successPosition').textContent =
        `${reserva.posicao}º — ${reserva.situacao === 'confirmada' ? 'dentro das vagas' : 'lista de espera'}`;
      $('successNote').textContent = reserva.provisoria
        ? `Posição provisória: o resultado sai quando as inscrições encerrarem, às ${horaBonita(ref.janela.fim)}.`
        : '';

      $('registrationCard').hidden = true;
      $('successCard').hidden = false;
      window.scrollTo({ top: 0 });
    } catch (err) {
      mostrarErro(err.message);
      if (err.status === 409) setTimeout(() => location.replace('posicao.html'), 1500);
      else botao.disabled = false;
    }
  });
})().catch(() => {});
