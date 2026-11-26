(async function () {
  const {
    api, etiqueta, toast, iniciarPagina, sair, avatar, paginador, dataBonita, hojeIso, nomesDosDias,
    NOMES_REFEICAO, SITUACOES, CATEGORIAS
  } = Reserva;
  const usuario = await iniciarPagina();
  const $ = (id) => document.getElementById(id);

  $('perfilTopo').prepend(avatar(usuario, 'avatar-large'));
  $('perfilNome').textContent = usuario.nome;
  $('dMatricula').textContent = usuario.matricula;
  $('dCampus').textContent = usuario.campus || '—';
  $('dCurso').textContent = usuario.curso || '—';
  $('dVinculo').textContent = usuario.tipo_usuario || '—';
  $('logoutButton').addEventListener('click', sair);

  api('/api/reservas/hoje').then(d => {
    for (const r of d.refeicoes) {
      $(r.tipo === 'almoco' ? 'dPrioridadeAlmoco' : 'dPrioridadeJantar').textContent =
        r.prioridade ? CATEGORIAS[r.prioridade] : 'Não';
    }
    // Mostra o que foi lido do horario do SUAP, para o estudante conferir.
    if (d.contraturno_suap) {
      const partes = Object.entries(d.contraturno_suap).filter(([, dias]) => dias.length)
        .map(([tipo, dias]) => `${NOMES_REFEICAO[tipo].toLowerCase()}: ${nomesDosDias(dias.join(','))}`);
      $('contraturno').textContent = partes.length
        ? `Pelo seu horário no SUAP, você tem aula no contraturno (${partes.join(' · ')}). É atualizado cada vez que você entra.`
        : 'Seu horário no SUAP não indica aula no contraturno. Se tiver, peça ao docente para incluir você.';
    }
    if (d.suspensao) {
      $('avisos').innerHTML = `<div class="banner danger"><i class="bx bx-error-circle" aria-hidden="true"></i>
        <p><strong>Reservas suspensas até ${dataBonita(d.suspensao.ate)}</strong> por faltas.</p></div>`;
    }
  }).catch(() => {});

  const selAno = $('filtroAno');
  const selTipo = $('filtroTipo');
  let anosCarregados = false;

  async function carregar(pagina = 1) {
    const q = new URLSearchParams({ pagina });
    if (selAno.value) q.set('ano', selAno.value);
    if (selTipo.value) q.set('tipo', selTipo.value);
    try {
      const d = await api('/api/reservas/minhas?' + q);
      if (!anosCarregados) {
        const atual = Number(hojeIso().slice(0, 4));
        const anos = [...new Set([atual, ...d.anos])].sort((a, b) => b - a);
        selAno.innerHTML = '<option value="">Todos os anos</option>' +
          anos.map(a => `<option value="${a}">${a}</option>`).join('');
        anosCarregados = true;
      }
      $('historico').innerHTML = d.reservas.length === 0
        ? '<tr><td colspan="4" class="empty-cell">Nenhuma reserva encontrada.</td></tr>'
        : d.reservas.map(r => `
            <tr>
              <td class="nowrap">${dataBonita(r.data)}</td>
              <td>${NOMES_REFEICAO[r.tipo]}</td>
              <td>${r.posicao ? r.posicao + 'º' : '—'}</td>
              <td>${etiqueta(r.situacao, SITUACOES[r.situacao])}
                ${r.prioridade ? etiqueta('prio', 'Prioridade') : ''}
                ${r.presenca ? etiqueta(r.presenca, r.presenca === 'presente' ? 'Presente' : 'Falta') : ''}</td>
            </tr>`).join('');
      paginador($('paginas'), d, carregar);
    } catch (err) {
      toast(err.message, 'erro');
    }
  }

  selAno.addEventListener('change', () => carregar());
  selTipo.addEventListener('change', () => carregar());
  carregar();
})().catch(() => {});
