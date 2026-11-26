-- Calendario por dia, fechamento da lista, presenca/faltas, historico de
-- eventos, papeis de acesso e auxilios com periodo de validade.

-- ---------------------------------------------
-- Um registro por dia + refeicao (substitui vagas_dia).
-- So existe quando ha ajuste, reserva ou fechamento; sem registro, vale o padrao.
-- ---------------------------------------------
CREATE TABLE refeicoes_dia (
    data_ref DATE NOT NULL,
    tipo_refeicao ENUM('almoco', 'jantar') NOT NULL,
    -- NULL = segue os dias da semana configurados
    funcionamento ENUM('com_refeicao', 'sem_refeicao') NULL,
    -- NULL = usa as vagas padrao
    vagas INT UNSIGNED NULL,
    -- Foto das vagas no fechamento: mudar o padrao nao altera o historico.
    vagas_finais INT UNSIGNED NULL,
    abre_em TIME NULL,
    fecha_em TIME NULL,
    observacao VARCHAR(200) NULL,
    fechada_em DATETIME NULL,
    presenca_encerrada_em DATETIME NULL,
    PRIMARY KEY (data_ref, tipo_refeicao)
) ENGINE=InnoDB;

INSERT INTO refeicoes_dia (data_ref, tipo_refeicao, vagas)
SELECT data_ref, tipo_refeicao, GREATEST(quantidade, 0) FROM vagas_dia;

DROP TABLE vagas_dia;

-- ---------------------------------------------
-- Reservas: resultado final, presenca na cantina e origem.
-- ---------------------------------------------
ALTER TABLE reservas
    ADD COLUMN posicao_final INT UNSIGNED NULL,
    ADD COLUMN situacao_final ENUM('confirmada', 'espera') NULL,
    ADD COLUMN compareceu_em DATETIME NULL,
    ADD COLUMN presenca_por VARCHAR(20) NULL,
    ADD COLUMN falta TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN origem ENUM('aluno', 'setor') NOT NULL DEFAULT 'aluno',
    ADD COLUMN justificativa VARCHAR(255) NULL,
    ADD KEY idx_ranking (status, posicao_final, data_reserva, tipo_refeicao),
    ADD KEY idx_faltas (usuario_id, falta, data_reserva);

-- Historico completo: nada se perde quando alguem cancela e reserva de novo.
CREATE TABLE reserva_eventos (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    reserva_id INT NOT NULL,
    evento VARCHAR(30) NOT NULL,
    por_matricula VARCHAR(20) NULL,
    detalhes VARCHAR(255) NULL,
    criado_em DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    KEY idx_evento_reserva (reserva_id),
    CONSTRAINT fk_evento_reserva
        FOREIGN KEY (reserva_id) REFERENCES reservas(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------
-- Papeis de acesso (alem dos administradores fixos do .env).
-- Por matricula, para cadastrar antes do primeiro login.
-- ---------------------------------------------
CREATE TABLE papeis (
    matricula VARCHAR(20) NOT NULL PRIMARY KEY,
    papel ENUM('admin', 'setor', 'cantina') NOT NULL,
    nome VARCHAR(150) NULL,
    criado_por VARCHAR(20) NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Versao da sessao (logout invalida o token). O e-mail deixa de ser guardado:
-- o sistema nao usa (minimizacao de dados, LGPD).
ALTER TABLE usuarios
    ADD COLUMN sessao_versao INT UNSIGNED NOT NULL DEFAULT 0,
    DROP COLUMN email;

-- ---------------------------------------------
-- Auxilios: periodo de validade e desativacao no lugar de exclusao.
-- ---------------------------------------------
ALTER TABLE auxilios
    ADD COLUMN data_inicio DATE NULL,
    ADD COLUMN data_fim DATE NULL,
    ADD COLUMN desativado_em DATETIME NULL,
    ADD COLUMN desativado_por VARCHAR(20) NULL;

UPDATE auxilios
   SET data_inicio = CONCAT(ano, '-01-01'),
       data_fim = CONCAT(ano, '-12-31');

ALTER TABLE auxilios
    DROP INDEX unique_auxilio,
    DROP INDEX idx_auxilio_ano,
    DROP COLUMN ano,
    MODIFY data_inicio DATE NOT NULL,
    MODIFY data_fim DATE NOT NULL,
    ADD KEY idx_auxilio_matricula (matricula, ativo, data_inicio, data_fim),
    ADD CONSTRAINT chk_auxilio_periodo CHECK (data_fim >= data_inicio);

ALTER TABLE logs_admin ADD COLUMN ip VARCHAR(45) NULL;

-- ---------------------------------------------
-- Regras editaveis pelo painel. faltas_limite = 0 deixa a punicao desligada
-- ate o setor decidir.
-- ---------------------------------------------
INSERT IGNORE INTO configuracao (chave, valor) VALUES
    ('dias_semana', '1,2,3,4,5'),
    ('prazo_cancelamento_almoco', '13:00'),
    ('prazo_cancelamento_jantar', '19:00'),
    ('faltas_limite', '0'),
    ('faltas_janela_dias', '30'),
    ('suspensao_dias', '7');
