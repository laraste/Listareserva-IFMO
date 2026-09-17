-- =============================================
-- Banco de Dados: Lista de Reserva IFRN
-- Compatível com MySQL 8+ / MariaDB 10+ (XAMPP)
-- =============================================

CREATE DATABASE IF NOT EXISTS lista_reserva
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE lista_reserva;

-- Tabela de estudantes cadastrados na reserva
CREATE TABLE IF NOT EXISTS usuarios (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(100) NOT NULL,
    matricula VARCHAR(20) NOT NULL,
    prioridade ENUM('sim', 'nao') DEFAULT 'nao',
    data_cadastro DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_matricula (matricula)
) ENGINE=InnoDB;

-- Tabela de administradores do sistema
CREATE TABLE IF NOT EXISTS administradores (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(100) NOT NULL,
    senha VARCHAR(255) NOT NULL,
    UNIQUE KEY unique_email (email)
) ENGINE=InnoDB;

-- Tabela de configuração (quantidade de refeições)
CREATE TABLE IF NOT EXISTS configuracao (
    id INT PRIMARY KEY DEFAULT 1,
    refeicoes_disponiveis INT DEFAULT 0
) ENGINE=InnoDB;

-- Inserir configuração padrão
INSERT INTO configuracao (id, refeicoes_disponiveis)
VALUES (1, 0)
ON DUPLICATE KEY UPDATE refeicoes_disponiveis = refeicoes_disponiveis;

-- Inserir admin padrão (email / senha)
INSERT INTO administradores (email, senha)
VALUES ('alimentacaoifmo@gmail.com', 'admin123')
ON DUPLICATE KEY UPDATE email = email;
