(async function () {
  const { api, esc, toast, iniciarPagina, sair, dataBonita, NOMES_REFEICAO } = Reserva;
  const usuario = await iniciarPagina();

  document.getElementById('perfilAvatar').textContent = usuario.nome.charAt(0).toUpperCase();
  document.getElementById('perfilNome').textContent = usuario.nome;
  document.getElementById('perfilMatricula').textContent = `Matrícula ${usuario.matricula}`;
  document.getElementById('dNome').textContent = usuario.nome;
  document.getElementById('dMatricula').textContent = usuario.matricula;
  document.getElementById('dCampus').textContent = usuario.campus || '—';
  document.getElementById('dCurso').textContent = usuario.curso || '—';
  document.getElementById('logoutButton').addEventListener('click', sair);

  api('/api/reservas/hoje').then(d => {
    document.getElementById('prioridadeTexto').textContent = d.prioridade
      ? 'Você tem auxílio estudantil ativo neste ano e é atendido(a) com prioridade.'
      : 'Nenhum auxílio estudantil ativo encontrado para este ano. Em caso de dúvida, procure o setor de reservas.';
  }).catch(() => {});

  const selAno = document.getElementById('filtroAno');
  const selTipo = document.getElementById('filtroTipo');
  const tbody = document.getElementById('historico');
  let anosCarregados = false;

  const ROTULO = { confirmada: 'Confirmada', espera: 'Em espera', cancelada: 'Cancelada' };

  async function carregar() {
    const q = new URLSearchParams();
    if (selAno.value) q.set('ano', selAno.value);
    if (selTipo.value) q.set('tipo', selTipo.value);
    try {
      const d = await api('/api/reservas/minhas?' + q);
      if (!anosCarregados) {
        const atual = new Date().getFullYear();
        const anos = [...new Set([atual, ...d.anos])].sort((a, b) => b - a);
        selAno.innerHTML = '<option value="">Todos os anos</option>' +
          anos.map(a => `<option value="${a}">${a}</option>`).join('');
        anosCarregados = true;
      }
      tbody.innerHTML = d.reservas.length === 0
        ? '<tr><td colspan="4">Nenhuma reserva encontrada.</td></tr>'
        : d.reservas.map(r => `
            <tr>
              <td>${dataBonita(r.data_reserva)}</td>
              <td>${NOMES_REFEICAO[r.tipo_refeicao]}</td>
              <td>${r.posicao ? r.posicao + 'º' : '—'}</td>
              <td><span class="chip ${esc(r.situacao)}">${ROTULO[r.situacao]}</span>${r.prioridade ? ' ★' : ''}</td>
            </tr>`).join('');
    } catch (err) {
      toast(err.message, 'erro');
    }
  }

  selAno.addEventListener('change', carregar);
  selTipo.addEventListener('change', carregar);
  carregar();
})().catch(() => {});
