# Implantação em um servidor

Para rodar no seu computador, veja o [README](../README.md#-instalação). Este guia é para publicar o sistema para a escola.

## 1. Pendências que dependem do campus

- [ ] **Cadastrar a aplicação no SUAP** (passo 2 da instalação no README) com a URL de retorno `https://SEU-DOMINIO/api/auth/suap/callback`. De preferência em uma conta institucional, para não depender de uma pessoa.
- [ ] **Testar com o SUAP real:** entre com uma conta de estudante, uma de docente e uma de servidor. Na tela **Perfil**, confira campus, curso e dias de contraturno; na tela **Reservar**, confira se quem deve consegue reservar. Se os valores forem diferentes, ajuste `CAMPUS_PERMITIDOS`, `TIPOS_ALUNO` e `TIPOS_PROFESSOR`.
- [ ] **Definir as regras** com o Serviço Social (tabela *Decisões* do README).
- [ ] **Revisar o aviso de privacidade** (`frontend/privacidade.html`), preencher o contato e confirmar o prazo de guarda (`RETENCAO_MESES`).
- [ ] **Definir os acessos:** quem é administração, setor e cantina.
- [ ] **Equipamento da cantina:** um leitor USB de QR (funciona como teclado) ou um celular Android com Chrome (usa a câmera). Sem eles, digita-se a matrícula.
- [ ] **Plano B** para queda de internet: imprimir a lista de confirmados depois que as inscrições fecham.

## 2. Servidor (Linux)

1. Instale Node.js 20+, MariaDB ou MySQL, e nginx.
2. Copie o projeto para `/opt/reserva` e crie um usuário do sistema sem login: `sudo useradd -r reserva`.
3. Em `/opt/reserva/backend`: `npm ci --omit=dev`.
4. Edite `database/usuario_app.sql` (troque as senhas) e rode-o como root do banco.
5. Crie `backend/.env`:

   ```
   NODE_ENV=production
   TRUST_PROXY=1
   JWT_SECRET=<texto aleatório de 32+ caracteres>
   ADMIN_MATRICULAS=<matrículas>
   DB_HOST=localhost
   DB_NAME=lista_reserva
   DB_USER=reserva_app
   DB_PASSWORD=<senha>
   DB_ADMIN_USER=root
   DB_ADMIN_PASSWORD=<senha>
   SUAP_CLIENT_ID=<id>
   SUAP_CLIENT_SECRET=<segredo>
   SUAP_REDIRECT_URI=https://SEU-DOMINIO/api/auth/suap/callback
   ```

   Proteja o arquivo: `sudo chown reserva .env && sudo chmod 600 .env`.
6. `npm run migrar`.
7. Serviço: copie `deploy/reserva.service` para `/etc/systemd/system/` e rode `sudo systemctl enable --now reserva`.
8. HTTPS: ajuste `deploy/nginx.conf`, ative-o e emita o certificado (por exemplo, com `certbot --nginx`). **HTTPS é obrigatório:** sem ele o login e a câmera não funcionam em produção.
9. Verifique `https://SEU-DOMINIO/api/saude` (deve responder `{"ok":true}`) e monitore esse endereço.

Use **uma única instância** do Node: o limite de ações repetidas fica em memória.

## 3. Backup e manutenção

Agende no `crontab` do usuário `reserva`:

```
30 20 * * *  cd /opt/reserva/backend && npm run backup
0  3 1 * *   cd /opt/reserva/backend && npm run retencao -- --aplicar
```

- Crie antes a pasta de `BACKUP_DIR`, com permissão para o usuário `reserva`, e copie os backups para outra máquina.
- **Teste a restauração** antes de começar e de tempos em tempos:
  `gunzip -c arquivo.sql.gz | mysql -u root -p banco_de_teste`
- Para atualizar o sistema: backup, atualize o código, `npm ci --omit=dev`, `npm run migrar`, `sudo systemctl restart reserva`.
- De tempos em tempos: `npm audit`.

## 4. Piloto

1. Use com **uma turma** por uma a duas semanas, em paralelo com o processo atual.
2. Faça pelo menos um dia completo: inscrição, fechamento, cancelamento, cantina e relatório.
3. Confira as prioridades de alguns estudantes junto com o Serviço Social.
4. Teste no Wi-Fi do campus, no horário de pico.
5. Recolha as dúvidas de alunos, docentes, setor e cantina antes de liberar para todos.
