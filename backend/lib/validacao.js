// Validacao de tudo que chega do navegador.
const { z } = require('zod');
const { TIPOS, dataValida } = require('./datas');
const { ErroApp } = require('./erros');

const texto = (max) => z.string('Texto inválido.').trim().max(max, `Texto longo demais (máximo ${max}).`);
// Campo opcional vindo de formulario ou query string: "" conta como ausente.
const opcional = (schema) => z.preprocess(v => (v === '' || v === null ? undefined : v), schema.optional());

const tipo = z.enum(TIPOS, 'Refeição inválida (almoço ou jantar).');
const data = z.string('Informe a data.').refine(dataValida, 'Data inválida.');
const hora = z.string('Horário inválido.').regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido (use HH:MM).');
const matricula = z.string('Informe a matrícula.').trim()
  .regex(/^[A-Za-z0-9.-]{3,20}$/, 'Matrícula inválida.');
const id = z.coerce.number('Registro inválido.').int('Registro inválido.').positive('Registro inválido.');

const MSG_VAGAS = 'Quantidade de vagas inválida.';
const quantidade = z.number(MSG_VAGAS).int(MSG_VAGAS).min(0, MSG_VAGAS).max(100000, MSG_VAGAS);

const ano = z.coerce.number('Ano inválido.').int('Ano inválido.').min(2000, 'Ano inválido.').max(2100, 'Ano inválido.');
const pagina = z.coerce.number('Página inválida.').int('Página inválida.')
  .min(1, 'Página inválida.').max(100000, 'Página inválida.').default(1);
const justificativa = z.string('Informe a justificativa.').trim()
  .min(3, 'Informe a justificativa.').max(255, 'Justificativa longa demais.');

function validar(schema, valor) {
  const r = schema.safeParse(valor ?? {});
  if (!r.success) throw new ErroApp(400, r.error.issues[0].message);
  return r.data;
}

module.exports = {
  z, validar, texto, opcional, tipo, data, hora, matricula, id, quantidade, ano, pagina, justificativa
};
