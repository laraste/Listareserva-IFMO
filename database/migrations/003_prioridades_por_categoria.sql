-- Prioridades por categoria (substitui a tabela de auxilios).
RENAME TABLE auxilios TO prioridades;

ALTER TABLE prioridades
    ADD COLUMN categoria ENUM('auxilio_alimentacao', 'bolsista', 'gremista', 'contraturno')
        NOT NULL DEFAULT 'auxilio_alimentacao' AFTER nome,
    -- NULL = vale para almoco e jantar
    ADD COLUMN refeicao ENUM('almoco', 'jantar') NULL AFTER categoria,
    -- NULL = todos os dias; senao "1,3" (0 = domingo ... 6 = sabado)
    ADD COLUMN dias_semana VARCHAR(20) NULL AFTER refeicao,
    -- importacao = lista do setor; professor = lista de docente;
    -- suap = detectada no horario de aulas ao entrar
    ADD COLUMN origem ENUM('importacao', 'professor', 'suap') NOT NULL DEFAULT 'importacao' AFTER dias_semana;

-- O antigo texto livre "tipo" vira observacao quando dizia algo diferente.
UPDATE prioridades
   SET observacao = NULLIF(LEFT(CONCAT_WS(' - ', NULLIF(tipo, 'Auxilio alimentacao'), observacao), 255), '');

ALTER TABLE prioridades
    DROP COLUMN tipo,
    DROP INDEX idx_auxilio_matricula,
    ADD KEY idx_prioridade_matricula (matricula, ativo, data_inicio, data_fim),
    ADD KEY idx_prioridade_categoria (categoria, ativo),
    ADD KEY idx_prioridade_autor (criado_por, origem, ativo);

-- Motivo da prioridade gravado junto com a reserva.
ALTER TABLE reservas ADD COLUMN prioridade_categoria VARCHAR(30) NULL AFTER prioridade;
UPDATE reservas SET prioridade_categoria = 'auxilio_alimentacao' WHERE prioridade > 0;

ALTER TABLE papeis MODIFY papel ENUM('admin', 'setor', 'cantina', 'professor') NOT NULL;

-- Nivel de cada categoria: maior vem primeiro; iguais seguem a ordem de
-- inscricao; 0 desliga a categoria.
INSERT IGNORE INTO configuracao (chave, valor) VALUES
    ('nivel_auxilio_alimentacao', '1'),
    ('nivel_bolsista', '1'),
    ('nivel_gremista', '1'),
    ('nivel_contraturno', '1'),
    ('contraturno_automatico', '1');
