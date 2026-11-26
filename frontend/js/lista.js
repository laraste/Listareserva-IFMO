(async function () {
  const {
    api, esc, etiqueta, toast, iniciarPagina, dataBonita, horaBonita,
    NOMES_REFEICAO, ICONES_REFEICAO
  } = Reserva;

  await iniciarPagina();

  const grade = document.getElementById('refeicoes');
  const avisos = document.getElementById('avisos');
  let anterior = '';

  // Texto e botao conforme a situacao da refeicao.
  function estado(r, dados) {
    const m = r.minha_reserva;
    const nome = NOMES_REFEICAO[r.tipo].toLowerCase();
    if (m && m.status === 'ativa') {
      const onde = m.situacao === 'confirmada' ? 'dentro das vagas' : 'lista de espera';
      return {
        texto: `Você está na lista: posição ${m.posicao} (${onde}${m.provisoria ? ', provisória' : ''}).`,
        rotulo: 'Ver minha posição', destino: 'posicao.html'
      };
    }
    if (!r.com_refeicao) return { texto: `Não há ${nome} hoje.`, rotulo: 'Sem refeição' };
    if (dados.motivo_bloqueio) return { texto: dados.motivo_bloqueio, rotulo: 'Indisponível' };
    if (dados.suspensao) return { texto: 'Suas reservas estão suspensas.', rotulo: 'Indisponível' };
    if (r.janela.aberta) {
      return {
        texto: `Inscrições abertas até ${horaBonita(r.janela.fim)}.`,
        rotulo: `Reservar ${nome}`, destino: `cadastro.html?refeicao=${r.tipo}`
      };
    }
    if (r.janela.estado === 'antes') {
      return { texto: `Inscrições abrem às ${horaBonita(r.janela.inicio)}.`, rotulo: 'Ainda não abriu' };
    }
    return { texto: 'Inscrições encerradas hoje.', rotulo: 'Encerrado' };
  }

  function cartao(r, dados) {
    const e = estado(r, dados);
    return `
      <article class="panel meal-card">
        <div class="meal-top">
          <div class="meal-title">
            <span class="meal-icon ${r.tipo}"><i class="bx ${ICONES_REFEICAO[r.tipo]}" aria-hidden="true"></i></span>
            <h2>${NOMES_REFEICAO[r.tipo]}</h2>
          </div>
          ${r.janela.aberta ? etiqueta('confirmada', 'Aberta') : ''}
        </div>
        ${r.com_refeicao ? `
        <dl class="facts">
          <div><dt>Inscrições</dt><dd>${horaBonita(r.janela.inicio)} às ${horaBonita(r.janela.fim)}</dd></div>
          <div><dt>Vagas</dt><dd>${r.vagas}</dd></div>
          <div><dt>Inscritos</dt><dd>${r.inscritos}</dd></div>
        </dl>` : ''}
        ${r.observacao ? `<p class="muted">${esc(r.observacao)}</p>` : ''}
        <p>${esc(e.texto)}</p>
        ${e.destino
          ? `<a class="button" href="${e.destino}">${esc(e.rotulo)} <i class="bx bx-right-arrow-alt" aria-hidden="true"></i></a>`
          : `<button class="button" type="button" disabled>${esc(e.rotulo)}</button>`}
      </article>`;
  }

  async function carregar() {
    try {
      const dados = await api('/api/reservas/hoje');
      const html = dados.refeicoes.map(r => cartao(r, dados)).join('');
      // So redesenha quando muda (nao atrapalha quem usa teclado ou leitor de tela).
      if (html === anterior) return;
      anterior = html;
      grade.innerHTML = html;
      avisos.innerHTML = dados.suspensao ? `
        <div class="banner danger" role="alert"><i class="bx bx-error-circle" aria-hidden="true"></i>
          <p><strong>Reservas suspensas até ${dataBonita(dados.suspensao.ate)}</strong><br>
          Foram registradas ${dados.suspensao.faltas} falta(s). Se houve engano, procure o setor de reservas.</p></div>` : '';
    } catch (err) {
      toast(err.message, 'erro');
    }
  }

  await carregar();
  // Mantem horarios e vagas atualizados sem recarregar a pagina
  setInterval(() => { if (!document.hidden) carregar(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) carregar(); });
})().catch(() => {});
