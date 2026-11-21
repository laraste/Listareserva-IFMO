const config = require('../config');

const TIPOS = ['almoco', 'jantar'];

function partes(data = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.fuso,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const p = Object.fromEntries(f.formatToParts(data).map(x => [x.type, x.value]));
  return p;
}

// "2026-11-21" no fuso do campus
function hoje(data = new Date()) {
  const p = partes(data);
  return `${p.year}-${p.month}-${p.day}`;
}

function minutosAgora(data = new Date()) {
  const p = partes(data);
  return Number(p.hour) * 60 + Number(p.minute);
}

function hhmm(min) {
  const h = String(Math.floor(min / 60)).padStart(2, '0');
  const m = String(min % 60).padStart(2, '0');
  return `${h}:${m}`;
}

// Estado da janela de inscricao: 'antes' | 'aberta' | 'encerrada'
function estadoJanela(tipo, data = new Date()) {
  const j = config.janelas[tipo];
  const agora = minutosAgora(data);
  let estado = 'aberta';
  if (agora < j.inicio) estado = 'antes';
  else if (agora >= j.fim) estado = 'encerrada';
  return {
    inicio: hhmm(j.inicio),
    fim: hhmm(j.fim),
    estado,
    // quando a validacao esta desligada (testes) a janela fica sempre aberta
    aberta: config.validarJanela ? estado === 'aberta' : true
  };
}

// Valida "YYYY-MM-DD" de verdade (rejeita 2026-02-31)
function dataValida(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function anoValido(a) {
  const n = Number(a);
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : null;
}

module.exports = { TIPOS, hoje, estadoJanela, dataValida, anoValido };
