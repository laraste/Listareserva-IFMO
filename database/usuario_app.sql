-- Usuario do banco usado pelo site, com o minimo de permissoes.
-- Rode como root e TROQUE a senha. Depois, no .env:
--   DB_USER=reserva_app  /  DB_PASSWORD=<a senha>
--   DB_ADMIN_USER=root   /  DB_ADMIN_PASSWORD=<senha do root>  (so para "npm run migrar")
CREATE USER IF NOT EXISTS 'reserva_app'@'localhost' IDENTIFIED BY 'TROQUE_ESTA_SENHA';
GRANT SELECT, INSERT, UPDATE, DELETE ON lista_reserva.* TO 'reserva_app'@'localhost';

-- Usuario somente leitura para o backup (opcional).
CREATE USER IF NOT EXISTS 'reserva_backup'@'localhost' IDENTIFIED BY 'TROQUE_ESTA_SENHA';
GRANT SELECT, LOCK TABLES, SHOW VIEW, TRIGGER ON lista_reserva.* TO 'reserva_backup'@'localhost';

FLUSH PRIVILEGES;
