// Datas e horas sempre no fuso do campus, a partir de um unico relogio.
const config = require('../config');

const TIPOS = ['almoco', 'jantar'];
const NOMES = { almoco: 'almoço', jantar: 'jantar' };

let fonte = () => new Date();
const agora = () => fonte();

// So para os testes: comeca a contar a partir de outro horario.
function definirRelogio(valor) {
  if (config.producao) throw new Error('O relógio não pode ser alterado em produção.');
  if (!valor) {
    fonte = () => new Date();
    return;
  }
  const ajuste = new Date(valor).getTime() - Date.now();
  fonte = () => new Date(Date.now() + ajuste);
}

function partes(data = agora()) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.fuso,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  return Object.fromEntries(f.formatToParts(data).map(x => [x.type, x.value]));
}

// "2026-11-21"
function hoje(data = agora()) {
  const p = partes(data);
  return `${p.year}-${p.month}-${p.day}`;
}

// "2026-11-21 12:03:05.123" (o que e gravado no banco)
function agoraSql(data = agora()) {
  const p = partes(data);
  const ms = String(data.getMilliseconds()).padStart(3, '0');
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}.${ms}`;
}

// "-03:00", usado na sessao do banco
function deslocamento(data = agora()) {
  const p = partes(data);
  const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const min = Math.round((local - data.getTime()) / 60000);
  const abs = Math.abs(min);
  const dois = n => String(n).padStart(2, '0');
  return `${min < 0 ? '-' : '+'}${dois(Math.floor(abs / 60))}:${dois(abs % 60)}`;
}

function minutosAgora(data = agora()) {
  const p = partes(data);
  return Number(p.hour) * 60 + Number(p.minute);
}

function hhmm(min) {
  const h = String(Math.floor(min / 60)).padStart(2, '0');
  const m = String(min % 60).padStart(2, '0');
  return `${h}:${m}`;
}

// Valida "YYYY-MM-DD" de verdade (rejeita 2026-02-31)
function dataValida(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function somarDias(data, dias) {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

// 0 = domingo ... 6 = sabado
function diaDaSemana(data) {
  return new Date(`${data}T00:00:00Z`).getUTCDay();
}

module.exports = {
  TIPOS, NOMES, agora, definirRelogio, hoje, agoraSql, deslocamento, minutosAgora,
  hhmm, dataValida, somarDias, diaDaSemana
};
