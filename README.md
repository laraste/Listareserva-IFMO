# Reserva IFRN — lista de reserva de refeições

Almoço e jantar, com login pelo SUAP, prioridade por auxílio estudantil e painel para o setor de reservas.

## Como rodar
1. Importe `database/schema.sql` no MySQL 8+ / MariaDB 10.2+ (se tiver o banco antigo, `DROP DATABASE lista_reserva;` antes).
2. `cd backend`, copie `.env.example` para `.env` e preencha (principalmente `JWT_SECRET` e `ADMIN_MATRICULAS` com a matrícula SUAP de quem administra).
3. `npm install` e `npm start`, depois abra http://localhost:3000.

## Regras
- Login: matrícula + senha do SUAP, validados pela API do SUAP (`/api/token/pair`). A senha não é guardada.
- Uma reserva por pessoa, refeição e dia (tabela `reservas`, ligada ao usuário).
- Inscrição só dentro da janela (12:00–12:20 almoço, 18:00–18:20 jantar), configurável no `.env`.
- Fila do dia: quem tem auxílio (tabela `auxilios`, por ano) vem primeiro; depois ordem de inscrição. As primeiras N posições (vagas do dia) ficam confirmadas.
- Vagas: padrão + ajuste por data. Cada dia tem lista própria; nada precisa ser "resetado".
- Painel admin: filtros por ano/data/refeição/prioridade/situação/nome, cadastro de auxílios em lote, administradores, exportar Word, log de ações.

## Testes
`cd backend && DB_PORT=3306 npm test` (usa o banco separado `lista_reserva_teste` e um SUAP simulado).
