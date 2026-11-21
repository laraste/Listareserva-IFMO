(async function () {
  const { api, toast, iniciarPagina } = Reserva;

  await iniciarPagina();

  function pintar(refeicao, dados) {
    const card = document.querySelector(`[data-meal="${refeicao.tipo}"]`);
    if (!card) return;
    const ponto = card.querySelector('.status-dot');
    const texto = card.querySelector('.status-text');
    const info = card.querySelector('[data-info]');
    const botao = card.querySelector('[data-botao]');
    const rotulo = botao.querySelector('span');
    const nome = refeicao.tipo === 'almoco' ? 'almoço' : 'jantar';
    const j = refeicao.janela;
    const m = refeicao.minha_reserva;

    info.textContent = `${refeicao.vagas} vagas hoje · ${refeicao.inscritos} inscritos`;
    botao.classList.remove('desabilitado');
    ponto.className = 'status-dot';

    if (m && m.status === 'ativa') {
      ponto.classList.add('reservada');
      texto.textContent = m.situacao === 'confirmada'
        ? `Você está na lista: posição ${m.posicao} (dentro das vagas)`
        : `Você está na lista: posição ${m.posicao} (lista de espera)`;
      rotulo.textContent = 'Ver minha posição';
      botao.href = 'posicao.html';
      return;
    }

    botao.href = `cadastro.html?refeicao=${refeicao.tipo}`;

    if (!dados.pode_reservar) {
      ponto.classList.add('encerrada');
      texto.textContent = 'Reservas disponíveis apenas para estudantes';
      rotulo.textContent = 'Indisponível';
      botao.classList.add('desabilitado');
    } else if (j.aberta) {
      ponto.classList.add('aberta');
      texto.textContent = `Inscrições abertas até ${j.fim.replace(':', 'h')}`;
      rotulo.textContent = `Reservar ${nome}`;
    } else if (j.estado === 'antes') {
      ponto.classList.add('antes');
      texto.textContent = `Inscrições abrem às ${j.inicio.replace(':', 'h')}`;
      rotulo.textContent = 'Ainda não abriu';
      botao.classList.add('desabilitado');
    } else {
      ponto.classList.add('encerrada');
      texto.textContent = 'Inscrições encerradas hoje';
      rotulo.textContent = 'Encerrado';
      botao.classList.add('desabilitado');
    }
  }

  async function carregar() {
    try {
      const dados = await api('/api/reservas/hoje');
      dados.refeicoes.forEach(r => pintar(r, dados));
    } catch (err) {
      toast(err.message, 'erro');
    }
  }

  await carregar();
  // Mantem os horarios e vagas atualizados sem recarregar a pagina
  setInterval(carregar, 30000);
})().catch(() => {});
