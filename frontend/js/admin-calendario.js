// Painel: calendario e regras gerais.
(function () {
  const {
    api, esc, etiqueta, toast, perguntar, confirmar, dataBonita, hojeIso, NOMES_REFEICAO, CATEGORIAS
  } = Reserva;
  const $ = (id) => document.getElementById(id);
  const { tentar } = Painel;
  const SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const diaSemana = (iso) => SEMANA[new Date(`${iso}T12:00:00Z`).getUTCDay()];

  // Janela de ajuste de uma refeicao em um dia. Devolve true se salvou.
  Painel.ajustarDia = async function (dia) {
    const r = await perguntar({
      titulo: `${NOMES_REFEICAO[dia.tipo]} — ${dataBonita(dia.data)}`,
      texto: 'Deixe um campo vazio para usar o padrão.',
      campos: [
        { nome: 'funcionamento', rotulo: 'Funcionamento', valor: dia.funcionamento || '', opcoes: [
          ['', 'Padrão do dia da semana'], ['com_refeicao', 'Há refeição'], ['sem_refeicao', 'Sem refeição (feriado, recesso…)']] },
        { nome: 'vagas', rotulo: `Vagas (hoje valendo ${dia.vagas})`, tipo: 'number', minimo: 0, valor: dia.vagas_ajustada ? dia.vagas : '' },
        { nome: 'abre_em', rotulo: 'Inscrições abrem', tipo: 'time', valor: dia.janela_ajustada ? dia.janela.inicio : '' },
        { nome: 'fecha_em', rotulo: 'Inscrições encerram', tipo: 'time', valor: dia.janela_ajustada ? dia.janela.fim : '' },
        { nome: 'observacao', rotulo: 'Observação (aparece para os alunos)', valor: dia.observacao || '', maximo: 200 },
        { nome: 'ate', rotulo: 'Repetir até (opcional)', tipo: 'date', minimo: dia.data }
      ],
      confirmar: 'Salvar'
    });
    if (!r) return false;

    if (r.funcionamento === 'sem_refeicao' && dia.com_refeicao) {
      const ok = await confirmar('Marcar sem refeição?', 'As reservas ativas do período serão canceladas.',
        'Marcar sem refeição', true);
      if (!ok) return false;
    }

    // So envia o que foi alterado.
    const refeicao = { tipo: dia.tipo };
    const mudou = (campo, antes) => { if (r[campo] !== String(antes)) refeicao[campo] = r[campo] || null; };
    mudou('funcionamento', dia.funcionamento || '');
    mudou('abre_em', dia.janela_ajustada ? dia.janela.inicio : '');
    mudou('fecha_em', dia.janela_ajustada ? dia.janela.fim : '');
    if (r.vagas !== String(dia.vagas_ajustada ? dia.vagas : '')) {
      refeicao.vagas = r.vagas === '' ? null : Number(r.vagas);
    }
    // Ao repetir por um periodo, aplica tambem os valores ja preenchidos.
    if (r.ate) {
      refeicao.funcionamento = r.funcionamento || null;
      refeicao.vagas = r.vagas === '' ? null : Number(r.vagas);
      refeicao.abre_em = r.abre_em || null;
      refeicao.fecha_em = r.fecha_em || null;
    }
    const corpo = { data: dia.data, refeicoes: [refeicao] };
    if (r.ate) corpo.ate = r.ate;
    if (r.ate || r.observacao !== (dia.observacao || '')) corpo.observacao = r.observacao || null;

    const resposta = await api('/api/admin/dias', { method: 'PUT', body: corpo });
    toast(resposta.canceladas ? `Salvo. ${resposta.canceladas} reserva(s) cancelada(s).` : 'Calendário salvo.');
    return true;
  };

  let dias = [];
  async function carregarCalendario() {
    const campo = $('calInicio');
    if (!campo.value) campo.value = hojeIso();
    ({ dias } = await api(`/api/admin/calendario?de=${campo.value}`));
    const hoje = hojeIso();
    $('tabelaCalendario').innerHTML = dias.map((d, i) => `
      <tr>
        <td class="nowrap">${dataBonita(d.data)} <span class="muted">${diaSemana(d.data)}</span></td>
        <td>${NOMES_REFEICAO[d.tipo]}</td>
        <td>${d.com_refeicao ? etiqueta('confirmada', 'Com refeição') : etiqueta('', 'Sem refeição')}</td>
        <td>${d.com_refeicao ? `${d.vagas}${d.vagas_ajustada ? ' (ajustado)' : ''}` : '—'}</td>
        <td class="nowrap">${d.com_refeicao ? `${d.janela.inicio} às ${d.janela.fim}` : '—'}</td>
        <td>${esc(d.observacao || '')}</td>
        <td>${d.data >= hoje ? `<button type="button" class="link-button" data-dia="${i}">Ajustar</button>` : ''}</td>
      </tr>`).join('');
  }

  $('calInicio').addEventListener('change', () => tentar(carregarCalendario));
  $('tabelaCalendario').addEventListener('click', (e) => {
    const i = e.target.dataset.dia;
    if (i === undefined) return;
    tentar(async () => {
      if (await Painel.ajustarDia(dias[i])) await carregarCalendario();
    });
  });

  // ------------------------------------------------ regras
  const form = $('regrasForm');
  $('diasSemana').innerHTML = SEMANA.map((nome, i) =>
    `<label class="check"><input type="checkbox" name="dia" value="${i}"> ${nome}</label>`).join('');

  async function carregarRegras() {
    const { regras } = await api('/api/admin/regras');
    for (const t of ['almoco', 'jantar']) {
      form[`vagas_${t}`].value = regras.vagas_padrao[t];
      form[`prazo_${t}`].value = regras.prazo_cancelamento[t];
    }
    for (const c of ['faltas_limite', 'faltas_janela_dias', 'suspensao_dias']) form[c].value = regras[c];
    for (const c of Object.keys(CATEGORIAS)) form[`nivel_${c}`].value = regras.niveis[c];
    form.contraturno_automatico.checked = regras.contraturno_automatico;
    form.querySelectorAll('[name="dia"]').forEach(c => {
      c.checked = regras.dias_semana.includes(Number(c.value));
    });
    const lista = $('cancelarListaForm').data;
    lista.min = hojeIso();
    if (!lista.value) lista.value = hojeIso();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    tentar(async () => {
      const ok = await confirmar('Salvar as regras?',
        'Elas valem para as listas ainda abertas e para os próximos dias. Listas já encerradas não mudam.', 'Salvar regras');
      if (!ok) return;
      const porRefeicao = (prefixo, ler) => ({
        almoco: ler(form[`${prefixo}_almoco`].value), jantar: ler(form[`${prefixo}_jantar`].value)
      });
      await api('/api/admin/regras', { method: 'PUT', body: {
        vagas_padrao: porRefeicao('vagas', Number),
        prazo_cancelamento: porRefeicao('prazo', String),
        dias_semana: [...form.querySelectorAll('[name="dia"]:checked')].map(c => Number(c.value)),
        faltas_limite: Number(form.faltas_limite.value),
        faltas_janela_dias: Number(form.faltas_janela_dias.value),
        suspensao_dias: Number(form.suspensao_dias.value),
        niveis: Object.fromEntries(Object.keys(CATEGORIAS).map(c => [c, Number(form[`nivel_${c}`].value)])),
        contraturno_automatico: form.contraturno_automatico.checked
      } });
      toast('Regras salvas.');
    });
  });

  $('cancelarListaForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const { data, tipo } = Object.fromEntries(new FormData(e.target));
    tentar(async () => {
      const ok = await confirmar('Cancelar a lista inteira?',
        `Todas as reservas ativas do ${NOMES_REFEICAO[tipo].toLowerCase()} de ${dataBonita(data)} serão canceladas.`,
        'Cancelar lista', true);
      if (!ok) return;
      const r = await api(`/api/admin/lista?${new URLSearchParams({ data, tipo })}`, { method: 'DELETE' });
      toast(`${r.canceladas} reserva(s) cancelada(s).`);
    });
  });

  Painel.aba('calendario', carregarCalendario);
  Painel.aba('regras', carregarRegras);
})();
