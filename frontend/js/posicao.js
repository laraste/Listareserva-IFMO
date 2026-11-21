(async function () {
  const { api, esc, toast, iniciarPagina } = Reserva;
  const usuario = await iniciarPagina();

  const vazio = document.getElementById('emptyState');
  const comReserva = document.getElementById('reservationState');
  const cards = document.getElementById('cards');

  const HORARIOS = {
    almoco: { nome: 'Almoço', periodo: 'PERÍODO 1' },
    jantar: { nome: 'Jantar', periodo: 'PERÍODO 2' }
  };

  function cardHtml(ref, dados) {
    const m = ref.minha_reserva;
    const h = HORARIOS[ref.tipo];
    const j = ref.janela;
    const confirmada = m.situacao === 'confirmada';
    const situacao = confirmada
      ? `Confirmada — você está dentro das ${ref.vagas} vagas`
      : `Em espera — ${m.posicao - ref.vagas}º fora das ${ref.vagas} vagas`;

    return `
      <article class="position-card" data-id="${m.id}">
        <div class="position-top">
          <div>
            <span class="eyebrow">SUA REFEIÇÃO</span>
            <h2>${h.nome}</h2>
            <p>Inscrições de ${esc(j.inicio.replace(':', 'h'))} às ${esc(j.fim.replace(':', 'h'))}</p>
          </div>
          <span class="period-badge">${h.periodo}</span>
        </div>

        <div class="position-number">
          <span>Sua posição na lista</span>
          <strong>${m.posicao}º</strong>
          <span>${esc(situacao)}</span>
        </div>

        <div class="student-details">
          <div class="student-avatar">${esc(usuario.nome.charAt(0).toUpperCase())}</div>
          <div>
            <span class="detail-label">Estudante</span>
            <strong>${esc(usuario.nome)}</strong>
          </div>
        </div>

        <div class="priority-details">
          <i class="bx bx-shield-quarter"></i>
          <div>
            <strong>Condição de prioridade</strong>
            <p>${m.prioridade ? 'Com prioridade (auxílio estudantil)' : 'Sem prioridade (lista geral)'}</p>
          </div>
        </div>

        <div class="position-actions">
          <button type="button" class="secondary-button" data-acao="atualizar">
            <i class="bx bx-refresh"></i> Atualizar
          </button>
          <button type="button" class="cancel-button" data-acao="cancelar">
            <i class="bx bx-x-circle"></i> Cancelar inscrição
          </button>
        </div>
      </article>`;
  }

  async function carregar() {
    const dados = await api('/api/reservas/hoje');
    const ativas = dados.refeicoes.filter(r => r.minha_reserva && r.minha_reserva.status === 'ativa');
    vazio.hidden = ativas.length > 0;
    comReserva.hidden = ativas.length === 0;
    cards.innerHTML = ativas.map(r => cardHtml(r, dados)).join('');
  }

  cards.addEventListener('click', async (e) => {
    const botao = e.target.closest('button[data-acao]');
    if (!botao) return;
    const id = botao.closest('.position-card').dataset.id;

    try {
      if (botao.dataset.acao === 'cancelar') {
        if (!confirm('Cancelar esta inscrição? Se quiser voltar, você entra no fim da fila.')) return;
        await api(`/api/reservas/${id}`, { method: 'DELETE' });
        toast('Inscrição cancelada.');
      }
      await carregar();
      if (botao.dataset.acao === 'atualizar') toast('Posição atualizada.');
    } catch (err) {
      toast(err.message, 'erro');
    }
  });

  try {
    await carregar();
  } catch (err) {
    toast(err.message, 'erro');
  }
  setInterval(() => carregar().catch(() => {}), 30000);
})().catch(() => {});
