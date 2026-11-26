// Painel: abas, visao do dia e lista de reservas.
// As demais abas ficam em admin-calendario.js e admin-cadastros.js, que usam o
// objeto "Painel" definido aqui.
(function () {
  const {
    api, esc, etiqueta, toast, perguntar, confirmar, avisar, iniciarPagina, paginador, dataBonita, hojeIso,
    NOMES_REFEICAO, SITUACOES, CATEGORIAS
  } = Reserva;
  const $ = (id) => document.getElementById(id);

  const abas = {};
  const Painel = {
    usuario: null,
    // Registra o que carregar quando a aba for aberta.
    aba(nome, carregar) { abas[nome] = carregar; },
    // Executa uma acao e mostra o erro, se houver.
    async tentar(fn) {
      try { return await fn(); } catch (err) { toast(err.message, 'erro'); }
    }
  };
  window.Painel = Painel;
  const { tentar } = Painel;

  function abrir(nome) {
    if (!abas[nome]) nome = 'dia';
    document.querySelectorAll('[data-aba]').forEach(b =>
      b.setAttribute('aria-selected', String(b.dataset.aba === nome)));
    document.querySelectorAll('[data-painel]').forEach(p => { p.hidden = p.dataset.painel !== nome; });
    history.replaceState(null, '', `#${nome}`);
    tentar(abas[nome]);
  }

  // ------------------------------------------------ aba "Dia"
  async function carregarDia() {
    const dia = $('dia').value;
    if (!dia) return;
    const { refeicoes } = await api(`/api/admin/resumo?data=${dia}`);

    const semVagas = Object.values(refeicoes).some(r => r.com_refeicao && r.vagas === 0);
    $('avisoVagas').innerHTML = semVagas ? `
      <div class="banner warn"><i class="bx bx-error" aria-hidden="true"></i>
        <p>Há refeição com <strong>0 vagas</strong>: todos ficam na espera. Defina as vagas na aba Regras ou Calendário.</p></div>` : '';

    $('resumo').innerHTML = Object.entries(refeicoes).map(([tipo, r]) => `
      <article class="panel stat">
        <h2>${NOMES_REFEICAO[tipo]}</h2>
        ${r.com_refeicao ? `
        <strong>${r.inscritos} <small>inscrito(s) · ${r.vagas} vagas</small></strong>
        <p>${etiqueta('confirmada', `${r.confirmados} confirmados`)}
           ${etiqueta('espera', `${r.espera} em espera`)}
           ${etiqueta('prio', `${r.prioritarios} com prioridade`)}</p>
        <p>${r.presentes} presente(s) · ${r.faltas} falta(s) · ${r.canceladas} cancelada(s)</p>
        <p class="muted">Inscrições ${r.janela.inicio} às ${r.janela.fim} ·
           ${r.fechada ? 'lista fechada' : 'lista ainda não fechada'}</p>`
        : '<p>Sem refeição neste dia.</p>'}
        ${r.observacao ? `<p class="muted">${esc(r.observacao)}</p>` : ''}
        ${dia >= hojeIso() ? `<button type="button" class="button secondary" data-ajustar="${tipo}">Ajustar este dia</button>` : ''}
      </article>`).join('');

    $('resumo').querySelectorAll('[data-ajustar]').forEach(b => b.addEventListener('click', () =>
      tentar(async () => {
        if (await Painel.ajustarDia(refeicoes[b.dataset.ajustar])) await carregarDia();
      })));
    $('inclusaoForm').querySelector('button').disabled = dia !== hojeIso();
  }

  $('dia').addEventListener('change', () => tentar(carregarDia));
  $('atualizarDia').addEventListener('click', () => tentar(carregarDia));

  $('inclusaoForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    tentar(async () => {
      const dados = Object.fromEntries(new FormData(form));
      const ok = await confirmar('Incluir na lista de hoje?',
        `Matrícula ${dados.matricula}, ${NOMES_REFEICAO[dados.tipo].toLowerCase()}. A inclusão fica registrada com o seu nome.`,
        'Incluir');
      if (!ok) return;
      const { reserva } = await api('/api/admin/reservas', { method: 'POST', body: dados });
      toast(`${reserva.nome} entrou na posição ${reserva.posicao} (${SITUACOES[reserva.situacao].toLowerCase()}).`);
      form.reset();
      await carregarDia();
    });
  });

  // Impressao da lista completa de confirmados (todas as paginas).
  async function todas(consulta) {
    const lista = [];
    for (let pagina = 1, paginas = 1; pagina <= paginas; pagina++) {
      const d = await api(`/api/admin/reservas?${consulta}&pagina=${pagina}`);
      paginas = d.paginas;
      lista.push(...d.reservas);
    }
    return lista;
  }

  $('imprimir').addEventListener('click', () => tentar(async () => {
    const dia = $('dia').value;
    const lista = await todas(new URLSearchParams({ data: dia, situacao: 'confirmada' }));
    $('impressao').innerHTML = ['almoco', 'jantar'].map(tipo => {
      const doTipo = lista.filter(r => r.tipo_refeicao === tipo);
      const provisoria = doTipo.some(r => r.provisoria);
      return `
        <h2>${NOMES_REFEICAO[tipo]} — ${dataBonita(dia)} — ${doTipo.length} confirmado(s)${provisoria ? ' (lista provisória)' : ''}</h2>
        <table><thead><tr><th>Posição</th><th>Matrícula</th><th>Nome</th><th>Curso</th><th>Assinatura</th></tr></thead>
        <tbody>${doTipo.map(r => `<tr><td>${r.posicao}º</td><td>${esc(r.matricula)}</td>
          <td>${esc(r.nome)}</td><td>${esc(r.curso || '')}</td><td></td></tr>`).join('')}</tbody></table>`;
    }).join('');
    window.print();
  }));

  // ------------------------------------------------ aba "Reservas"
  const filtros = $('filtros');
  let paginaAtual = 1;

  function consulta() {
    const q = new URLSearchParams();
    for (const [chave, valor] of new FormData(filtros)) {
      if (String(valor).trim()) q.set(chave, String(valor).trim());
    }
    return q;
  }

  function acoes(r) {
    const botoes = [`<button type="button" class="link-button" data-acao="historico">Histórico</button>`];
    if (r.status === 'ativa' && !r.presenca && r.data_reserva >= hojeIso()) {
      botoes.push('<button type="button" class="link-button danger" data-acao="cancelar">Cancelar</button>');
    }
    if (r.presenca === 'falta') {
      botoes.push('<button type="button" class="link-button" data-acao="justificar">Justificar falta</button>');
    }
    return botoes.join(' ');
  }

  async function carregarReservas(pagina = paginaAtual) {
    paginaAtual = pagina;
    const q = consulta();
    $('baixarCsv').href = `/api/admin/reservas.csv?${q}`;
    q.set('pagina', pagina);
    const d = await api(`/api/admin/reservas?${q}`);
    $('tabelaReservas').innerHTML = d.reservas.length === 0
      ? '<tr><td colspan="9" class="empty-cell">Nenhuma reserva encontrada para esses filtros.</td></tr>'
      : d.reservas.map(r => `
        <tr data-id="${r.id}">
          <td>${r.posicao ? r.posicao + 'º' : '—'}</td>
          <td class="nowrap">${dataBonita(r.data_reserva)}</td>
          <td>${NOMES_REFEICAO[r.tipo_refeicao]}</td>
          <td>${esc(r.matricula)}</td>
          <td>${esc(r.nome)}${r.origem === 'setor' ? ` ${etiqueta('', 'Incluída pelo setor')}` : ''}</td>
          <td>${r.prioridade ? etiqueta('prio', CATEGORIAS[r.categoria] || 'Sim') : 'Não'}</td>
          <td>${etiqueta(r.situacao, SITUACOES[r.situacao])}${r.provisoria ? ` ${etiqueta('provisoria', 'provisória')}` : ''}</td>
          <td>${r.presenca ? etiqueta(r.presenca, r.presenca === 'presente' ? 'Presente' : 'Falta') : '—'}</td>
          <td class="row-actions">${acoes(r)}</td>
        </tr>`).join('');
    paginador($('paginasReservas'), d, (p) => tentar(() => carregarReservas(p)));
  }

  $('tabelaReservas').addEventListener('click', (e) => {
    const botao = e.target.closest('[data-acao]');
    if (!botao) return;
    const id = botao.closest('tr').dataset.id;
    tentar(async () => {
      if (botao.dataset.acao === 'historico') {
        const { eventos } = await api(`/api/admin/reservas/${id}/eventos`);
        const texto = eventos.map(ev =>
          `${dataBonita(ev.criado_em)} ${ev.criado_em.slice(11, 16)} — ${ev.evento.replace(/_/g, ' ')}` +
          `${ev.por_matricula ? ` (${ev.por_matricula})` : ''}${ev.detalhes ? `: ${ev.detalhes}` : ''}`).join(' | ');
        await avisar('Histórico da reserva', texto || 'Sem eventos registrados.');
        return;
      }
      const cancelar = botao.dataset.acao === 'cancelar';
      const resposta = await perguntar({
        titulo: cancelar ? 'Cancelar esta reserva?' : 'Justificar a falta',
        campos: [{ nome: 'justificativa', rotulo: cancelar ? 'Motivo (opcional)' : 'Justificativa', obrigatorio: !cancelar, maximo: 255 }],
        confirmar: cancelar ? 'Cancelar reserva' : 'Salvar',
        perigo: cancelar
      });
      if (!resposta) return;
      await api(cancelar ? `/api/admin/reservas/${id}` : `/api/admin/reservas/${id}/justificar-falta`,
        { method: cancelar ? 'DELETE' : 'POST', body: resposta });
      toast(cancelar ? 'Reserva cancelada.' : 'Falta justificada.');
      await carregarReservas();
    });
  });

  let espera;
  filtros.addEventListener('input', () => {
    clearTimeout(espera);
    espera = setTimeout(() => tentar(() => carregarReservas(1)), 300);
  });
  filtros.addEventListener('submit', e => e.preventDefault());

  // ------------------------------------------------ inicio
  Painel.aba('dia', carregarDia);
  Painel.aba('reservas', () => carregarReservas(1));

  // Os outros arquivos registram suas abas antes deste evento.
  document.addEventListener('DOMContentLoaded', () => tentar(async () => {
    Painel.usuario = await iniciarPagina({ papeis: ['setor'] });
    $('dia').value = hojeIso();
    filtros.de.value = hojeIso();
    filtros.ate.value = hojeIso();
    document.querySelectorAll('[data-aba]').forEach(b =>
      b.addEventListener('click', () => abrir(b.dataset.aba)));
    abrir(location.hash.slice(1));
  }));
})();
