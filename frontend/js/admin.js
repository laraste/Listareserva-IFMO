(async function () {
  const { api, esc, toast, iniciarPagina, dataBonita, NOMES_REFEICAO } = Reserva;
  const usuario = await iniciarPagina({ admin: true });

  const $ = (id) => document.getElementById(id);
  const ROTULO = { confirmada: 'Confirmada', espera: 'Em espera', cancelada: 'Cancelada' };

  // Data de hoje no fuso do campus
  const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Fortaleza' }).format(new Date());
  $('diaSelecionado').value = hoje;
  $('auxAno').value = hoje.slice(0, 4);

  let ultimaLista = [];

  // ------------------------------------------------ resumo + vagas
  async function carregarResumo() {
    const dia = $('diaSelecionado').value;
    if (!dia) return;
    const [{ refeicoes }, vagas] = await Promise.all([
      api(`/api/admin/resumo?data=${dia}`),
      api(`/api/admin/vagas?data=${dia}`)
    ]);

    const a = refeicoes.almoco, j = refeicoes.jantar;
    $('totalRequests').textContent = a.inscritos + j.inscritos;
    $('lunchRequests').textContent = a.inscritos;
    $('dinnerRequests').textContent = j.inscritos;
    const detalhe = r => `${r.confirmados} confirmados · ${r.espera} em espera · ${r.prioritarios} com prioridade`;
    $('lunchDetail').textContent = detalhe(a);
    $('dinnerDetail').textContent = detalhe(j);

    $('lunchVacancies').value = vagas.dia.almoco.vagas;
    $('dinnerVacancies').value = vagas.dia.jantar.vagas;
    $('vacancyHelp').textContent = (vagas.dia.almoco.ajustada || vagas.dia.jantar.ajustada)
      ? `Vagas ajustadas para ${dataBonita(dia)}. Padrão dos outros dias: almoço ${vagas.padrao.almoco}, jantar ${vagas.padrao.jantar}.`
      : `${dataBonita(dia)} usa o padrão (almoço ${vagas.padrao.almoco}, jantar ${vagas.padrao.jantar}). Salve para ajustar só este dia.`;
  }

  $('vacancyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/vagas', { method: 'PUT', body: {
        data: $('diaSelecionado').value,
        almoco: Number($('lunchVacancies').value),
        jantar: Number($('dinnerVacancies').value)
      } });
      toast('Vagas salvas para este dia.');
      await Promise.all([carregarResumo(), carregarLista()]);
    } catch (err) { toast(err.message, 'erro'); }
  });

  $('saveDefault').addEventListener('click', async () => {
    if (!confirm('Usar estes valores como padrão para todos os dias sem ajuste?')) return;
    try {
      await api('/api/admin/vagas/padrao', { method: 'PUT', body: {
        almoco: Number($('lunchVacancies').value),
        jantar: Number($('dinnerVacancies').value)
      } });
      toast('Vagas padrão salvas.');
      await Promise.all([carregarResumo(), carregarLista()]);
    } catch (err) { toast(err.message, 'erro'); }
  });

  // ------------------------------------------------ lista de reservas
  function consultaLista() {
    const q = new URLSearchParams();
    if ($('filtroEscopo').value === 'ano') q.set('ano', $('filtroAno').value);
    else q.set('data', $('diaSelecionado').value);
    if ($('mealFilter').value) q.set('tipo', $('mealFilter').value);
    if ($('filtroPrioridade').value) q.set('prioridade', $('filtroPrioridade').value);
    if ($('filtroSituacao').value) q.set('situacao', $('filtroSituacao').value);
    if ($('filtroBusca').value.trim()) q.set('busca', $('filtroBusca').value.trim());
    return q;
  }

  async function carregarLista() {
    const tbody = $('requestsTable');
    try {
      const { reservas } = await api('/api/admin/reservas?' + consultaLista());
      ultimaLista = reservas;
      const ativas = reservas.filter(r => r.status === 'ativa').length;
      $('listSummary').textContent =
        `${reservas.length} registro(s) · ${ativas} ativo(s) · ${reservas.length - ativas} cancelado(s)`;

      tbody.innerHTML = reservas.length === 0
        ? '<tr><td colspan="10" class="empty-cell">Nenhuma reserva encontrada para esses filtros.</td></tr>'
        : reservas.map(r => `
          <tr>
            <td>${r.posicao ? r.posicao + 'º' : '—'}</td>
            <td>${dataBonita(r.data_reserva)}</td>
            <td>${NOMES_REFEICAO[r.tipo_refeicao]}</td>
            <td>${esc(r.matricula)}</td>
            <td>${esc(r.nome)}</td>
            <td>${esc(r.curso || '—')}</td>
            <td>${r.prioridade ? '<span class="chip prio">Prioridade</span>' : 'Geral'}</td>
            <td><span class="chip ${esc(r.situacao)}">${ROTULO[r.situacao]}</span></td>
            <td>${esc(r.criada_em.slice(11, 19))}</td>
            <td>${r.status === 'ativa'
              ? `<button class="link-danger" data-cancelar="${r.id}">Cancelar</button>` : ''}</td>
          </tr>`).join('');
    } catch (err) { toast(err.message, 'erro'); }
  }

  $('requestsTable').addEventListener('click', async (e) => {
    const id = e.target.dataset.cancelar;
    if (!id || !confirm('Cancelar esta reserva?')) return;
    try {
      await api(`/api/admin/reservas/${id}`, { method: 'DELETE' });
      toast('Reserva cancelada.');
      await Promise.all([carregarResumo(), carregarLista()]);
    } catch (err) { toast(err.message, 'erro'); }
  });

  ['filtroEscopo', 'filtroAno', 'mealFilter', 'filtroPrioridade', 'filtroSituacao'].forEach(id =>
    $(id).addEventListener('change', carregarLista));
  let timerBusca;
  $('filtroBusca').addEventListener('input', () => {
    clearTimeout(timerBusca);
    timerBusca = setTimeout(carregarLista, 300);
  });
  $('refreshButton').addEventListener('click', () => Promise.all([carregarResumo(), carregarLista()]));
  $('diaSelecionado').addEventListener('change', () => {
    $('filtroEscopo').value = 'dia';
    Promise.all([carregarResumo(), carregarLista()]);
  });

  // ------------------------------------------------ exportar (Word) e relatorio
  function tabelaHtml(lista) {
    const linhas = lista.map(r => `<tr>
      <td>${r.posicao ?? ''}</td><td>${dataBonita(r.data_reserva)}</td>
      <td>${NOMES_REFEICAO[r.tipo_refeicao]}</td><td>${esc(r.matricula)}</td>
      <td>${esc(r.nome)}</td><td>${esc(r.curso || '')}</td>
      <td>${r.prioridade ? 'Sim' : 'Não'}</td><td>${ROTULO[r.situacao]}</td></tr>`).join('');
    return `<table border="1" cellspacing="0" cellpadding="4" style="border-collapse:collapse;font-size:11pt">
      <tr style="background:#e8efe9"><th>Posição</th><th>Data</th><th>Refeição</th><th>Matrícula</th>
      <th>Nome</th><th>Curso</th><th>Prioridade</th><th>Situação</th></tr>${linhas}</table>`;
  }

  $('exportButton').addEventListener('click', () => {
    if (ultimaLista.length === 0) { toast('Não há registros para exportar.', 'erro'); return; }
    const porAno = $('filtroEscopo').value === 'ano';
    const referencia = porAno ? $('filtroAno').value : $('diaSelecionado').value;
    const titulo = porAno ? `Reservas de ${referencia}` : `Reservas de ${dataBonita(referencia)}`;
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
      <head><meta charset="utf-8"><title>${esc(titulo)}</title></head>
      <body><h2>Reserva IFRN — ${esc(titulo)}</h2>${tabelaHtml(ultimaLista)}</body></html>`;
    const blob = new Blob(['﻿', html], { type: 'application/msword' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `reservas-${referencia}.doc`;
    link.click();
    URL.revokeObjectURL(link.href);
  });

  $('reportButton').addEventListener('click', async () => {
    const dia = $('diaSelecionado').value;
    try {
      const [{ refeicoes }, { reservas }] = await Promise.all([
        api(`/api/admin/resumo?data=${dia}`),
        api(`/api/admin/reservas?data=${dia}&situacao=confirmada`)
      ]);
      $('reportSubtitle').textContent = `Alunos confirmados em ${dataBonita(dia)}, por refeição.`;
      $('reportContent').innerHTML = ['almoco', 'jantar'].map(tipo => {
        const r = refeicoes[tipo];
        const lista = reservas.filter(x => x.tipo_refeicao === tipo);
        return `<div class="report-block">
          <h3>${NOMES_REFEICAO[tipo]} — ${r.confirmados} de ${r.vagas} vagas · ${r.inscritos} inscritos · ${r.espera} em espera</h3>
          ${lista.length ? tabelaHtml(lista) : '<p>Nenhum aluno confirmado.</p>'}
        </div>`;
      }).join('');
      $('reportPanel').hidden = false;
      $('reportPanel').scrollIntoView({ behavior: 'smooth' });
    } catch (err) { toast(err.message, 'erro'); }
  });
  $('closeReport').addEventListener('click', () => { $('reportPanel').hidden = true; });

  // ------------------------------------------------ auxilios
  async function carregarAnos() {
    const { anos } = await api('/api/admin/anos');
    const opcoes = anos.map(a => `<option value="${a}">${a}</option>`).join('');
    const filtroAtual = $('filtroAno').value;
    const auxAtual = $('auxFiltroAno').value;
    $('filtroAno').innerHTML = opcoes;
    $('auxFiltroAno').innerHTML = '<option value="">Todos os anos</option>' + opcoes;
    $('filtroAno').value = filtroAtual || hoje.slice(0, 4);
    $('auxFiltroAno').value = auxAtual || hoje.slice(0, 4);
  }

  async function carregarAuxilios() {
    const q = new URLSearchParams();
    if ($('auxFiltroAno').value) q.set('ano', $('auxFiltroAno').value);
    if ($('auxBusca').value.trim()) q.set('busca', $('auxBusca').value.trim());
    try {
      const { auxilios } = await api('/api/admin/auxilios?' + q);
      $('auxTable').innerHTML = auxilios.length === 0
        ? '<tr><td colspan="5" class="empty-cell">Nenhum auxílio cadastrado.</td></tr>'
        : auxilios.map(a => `<tr>
            <td>${a.ano}</td><td>${esc(a.matricula)}</td><td>${esc(a.nome || '—')}</td>
            <td>${esc(a.tipo)}</td>
            <td><button class="link-danger" data-remover-aux="${a.id}">Remover</button></td></tr>`).join('');
    } catch (err) { toast(err.message, 'erro'); }
  }

  $('auxFiltroAno').addEventListener('change', carregarAuxilios);
  let timerAux;
  $('auxBusca').addEventListener('input', () => { clearTimeout(timerAux); timerAux = setTimeout(carregarAuxilios, 300); });

  $('auxilioForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const itens = $('auxLista').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const [matricula, ...resto] = l.split(/[;,\t]/);
      return { matricula: matricula.trim(), nome: resto.join(' ').trim() || undefined };
    });
    try {
      const r = await api('/api/admin/auxilios', { method: 'POST', body: { ano: Number($('auxAno').value), itens } });
      $('auxMessage').textContent = `${r.total} matrícula(s) cadastrada(s).`;
      $('auxLista').value = '';
      await carregarAnos();
      await Promise.all([carregarAuxilios(), carregarLista(), carregarResumo()]);
    } catch (err) { toast(err.message, 'erro'); }
  });

  $('auxTable').addEventListener('click', async (e) => {
    const id = e.target.dataset.removerAux;
    if (!id || !confirm('Remover este auxílio? O aluno deixa de ter prioridade.')) return;
    try {
      await api(`/api/admin/auxilios/${id}`, { method: 'DELETE' });
      await Promise.all([carregarAuxilios(), carregarLista(), carregarResumo()]);
    } catch (err) { toast(err.message, 'erro'); }
  });

  // ------------------------------------------------ administradores
  async function carregarAdmins() {
    const { administradores } = await api('/api/admin/administradores');
    $('adminTable').innerHTML = administradores.map(a => `<tr>
      <td>${esc(a.matricula)}</td><td>${esc(a.nome || '(ainda não entrou no sistema)')}</td>
      <td>${a.matricula === usuario.matricula ? 'você'
        : `<button class="link-danger" data-remover-admin="${esc(a.matricula)}">Remover</button>`}</td></tr>`).join('');
  }

  $('adminForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/administradores', { method: 'POST', body: { matricula: $('adminMatricula').value.trim() } });
      $('adminMatricula').value = '';
      toast('Administrador adicionado.');
      carregarAdmins();
    } catch (err) { toast(err.message, 'erro'); }
  });

  $('adminTable').addEventListener('click', async (e) => {
    const m = e.target.dataset.removerAdmin;
    if (!m || !confirm(`Remover o acesso administrativo de ${m}?`)) return;
    try {
      await api(`/api/admin/administradores/${encodeURIComponent(m)}`, { method: 'DELETE' });
      carregarAdmins();
    } catch (err) { toast(err.message, 'erro'); }
  });

  // ------------------------------------------------ cancelar lista
  $('resetButton').addEventListener('click', async () => {
    const dia = $('diaSelecionado').value;
    const tipo = $('resetMeal').value;
    if (!confirm(`Cancelar TODAS as reservas ativas de ${NOMES_REFEICAO[tipo]} em ${dataBonita(dia)}?`)) return;
    try {
      const r = await api(`/api/admin/lista?data=${dia}&tipo=${tipo}`, { method: 'DELETE' });
      toast(`${r.canceladas} reserva(s) cancelada(s).`);
      await Promise.all([carregarResumo(), carregarLista()]);
    } catch (err) { toast(err.message, 'erro'); }
  });

  // ------------------------------------------------ inicio
  try {
    await carregarAnos();
    await Promise.all([carregarResumo(), carregarLista(), carregarAuxilios(), carregarAdmins()]);
  } catch (err) { toast(err.message, 'erro'); }
})().catch(() => {});
