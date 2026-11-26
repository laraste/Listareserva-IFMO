// Registro de presenca. Aceita matricula digitada, leitor de codigo (que age
// como teclado) e, nos navegadores com BarcodeDetector, a camera.
(async function () {
  const {
    api, esc, etiqueta, toast, confirmar, iniciarPagina, avatar, SITUACOES, NOMES_REFEICAO, CATEGORIAS
  } = Reserva;
  await iniciarPagina({ papeis: ['setor', 'cantina'] });
  const $ = (id) => document.getElementById(id);
  const campo = $('codigo');
  const refeicao = $('refeicao');
  let reservas = [];

  // Sugere a refeicao pelo horario.
  const hora = Number(new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', hourCycle: 'h23', timeZone: 'America/Fortaleza'
  }).format(new Date()));
  refeicao.value = hora >= 15 ? 'jantar' : 'almoco';

  function desenharLista() {
    const termo = $('busca').value.trim().toLowerCase();
    const visiveis = reservas.filter(r =>
      !termo || r.nome.toLowerCase().includes(termo) || r.matricula.toLowerCase().includes(termo));
    $('lista').innerHTML = visiveis.length === 0
      ? '<tr><td colspan="4" class="empty-cell">Ninguém para mostrar.</td></tr>'
      : visiveis.map(r => `
        <tr>
          <td>${r.posicao}º</td>
          <td>${esc(r.nome)}<br><span class="muted">${esc(r.matricula)}</span></td>
          <td>${etiqueta(r.situacao, SITUACOES[r.situacao])}
            ${r.categoria ? etiqueta('prio', CATEGORIAS[r.categoria]) : ''}
            ${r.presenca ? etiqueta(r.presenca, r.presenca === 'presente'
              ? `Presente ${r.compareceu_em.slice(11, 16)}` : 'Falta') : ''}</td>
          <td>${r.presenca === 'presente'
            ? `<button type="button" class="link-button danger" data-desfazer="${r.id}">Desfazer</button>`
            : `<button type="button" class="link-button" data-registrar="${esc(r.matricula)}"
                data-nome="${esc(r.nome)}">Registrar</button>`}</td>
        </tr>`).join('');
  }

  async function carregar() {
    const tipo = refeicao.value;
    const d = await api(`/api/cantina/lista?tipo=${tipo}`);
    if (tipo !== refeicao.value) return;
    reservas = d.reservas;
    $('nConfirmados').textContent = reservas.filter(r => r.situacao === 'confirmada').length;
    $('nPresentes').textContent = reservas.filter(r => r.presenca === 'presente').length;
    $('nEspera').textContent = reservas.filter(r => r.situacao === 'espera').length;
    $('situacaoLista').textContent = !d.dia.com_refeicao ? 'Hoje não há esta refeição.'
      : !d.dia.fechada ? `Inscrições até ${d.dia.janela.fim}: a lista ainda não está fechada.`
        : d.dia.presenca_encerrada ? 'Presença encerrada.' : `Lista fechada com ${d.dia.vagas} vagas.`;
    $('encerrar').disabled = !d.dia.fechada || d.dia.presenca_encerrada;
    desenharLista();
  }

  function mostrarResultado(tipo, titulo, reserva, acao) {
    const caixa = document.createElement('section');
    caixa.className = `result ${tipo}`;
    caixa.innerHTML = `
      <div>
        <h2>${esc(titulo)}</h2>
        ${reserva ? `<p><strong>${esc(reserva.nome)}</strong> · ${esc(reserva.matricula)}</p>` : ''}
        ${acao ? `<button type="button" class="button secondary">${esc(acao.rotulo)}</button>` : ''}
      </div>`;
    if (reserva) caixa.prepend(avatar(reserva));
    if (acao) caixa.querySelector('button').addEventListener('click', acao.executar);
    $('resultado').replaceChildren(caixa);
  }

  let enviando = false;
  async function registrar(codigo, forcar = false) {
    if (enviando) return;
    enviando = true;
    try {
      const { reserva } = await api('/api/cantina/presenca', {
        method: 'POST', body: { codigo, tipo: refeicao.value, forcar }
      });
      mostrarResultado('ok', 'Presença registrada', reserva);
    } catch (err) {
      const { codigo: motivo, reserva } = err.dados || {};
      mostrarResultado(motivo ? 'warn' : 'error', err.message, reserva, motivo === 'espera' ? {
        rotulo: 'Liberar mesmo assim',
        executar: async () => {
          const ok = await confirmar('Liberar quem está na espera?',
            'Faça isso apenas se sobrou refeição. A ação fica registrada com o seu nome.', 'Liberar');
          if (ok) await registrar(codigo, true);
        }
      } : undefined);
    } finally {
      enviando = false;
      campo.value = '';
      campo.focus();
      await carregar().catch(() => {});
    }
  }

  $('presencaForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const codigo = campo.value.trim();
    if (codigo) registrar(codigo);
  });

  $('lista').addEventListener('click', async (e) => {
    const { registrar: matricula, desfazer, nome } = e.target.dataset;
    // O leitor de QR registra direto (para a fila andar); o clique na lista pede
    // confirmacao, porque e facil errar de linha.
    if (matricula && await confirmar('Registrar presença?', `${nome} (${matricula})`, 'Registrar presença')) {
      await registrar(matricula);
    }
    if (desfazer && await confirmar('Desfazer esta presença?', 'A reserva volta a ficar sem presença.', 'Desfazer', true)) {
      try {
        await api(`/api/cantina/presenca/${desfazer}`, { method: 'DELETE' });
        $('resultado').replaceChildren();
        await carregar();
      } catch (err) { toast(err.message, 'erro'); }
    }
  });

  $('encerrar').addEventListener('click', async () => {
    const nome = NOMES_REFEICAO[refeicao.value].toLowerCase();
    const ok = await confirmar(`Encerrar a presença do ${nome}?`,
      'Todos os confirmados que não passaram ficam com falta. Faça isso somente no fim do atendimento.',
      'Encerrar e marcar faltas', true);
    if (!ok) return;
    try {
      const r = await api('/api/cantina/encerrar', { method: 'POST', body: { tipo: refeicao.value } });
      toast(`Presença encerrada: ${r.faltas} falta(s).`);
      await carregar();
    } catch (err) { toast(err.message, 'erro'); }
  });

  // ---- camera ----
  const video = $('video');
  const botaoCamera = $('camera');
  let fluxo = null;

  function desligarCamera() {
    fluxo?.getTracks().forEach(t => t.stop());
    fluxo = null;
    video.hidden = true;
    botaoCamera.querySelector('span').textContent = 'Usar câmera';
  }

  if ('BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia) {
    botaoCamera.hidden = false;
    botaoCamera.addEventListener('click', async () => {
      if (fluxo) { desligarCamera(); return; }
      try {
        fluxo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.srcObject = fluxo;
        video.hidden = false;
        await video.play();
        botaoCamera.querySelector('span').textContent = 'Fechar câmera';
      } catch (_) {
        desligarCamera();
        toast('Não foi possível abrir a câmera.', 'erro');
        return;
      }
      const leitor = new BarcodeDetector({ formats: ['qr_code', 'code_128', 'code_39'] });
      let ultimo = '';
      let quando = 0;
      const ler = async () => {
        if (!fluxo) return;
        const [achado] = await leitor.detect(video).catch(() => []);
        // Ignora a mesma leitura repetida por alguns segundos.
        if (achado && (achado.rawValue !== ultimo || Date.now() - quando > 5000)) {
          ultimo = achado.rawValue;
          quando = Date.now();
          await registrar(ultimo);
        }
        setTimeout(ler, 300);
      };
      ler();
    });
  }

  refeicao.addEventListener('change', () => {
    $('resultado').replaceChildren();
    carregar().catch(err => toast(err.message, 'erro'));
  });
  $('busca').addEventListener('input', desenharLista);

  await carregar().catch(err => toast(err.message, 'erro'));
  campo.focus();
  setInterval(() => { if (!document.hidden) carregar().catch(() => {}); }, 20000);
})().catch(() => {});
