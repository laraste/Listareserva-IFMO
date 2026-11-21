-- =============================================
-- Banco de Dados: Lista de Reserva IFRN (v2)
-- Requer MySQL 8+ ou MariaDB 10.2+ (usa funcoes de janela).
--
-- ATENCAO: esta versao reestrutura o banco. Se voce ja tem o banco
-- "lista_reserva" da versao anterior (so com dados de teste), apague-o antes:
--     DROP DATABASE lista_reserva;
-- =============================================

CREATE DATABASE IF NOT EXISTS lista_reserva
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE lista_reserva;

-- ---------------------------------------------
-- Usuarios: preenchida automaticamente no login pelo SUAP.
-- A senha NUNCA e guardada aqui (nem em lugar nenhum).
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS usuarios (
    id INT AUTO_INCREMENT PRIMARY KEY,
    matricula VARCHAR(20) NOT NULL,
    nome VARCHAR(150) NOT NULL,
    email VARCHAR(150) NULL,
    campus VARCHAR(80) NULL,
    curso VARCHAR(200) NULL,
    foto_url VARCHAR(500) NULL,
    tipo_usuario VARCHAR(40) NULL,
    data_cadastro DATETIME DEFAULT CURRENT_TIMESTAMP,
    ultimo_login DATETIME NULL,
    UNIQUE KEY unique_matricula (matricula)
) ENGINE=InnoDB;

-- ---------------------------------------------
-- Administradores (setor de reservas): identificados pela matricula SUAP.
-- Eles entram pelo mesmo login do SUAP; quem esta nesta tabela ve o painel.
-- O primeiro administrador vem da variavel ADMIN_MATRICULAS do .env.
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS administradores (
    matricula VARCHAR(20) NOT NULL PRIMARY KEY,
    criado_por VARCHAR(20) NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ---------------------------------------------
-- Auxilio estudantil: quem tem direito a prioridade, por ano.
-- Guardado por matricula para o setor poder cadastrar a lista antes
-- do aluno fazer o primeiro login.
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS auxilios (
    id INT AUTO_INCREMENT PRIMARY KEY,
    matricula VARCHAR(20) NOT NULL,
    nome VARCHAR(150) NULL,
    ano SMALLINT NOT NULL,
    tipo VARCHAR(80) NOT NULL DEFAULT 'Auxilio alimentacao',
    observacao VARCHAR(255) NULL,
    ativo TINYINT(1) NOT NULL DEFAULT 1,
    criado_por VARCHAR(20) NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_auxilio (matricula, ano),
    KEY idx_auxilio_ano (ano)
) ENGINE=InnoDB;

-- ---------------------------------------------
-- Reservas: uma linha por usuario + refeicao + dia.
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS reservas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT NOT NULL,
    tipo_refeicao ENUM('almoco', 'jantar') NOT NULL,
    data_reserva DATE NOT NULL,
    -- Foto da prioridade no momento da reserva (validada pelo servidor
    -- a partir da tabela auxilios, nunca informada pelo aluno).
    prioridade TINYINT(1) NOT NULL DEFAULT 0,
    status ENUM('ativa', 'cancelada') NOT NULL DEFAULT 'ativa',
    criada_em DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    cancelada_em DATETIME NULL,
    cancelada_por VARCHAR(20) NULL,
    UNIQUE KEY unique_reserva (usuario_id, tipo_refeicao, data_reserva),
    KEY idx_fila (data_reserva, tipo_refeicao, status),
    CONSTRAINT fk_reservas_usuario
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------
-- Vagas: valor padrao + ajuste para um dia especifico.
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS configuracao (
    chave VARCHAR(50) NOT NULL PRIMARY KEY,
    valor VARCHAR(100) NOT NULL
) ENGINE=InnoDB;

INSERT INTO configuracao (chave, valor) VALUES
    ('vagas_padrao_almoco', '0'),
    ('vagas_padrao_jantar', '0')
ON DUPLICATE KEY UPDATE chave = chave;

CREATE TABLE IF NOT EXISTS vagas_dia (
    data_ref DATE NOT NULL,
    tipo_refeicao ENUM('almoco', 'jantar') NOT NULL,
    quantidade INT NOT NULL,
    PRIMARY KEY (data_ref, tipo_refeicao)
) ENGINE=InnoDB;

-- ---------------------------------------------
-- Registro das acoes administrativas (quem fez o que e quando).
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS logs_admin (
    id INT AUTO_INCREMENT PRIMARY KEY,
    admin_matricula VARCHAR(20) NOT NULL,
    acao VARCHAR(60) NOT NULL,
    detalhes VARCHAR(500) NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    KEY idx_log_data (criado_em)
) ENGINE=InnoDB;
