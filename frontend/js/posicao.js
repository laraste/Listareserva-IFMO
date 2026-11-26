(async function () {
  const {
    api, esc, etiqueta, toast, perguntar, iniciarPagina, horaBonita,
    NOMES_REFEICAO, ICONES_REFEICAO, SITUACOES, CATEGORIAS
  } = Reserva;
  await iniciarPagina();

  const vazio = document.getElementById('emptyState');
  const cards = document.getElementById('cards');
  let anterior = null;

  function explicacao(ref, m) {
    if (m.presenca === 'presente') return 'Presença registrada. Bom apetite!';
    if (m.presenca === 'falta') return 'Foi registrada uma falta. Se houve engano, procure o setor de reservas.';
    if (m.provisoria) {
      return `Posição provisória: o resultado sai quando as inscrições encerrarem, às ${horaBonita(ref.janela.fim)}.`;
    }
    return m.situacao === 'confirmada'
      ? 'Lista fechada: sua refeição está confirmada.'
      : 'Lista fechada: se alguém confirmado cancelar, a vaga passa para o próximo da espera.';
  }

  function cartao(ref) {
    const m = ref.minha_reserva;
    const mostrarQr = m.situacao === 'confirmada' && !m.presenca;
    return `
      <article class="panel meal-card">
        <div class="meal-top">
          <div class="meal-title">
            <span class="meal-icon ${ref.tipo}"><i class="bx ${ICONES_REFEICAO[ref.tipo]}" aria-hidden="true"></i></span>
            <h2>${NOMES_REFEICAO[ref.tipo]}</h2>
          </div>
          ${etiqueta(m.provisoria ? 'provisoria' : m.situacao,
            m.provisoria ? 'Provisória' : SITUACOES[m.situacao])}
        </div>

        <div class="position-number">
          <span>Sua posição na lista</span>
          <strong>${m.posicao}º</strong>
          <span>${ref.vagas} vagas · ${m.situacao === 'confirmada' ? 'dentro das vagas' : 'em espera'}</span>
        </div>

        <p>${esc(explicacao(ref, m))}</p>
        <p class="muted">${m.prioridade ? `Com prioridade: ${esc(CATEGORIAS[m.categoria] || 'sim')}.` : 'Lista geral (sem prioridade).'}</p>

        ${mostrarQr ? `
        <div class="qr-box">
          <img src="/api/reservas/${m.id}/qr" alt="Código QR desta reserva" width="190" height="190">
          <span class="muted">Mostre na cantina${m.provisoria ? ' depois que a lista fechar' : ''}.</span>
        </div>` : ''}

        ${m.pode_cancelar ? `
        <button type="button" class="button danger" data-cancelar="${m.id}" data-refeicao="${ref.tipo}">
          <i class="bx bx-x-circle" aria-hidden="true"></i> Cancelar inscrição
        </button>
        <p class="muted">Cancelamento permitido ${ref.janela.aberta ? 'durante as inscrições e ' : ''}até ${horaBonita(ref.prazo_cancelamento)}.</p>`
        : (!m.presenca ? `<p class="muted">O prazo para cancelar terminou às ${horaBonita(ref.prazo_cancelamento)}.</p>` : '')}
      </article>`;
  }

  async function carregar() {
    const dados = await api('/api/reservas/hoje');
    const ativas = dados.refeicoes.filter(r => r.minha_reserva && r.minha_reserva.status === 'ativa');
    const html = ativas.map(cartao).join('');
    vazio.hidden = ativas.length > 0;
    cards.hidden = ativas.length === 0;
    if (html !== anterior) {
      anterior = html;
      cards.innerHTML = html;
    }
  }

  cards.addEventListener('click', async (e) => {
    const botao = e.target.closest('[data-cancelar]');
    if (!botao) return;
    const ok = await perguntar({
      titulo: 'Cancelar esta inscrição?',
      texto: 'Se você se inscrever de novo, entra no fim da fila. Depois que as inscrições encerram não é possível voltar.',
      confirmar: 'Cancelar inscrição',
      perigo: true
    });
    if (!ok) return;
    try {
      await api(`/api/reservas/${botao.dataset.cancelar}`, { method: 'DELETE' });
      toast('Inscrição cancelada.');
    } catch (err) {
      toast(err.message, 'erro');
    }
    await carregar().catch(() => {});
  });

  try {
    await carregar();
  } catch (err) {
    toast(err.message, 'erro');
  }
  setInterval(() => { if (!document.hidden) carregar().catch(() => {}); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) carregar().catch(() => {}); });
})().catch(() => {});
