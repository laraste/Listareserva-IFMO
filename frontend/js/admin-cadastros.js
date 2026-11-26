// Painel: prioridades, acessos e registro de acoes.
(function () {
  const {
    api, esc, etiqueta, toast, confirmar, paginador, dataBonita, hojeIso, nomesDosDias,
    PAPEIS, CATEGORIAS, NOMES_REFEICAO
  } = Reserva;
  const $ = (id) => document.getElementById(id);
  const { tentar } = Painel;
  const ORIGENS = { importacao: 'Lista do setor', professor: 'Docente', suap: 'Horário do SUAP' };

  // ------------------------------------------------ prioridades
  const form = $('prioridadeForm');
  let paginaAtual = 1;

  function quando(p) {
    const partes = [`${dataBonita(p.data_inicio)} a ${dataBonita(p.data_fim)}`];
    if (p.refeicao) partes.push(NOMES_REFEICAO[p.refeicao]);
    if (p.dias_semana) partes.push(nomesDosDias(p.dias_semana));
    return partes.join(' · ');
  }

  async function carregarPrioridades(pagina = paginaAtual) {
    paginaAtual = pagina;
    if (!form.data_inicio.value) {
      // Sugere o semestre atual.
      const [ano, mes] = hojeIso().split('-');
      form.data_inicio.value = mes <= '07' ? `${ano}-01-01` : `${ano}-08-01`;
      form.data_fim.value = mes <= '07' ? `${ano}-07-31` : `${ano}-12-31`;
    }
    const q = new URLSearchParams({ pagina });
    if ($('prioBusca').value.trim()) q.set('busca', $('prioBusca').value.trim());
    if ($('prioCategoria').value) q.set('categoria', $('prioCategoria').value);
    if ($('prioOrigem').value) q.set('origem', $('prioOrigem').value);
    if ($('prioInativos').checked) q.set('inativos', 'sim');
    const d = await api(`/api/admin/prioridades?${q}`);
    $('tabelaPrioridades').innerHTML = d.prioridades.length === 0
      ? '<tr><td colspan="5" class="empty-cell">Ninguém com prioridade nesses filtros.</td></tr>'
      : d.prioridades.map(p => `<tr>
          <td>${esc(p.nome || '(ainda não entrou no sistema)')}<br><span class="muted">${esc(p.matricula)}</span></td>
          <td>${etiqueta('prio', CATEGORIAS[p.categoria])}</td>
          <td>${esc(quando(p))}${p.observacao ? `<br><span class="muted">${esc(p.observacao)}</span>` : ''}</td>
          <td>${ORIGENS[p.origem]}${p.origem !== 'suap' && p.autor ? `<br><span class="muted">${esc(p.autor)}</span>` : ''}</td>
          <td>${p.ativo
            ? `<button type="button" class="link-button danger" data-prio="${p.id}">Desativar</button>`
            : etiqueta('', 'Desativado')}</td></tr>`).join('');
    paginador($('paginasPrioridades'), d, (p) => tentar(() => carregarPrioridades(p)));
  }

  // Le o arquivo escolhido para a caixa de texto (planilhas antigas usam outro
  // alfabeto, entao tenta UTF-8 e depois Windows-1252).
  $('prioridadeArquivo').addEventListener('change', (e) => tentar(async () => {
    const arquivo = e.target.files[0];
    if (!arquivo) return;
    if (arquivo.size > 250000) throw new Error('Arquivo grande demais (máximo 250 KB).');
    const bytes = await arquivo.arrayBuffer();
    let texto;
    try { texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (_) { texto = new TextDecoder('windows-1252').decode(bytes); }
    form.texto.value = texto;
    toast('Arquivo carregado. Confira e salve.');
  }));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    tentar(async () => {
      const dados = Object.fromEntries(new FormData(form));
      dados.completa = form.completa.checked;
      // Primeiro confere o que vai acontecer; so grava depois da confirmacao.
      const previa = await api('/api/admin/prioridades', { method: 'POST', body: { ...dados, simular: true } });
      const resumo = [
        `${previa.total} matrícula(s) encontrada(s) para ${CATEGORIAS[dados.categoria]}.`,
        previa.ja_cadastradas ? `${previa.ja_cadastradas} já estava(m) cadastrada(s) e será(ão) atualizada(s).` : '',
        dados.completa ? `${previa.removidas} estudante(s) fora da lista perderá(ão) esta prioridade.` : '',
        previa.ignoradas ? `${previa.ignoradas} linha(s) sem matrícula foi(ram) ignorada(s).` : ''
      ].filter(Boolean).join(' ');
      if (!await confirmar('Salvar esta lista?', resumo, 'Salvar lista', previa.removidas > 0)) return;
      const r = await api('/api/admin/prioridades', { method: 'POST', body: dados });
      toast(`Lista salva: ${r.total} matrícula(s).`);
      form.texto.value = '';
      form.completa.checked = false;
      $('prioridadeArquivo').value = '';
      await carregarPrioridades(1);
    });
  });

  let espera;
  $('prioBusca').addEventListener('input', () => {
    clearTimeout(espera);
    espera = setTimeout(() => tentar(() => carregarPrioridades(1)), 300);
  });
  ['prioCategoria', 'prioOrigem', 'prioInativos'].forEach(id =>
    $(id).addEventListener('change', () => tentar(() => carregarPrioridades(1))));

  $('tabelaPrioridades').addEventListener('click', (e) => {
    const id = e.target.dataset.prio;
    if (!id) return;
    tentar(async () => {
      const ok = await confirmar('Desativar esta prioridade?',
        'Vale para as listas ainda abertas. O registro fica no histórico. Se veio do horário do SUAP, volta na próxima entrada do estudante.',
        'Desativar', true);
      if (!ok) return;
      await api(`/api/admin/prioridades/${id}`, { method: 'DELETE' });
      toast('Prioridade desativada.');
      await carregarPrioridades();
    });
  });

  // ------------------------------------------------ acessos
  async function carregarPapeis() {
    const souAdmin = Painel.usuario.papel === 'admin';
    $('novoAcesso').hidden = !souAdmin;
    const { papeis } = await api('/api/admin/papeis');
    $('tabelaPapeis').innerHTML = papeis.length === 0
      ? '<tr><td colspan="4" class="empty-cell">Ninguém cadastrado.</td></tr>'
      : papeis.map(p => `<tr>
          <td>${esc(p.matricula)}${p.matricula === Painel.usuario.matricula ? ' (você)' : ''}</td>
          <td>${esc(p.nome || '(ainda não entrou no sistema)')}</td>
          <td>${PAPEIS[p.papel]}</td>
          <td>${p.fixo ? '<span class="muted">Definido no servidor</span>'
            : souAdmin && p.matricula !== Painel.usuario.matricula
              ? `<button type="button" class="link-button danger" data-papel="${esc(p.matricula)}">Remover</button>` : ''}</td>
        </tr>`).join('');
  }

  $('papelForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const alvo = e.target;
    tentar(async () => {
      const { matricula, ...dados } = Object.fromEntries(new FormData(alvo));
      const ok = await confirmar('Salvar este acesso?',
        `A matrícula ${matricula.trim()} passará a ter o acesso "${PAPEIS[dados.papel]}".`, 'Salvar acesso');
      if (!ok) return;
      await api(`/api/admin/papeis/${encodeURIComponent(matricula.trim())}`, { method: 'PUT', body: dados });
      toast('Acesso salvo.');
      alvo.reset();
      await carregarPapeis();
    });
  });

  $('tabelaPapeis').addEventListener('click', (e) => {
    const matricula = e.target.dataset.papel;
    if (!matricula) return;
    tentar(async () => {
      if (!await confirmar(`Remover o acesso de ${matricula}?`, '', 'Remover', true)) return;
      await api(`/api/admin/papeis/${encodeURIComponent(matricula)}`, { method: 'DELETE' });
      toast('Acesso removido.');
      await carregarPapeis();
    });
  });

  // ------------------------------------------------ registro
  async function carregarLogs(pagina = 1) {
    const d = await api(`/api/admin/logs?pagina=${pagina}`);
    $('tabelaLogs').innerHTML = d.logs.length === 0
      ? '<tr><td colspan="4" class="empty-cell">Nenhuma ação registrada.</td></tr>'
      : d.logs.map(l => `<tr>
          <td class="nowrap">${dataBonita(l.criado_em)} ${l.criado_em.slice(11, 16)}</td>
          <td>${esc(l.nome || l.admin_matricula)}</td>
          <td>${esc(l.acao.replace(/_/g, ' '))}</td>
          <td>${esc(l.detalhes || '')}</td></tr>`).join('');
    paginador($('paginasLogs'), d, (p) => tentar(() => carregarLogs(p)));
  }

  Painel.aba('prioridades', () => carregarPrioridades(1));
  Painel.aba('acessos', carregarPapeis);
  Painel.aba('registro', () => carregarLogs(1));
})();
