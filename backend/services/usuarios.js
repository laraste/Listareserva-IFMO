// Cadastro local (vindo do SUAP), papeis de acesso e quem pode reservar.
const pool = require('../db');
const config = require('../config');
const { agoraSql } = require('../lib/datas');

const PAPEIS = ['admin', 'setor', 'cantina', 'professor'];

async function salvarDoSuap(d) {
  const agora = agoraSql();
  await pool.query(
    `INSERT INTO usuarios (matricula, nome, campus, curso, foto_url, tipo_usuario, data_cadastro, ultimo_login)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       nome = VALUES(nome), campus = VALUES(campus),
       curso = COALESCE(VALUES(curso), curso), foto_url = VALUES(foto_url),
       tipo_usuario = VALUES(tipo_usuario), ultimo_login = VALUES(ultimo_login)`,
    [d.matricula, d.nome, d.campus, d.curso, d.foto_url, d.tipo_usuario, agora, agora]
  );
  const [rows] = await pool.query('SELECT id, sessao_versao FROM usuarios WHERE matricula = ?', [d.matricula]);
  return rows[0];
}

// Administradores do .env sempre mandam; os demais papeis vem do banco.
function papelDe(matricula, papelBanco) {
  return config.adminMatriculas.includes(matricula) ? 'admin' : (papelBanco || null);
}

// Docentes enviam listas de contraturno: pelo papel dado no painel ou pelo
// tipo de vinculo informado pelo SUAP.
function ehProfessor(usuario, papel) {
  if (papel === 'professor') return true;
  const tipo = String(usuario.tipo_usuario || '').toLowerCase();
  return config.tiposProfessor.some(t => tipo.includes(t));
}

// So alunos do campus reservam. Devolve null (pode) ou o motivo.
function motivoSemReserva(usuario) {
  const tipo = String(usuario.tipo_usuario || '').trim().toLowerCase();
  if (!config.tiposAluno.includes(tipo)) return 'Apenas estudantes podem reservar refeições.';
  const campus = String(usuario.campus || '').trim().toUpperCase();
  if (config.campusPermitidos.length && !config.campusPermitidos.includes(campus)) {
    return 'As reservas são só para estudantes deste campus.';
  }
  return null;
}

module.exports = { PAPEIS, salvarDoSuap, papelDe, ehProfessor, motivoSemReserva };
