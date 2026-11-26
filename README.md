# 🍽️ Reserva IFRN — lista de reserva de refeições

Sistema web para organizar a **lista de reserva do almoço e do jantar** do IFRN – Campus Mossoró: o estudante entra com a conta do SUAP, reserva pelo celular, a fila respeita as prioridades do campus e a cantina confirma quem comeu.

![Tela de entrada](docs/imagens/login.png)

> **Situação do projeto:** funcionando e testado com um SUAP simulado. **Falta testar com o SUAP real** do IFRN e fazer um piloto antes do uso oficial. Veja [Limitações e próximos passos](#-limitações-e-próximos-passos).
>
> As imagens deste documento usam **nomes e matrículas fictícios**.

## Sumário

1. [O problema e a solução](#-o-problema-e-a-solução)
2. [Quem usa o sistema](#-quem-usa-o-sistema)
3. [Prioridades na fila](#-prioridades-na-fila)
4. [Como funciona a lista](#-como-funciona-a-lista)
5. [Passo a passo: estudante](#-passo-a-passo-estudante)
6. [Passo a passo: docente](#-passo-a-passo-docente)
7. [Passo a passo: Serviço Social](#-passo-a-passo-serviço-social)
8. [Passo a passo: cantina](#-passo-a-passo-cantina)
9. [Passo a passo: administração](#-passo-a-passo-administração)
10. [Segurança e proteção de dados](#-segurança-e-proteção-de-dados)
11. [O que foi melhorado](#-o-que-foi-melhorado)
12. [Como o sistema foi construído](#-como-o-sistema-foi-construído)
13. [Instalação](#-instalação)
14. [Testes](#-testes)
15. [Problemas comuns](#-problemas-comuns)
16. [Limitações e próximos passos](#-limitações-e-próximos-passos)
17. [Decisões para o Serviço Social](#-decisões-para-o-serviço-social)
18. [Roteiro de apresentação](#-roteiro-de-apresentação)

---

## 💡 O problema e a solução

As refeições têm **vagas limitadas** e algumas pessoas precisam ter preferência. Controlar isso manualmente dá trabalho, gera fila e dúvidas sobre quem tem direito.

| Necessidade | Como o sistema resolve |
|---|---|
| Saber quem está se inscrevendo | Entrada somente pela conta institucional do SUAP |
| Evitar inscrição repetida ou em nome de outra pessoa | Uma reserva por pessoa, refeição e dia, sempre no nome de quem entrou |
| Respeitar as prioridades | Fila ordenada automaticamente por prioridade e ordem de inscrição |
| Não digitar prioridade pessoa por pessoa | Contraturno lido do SUAP; demais categorias por envio de lista; docentes enviam as próprias listas |
| Saber quem realmente comeu | Presença na cantina por QR ou matrícula, com registro de faltas |
| Aproveitar vagas de quem desiste | Cancelamento promove a próxima pessoa da espera |
| Prestar contas | Relatórios, planilha, impressão e registro de todas as ações |

## 👥 Quem usa o sistema

| Perfil | Como recebe o acesso | O que pode fazer |
|---|---|---|
| **Estudante** | Automático, ao entrar pelo SUAP (do campus) | Reservar, cancelar, ver posição, QR e histórico |
| **Docente** | Automático quando o SUAP informa vínculo de docente, ou dado no painel | Enviar e remover as próprias listas de contraturno |
| **Cantina** | Dado no painel | Registrar presença e encerrar o atendimento |
| **Serviço Social / Setor** | Dado no painel | Tudo da cantina, mais prioridades, calendário, regras, listas, relatórios e registro de ações |
| **Administração** | Definida no servidor (`ADMIN_MATRICULAS`) ou por outro administrador | Tudo, inclusive definir quem tem acesso |

## ⭐ Prioridades na fila

### As quatro categorias do campus

| Categoria | Como o sistema fica sabendo | Quem trabalha | Quando |
|---|---|---|---|
| **Aula no contraturno** (horário regular) | **Automático:** lê o horário de aulas no SUAP quando o estudante entra | Ninguém | A cada entrada |
| **Aula no contraturno** (aula extra, reposição, projeto) | Lista enviada pelo **docente** na tela “Lista do docente” | O próprio docente | Quando houver |
| **Auxílio alimentação** | Envio de lista (colar ou arquivo) | Serviço Social | Uma vez por semestre ou quando mudar |
| **Bolsistas em geral** | Envio de lista | Serviço Social | Uma vez por semestre ou quando mudar |
| **Integrantes do grêmio** | Envio de lista | Serviço Social | Uma vez por mandato ou quando mudar |

### Por que nem tudo vem direto do SUAP

Consultamos a [documentação oficial da API do SUAP](https://suap.ifrn.edu.br/api/docs/) (novembro de 2026). Com o login do estudante, a API entrega dados pessoais, curso e **horários das turmas**, mas **não informa** se a pessoa é bolsista, se recebe auxílio alimentação ou se é do grêmio. Por isso:

- o **contraturno é detectado automaticamente**;
- as outras categorias entram por **lista**, sem digitar uma a uma: basta copiar a tabela do SUAP ou de uma planilha e colar, e o sistema encontra as matrículas sozinho.

> 💬 **Possível evolução:** pedir à equipe de TI do IFRN uma integração institucional que informe bolsas e auxílios. Se ela existir, as listas deixam de ser necessárias.

### Como o contraturno é detectado

O SUAP informa o horário em códigos como `2M12 / 2V34` (dia 2 = segunda; **M**anhã, **V**espertino, **N**oite; depois o número das aulas).

| Refeição | Tem prioridade no dia da semana em que há aula… |
|---|---|
| Almoço | de **manhã e à tarde** |
| Jantar | à **tarde e à noite** |

O estudante vê na tela **Perfil** os dias que o sistema identificou. O setor pode desligar essa detecção na aba **Regras**.

### Ordem da fila

1. Maior **nível de prioridade** (definido na aba Regras);
2. entre níveis iguais, **quem se inscreveu primeiro**.

No início todas as categorias têm nível **1** (mesma preferência). Exemplo: colocando *auxílio alimentação = 2* e as demais em *1*, quem tem auxílio passa na frente das outras prioridades. Nível **0** desliga a categoria. Quem tem várias categorias recebe a de maior nível.

## 🔄 Como funciona a lista

```mermaid
flowchart LR
    A[Inscrições abrem<br>12h00 ou 18h00] --> B[Posição<br>PROVISÓRIA]
    B --> C[Inscrições encerram<br>20 minutos depois]
    C --> D[Lista FECHADA<br>confirmados e espera]
    D --> E[Cancelamento<br>promove a espera]
    D --> F[Cantina registra<br>presença]
    F --> G[Encerrar atendimento<br>marca faltas]
```

- Enquanto as inscrições estão abertas, a posição pode mudar (alguém com prioridade pode entrar).
- Ao encerrar, posição, situação e número de vagas são **gravados**. Mudanças posteriores em regras ou listas **não alteram o histórico**.
- Cada dia tem a sua própria lista; nada precisa ser zerado.

## 🎓 Passo a passo: estudante

**1. Entrar.** Abra o site e toque em **Entrar com o SUAP**. Você vai para o `suap.ifrn.edu.br`, digita matrícula e senha **lá** e autoriza o acesso. O sistema nunca vê sua senha.

**2. Reservar.** Em **Reservar**, escolha almoço ou jantar dentro do horário, confira sua prioridade e confirme na janela que aparece.

<p>
  <img src="docs/imagens/aluno-reservar.png" alt="Tela de reserva no celular" width="260">
  <img src="docs/imagens/aluno-modal.png" alt="Janela de confirmação da inscrição" width="260">
</p>

**3. Acompanhar.** Em **Minha posição** você vê se está confirmado ou na espera. Depois que a lista fecha, aparece o **QR** para mostrar na cantina.

**4. Cancelar (se desistir).** Toque em **Cancelar inscrição** durante as inscrições ou até o prazo (padrão: 13h no almoço, 19h no jantar). A vaga vai para a próxima pessoa. Quem cancela e se inscreve de novo volta para o fim da fila.

**5. Perfil e histórico.** Em **Perfil** estão seus dados, sua prioridade do dia, os dias de contraturno identificados e o histórico de reservas e presenças.

<p>
  <img src="docs/imagens/aluno-posicao.png" alt="Minha posição com QR" width="260">
  <img src="docs/imagens/aluno-perfil.png" alt="Perfil com prioridade" width="260">
</p>

## 👩‍🏫 Passo a passo: docente

Use somente para aulas que **não estão no horário do SUAP** (aula extra, reposição, atendimento, projeto).

1. Entre com o SUAP e abra **Lista do docente**. (Se o menu não aparecer, peça ao Serviço Social o acesso de docente.)
2. Preencha a disciplina ou o motivo, a refeição, o período (até um semestre) e os **dias da semana**.
3. Cole as matrículas (até 200) — pode colar a tabela de alunos copiada do SUAP.
4. Clique em **Conferir e enviar**, confira o resumo e confirme.
5. Para retirar alguém, use **Remover** em *Minhas listas em vigor*.

Cada docente vê e altera apenas as próprias listas. Todo envio fica registrado com o nome de quem enviou.

![Tela do docente](docs/imagens/docente.png)

## 🤝 Passo a passo: Serviço Social

Entre com o SUAP e abra **Administração**.

### A. No começo do semestre

1. **Aba Regras:** defina vagas de almoço e jantar, dias com refeição, prazos de cancelamento, níveis de prioridade e a regra de faltas. **As vagas começam em 0** em um sistema novo.
2. **Aba Calendário:** marque feriados e recessos.
3. **Aba Prioridades:** envie as listas de auxílio alimentação, bolsistas e grêmio.

### B. Enviar uma lista de prioridade

1. Escolha a **categoria** e o **período** de validade.
2. Copie a tabela do SUAP (ou de uma planilha) e **cole** na caixa — ou escolha um arquivo **CSV/TXT**. No Excel use *Salvar como → CSV*.
3. Marque **“Esta é a lista completa”** se quem não estiver nela deve perder a prioridade (por exemplo, ao atualizar a relação de bolsistas).
4. Clique em **Conferir e salvar**: aparece quantas matrículas foram encontradas, quantas serão atualizadas e quantas serão removidas.
5. Confirme.

<p>
  <img src="docs/imagens/modal-lista.png" alt="Conferência antes de salvar a lista" width="100%">
</p>

Formatos aceitos, um por linha:

```text
20231012030001
20231012030002;Maria da Silva
```

Em **Quem tem prioridade** dá para buscar por nome ou matrícula, filtrar por categoria e origem e **desativar** um registro (o histórico é mantido). Não é preciso o estudante já ter entrado no sistema: ao entrar, a prioridade já vale.

![Aba Prioridades](docs/imagens/admin-prioridades.png)

### C. No dia a dia

| Tarefa | Onde |
|---|---|
| Ver inscritos, confirmados, espera, presentes e faltas | Aba **Dia** |
| Incluir quem não conseguiu se inscrever (só no próprio dia, depois que abrir, com justificativa) | Aba **Dia → Incluir alguém na lista** |
| Imprimir os confirmados ou salvar em PDF | Aba **Dia → Imprimir** (útil como plano B sem internet) |
| Mudar vagas ou horário de um dia ou período | Aba **Calendário → Ajustar** |
| Procurar reservas por data, motivo, situação ou nome | Aba **Reservas** |
| Baixar planilha (abre no Excel) | Aba **Reservas → Baixar planilha** |
| Cancelar uma reserva ou justificar uma falta | Aba **Reservas** |
| Ver quem fez cada alteração | Aba **Registro** |
| Cancelar a lista inteira de uma refeição | Aba **Regras**, no final da página |

![Aba Dia](docs/imagens/admin-dia.png)
![Aba Reservas](docs/imagens/admin-reservas.png)
![Aba Calendário](docs/imagens/admin-calendario.png)

### D. Faltas

Quando a cantina encerra o atendimento, quem estava confirmado e não apareceu fica com **falta**. A suspensão vem **desligada**. Para ligar, informe na aba Regras: quantas faltas, em quantos dias e por quanto tempo suspende. Uma falta pode ser **justificada** na aba Reservas.

![Aba Regras](docs/imagens/admin-regras.png)

## 🧑‍🍳 Passo a passo: cantina

1. Entre com o SUAP e abra **Cantina**. Escolha a refeição.
2. Espere a lista fechar (aparece *“Lista fechada com N vagas”*).
3. Para cada pessoa:
   - leia o **QR** com um leitor USB, ou use a câmera (celular Android com Chrome), ou
   - digite a **matrícula** e pressione Enter, ou
   - clique em **Registrar** na lista (pede confirmação).
4. Confira o **nome e a foto** que aparecem.
5. Aviso amarelo de **lista de espera**: use *Liberar mesmo assim* apenas se sobrar refeição (fica registrado).
6. Errou? Use **Desfazer**.
7. No fim do atendimento, clique em **Encerrar presença** para marcar as faltas. Se ninguém foi registrado, o sistema não marca falta em todos.

![Tela da cantina](docs/imagens/cantina.png)

## 🔑 Passo a passo: administração

1. O primeiro administrador é definido no arquivo `.env` do servidor (`ADMIN_MATRICULAS`).
2. Em **Administração → Acessos**, informe a matrícula e escolha o papel: **Cantina**, **Docente**, **Serviço Social / Setor** ou **Administração**.
3. A remoção do acesso vale imediatamente.

## 🔒 Segurança e proteção de dados

| Proteção | O que significa |
|---|---|
| Login somente pelo SUAP (OAuth2) | A senha é digitada no site do SUAP; o sistema não a recebe nem guarda |
| Só estudantes do campus reservam | Conferido pelo tipo de vínculo e campus do SUAP |
| Papéis de acesso | Cada perfil vê apenas o necessário; conferido no servidor a cada pedido |
| Privacidade da fila | Um estudante **não vê** nomes nem prioridades de outros |
| Sessão segura | Cookie protegido; “Sair” encerra o acesso em todos os aparelhos |
| Proteções do site | Cabeçalhos de segurança, bloqueio de pedidos de outros sites, validação de tudo que é digitado, limite de ações repetidas |
| Banco de dados | Consultas protegidas contra injeção de SQL; usuário com poucas permissões; backup |
| Registro de ações | Quem fez o quê e quando |
| LGPD | Guarda apenas o necessário (não guarda e-mail), prazo de retenção e [aviso de privacidade](frontend/privacidade.html) (minuta) |
| Produção | O servidor se recusa a iniciar com configuração insegura |

Do horário de aulas do SUAP, o sistema guarda apenas **os dias com aula nos dois turnos**.

## 🛠️ O que foi melhorado

Comparação com a primeira versão do projeto:

| Assunto | Antes | Agora |
|---|---|---|
| Muitos acessos ao mesmo tempo | Com 200 reservas simultâneas, gravava 10 e **travava** | Teste com 180 simultâneas passa sem erro |
| Login | Formulário pedindo a senha do SUAP | Só o botão **Entrar com o SUAP** |
| Prioridade | Somente auxílio, cadastrado à mão | Quatro categorias, contraturno automático, listas e docentes |
| Administrador | Uma matrícula fixa no código | Definido na configuração e no painel, com papéis |
| Privacidade | Qualquer estudante via os nomes e quem tinha auxílio | Cada um vê só o que é seu |
| Histórico | Mudar as vagas alterava dias passados | Lista fechada fica gravada |
| Presença | Não existia | QR ou matrícula, faltas e justificativas |
| Calendário | Dava para reservar em domingo e feriado | Dias com refeição, feriados e exceções |
| Confirmações | Alerta simples do navegador | Janelas de confirmação do próprio site |
| Relatórios | Arquivo Word que cortava listas grandes | Planilha completa e impressão/PDF |
| Banco | Atualizar exigia apagar tudo | Atualização sem perder dados |
| Telas | Letras muito pequenas, código repetido | Layout único, legível no celular e no computador |
| Qualidade | 13 testes | 31 testes automáticos, em três versões de banco |

## 🧱 Como o sistema foi construído

**Tecnologias:** HTML, CSS e JavaScript (sem framework) no navegador; **Node.js + Express** no servidor; **MySQL/MariaDB** no banco.

```mermaid
flowchart LR
    U[Navegador<br>celular ou computador] -->|HTTPS| S[Servidor Node.js]
    S --> B[(Banco MySQL<br>ou MariaDB)]
    U -->|login e senha| SUAP[suap.ifrn.edu.br]
    S -->|dados e horário<br>com autorização| SUAP
```

### Organização das pastas

```text
backend/
  server.js          montagem do servidor
  config.js          configuração (.env) e travas de produção
  routes/            endereços da API: auth, reservas, professor, cantina, admin/
  services/          regras: reservas, dias, prioridades, SUAP, usuários…
  middleware/        sessão, papéis e segurança
  lib/               datas, validação, erros, CSV, QR, horários, matrículas
  scripts/           migrar, backup, retenção
  tests/             testes automáticos
database/
  migrations/        mudanças do banco, em ordem (nunca edite uma já aplicada)
  usuario_app.sql    usuário do banco com permissões mínimas
frontend/            páginas, estilos e scripts (entregues pelo servidor)
deploy/              exemplos para o servidor (nginx e systemd)
docs/                implantação e imagens
design/              arquivos originais de arte
```

### Banco de dados

| Tabela | Guarda |
|---|---|
| `usuarios` | Dados vindos do SUAP (sem senha) |
| `reservas` | Uma por pessoa, refeição e dia, com posição final, presença e falta |
| `reserva_eventos` | Histórico de cada reserva |
| `refeicoes_dia` | Vagas, horários, feriados e fechamento de cada dia |
| `prioridades` | Categoria, período, dias, origem e autor |
| `papeis` | Quem é setor, cantina, docente ou administração |
| `configuracao` | Regras definidas no painel |
| `logs_admin` | Registro de ações |

## 💻 Instalação

### O que precisa

- [Node.js](https://nodejs.org) **20 ou mais novo**
- Banco **MySQL 8+** ou **MariaDB 10.4+**. No Windows, o mais simples é o [XAMPP](https://www.apachefriends.org) (ligue o *MySQL* no painel). Quem já usa Docker pode rodar:

```bash
docker run -d --name reserva-db -e MARIADB_ROOT_PASSWORD=troque -p 127.0.0.1:3306:3306 -v reserva-dados:/var/lib/mysql mariadb:11.4
```

### Passo 1 — baixar as dependências e configurar

```bash
cd backend
npm install
copy .env.example .env      # no Linux/Mac: cp .env.example .env
```

Abra o arquivo `backend/.env` e preencha:

| Variável | O que colocar |
|---|---|
| `DB_USER`, `DB_PASSWORD` | Usuário do banco (no XAMPP: `root` e senha vazia) |
| `JWT_SECRET` | Texto aleatório; gere com `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `ADMIN_MATRICULAS` | A sua matrícula do SUAP |
| `SUAP_CLIENT_ID`, `SUAP_CLIENT_SECRET` | Veja o passo 2 |

### Passo 2 — ligar o botão “Entrar com o SUAP”

O SUAP só aceita o login de sites **cadastrados**. Faça uma vez:

1. Acesse **https://suap.ifrn.edu.br/api/**. Na página “para Desenvolvedores”, clique em **Minhas Aplicações** (endereço direto: `https://suap.ifrn.edu.br/admin/api/aplicacaooauth2/`), entre com sua conta se for pedido e clique no botão de **adicionar** uma aplicação.
2. Preencha:

   | Campo | Valor |
   |---|---|
   | Name | `Reserva IFRN` |
   | Client type | **Confidential** |
   | Authorization grant type | **Authorization code** |
   | Redirect URIs | `http://localhost:3000/api/auth/suap/callback` |

3. **Copie o Client ID e o Client Secret antes de salvar** (o segredo pode não ser mostrado de novo).
4. Cole no `.env` em `SUAP_CLIENT_ID` e `SUAP_CLIENT_SECRET`.

> Esses passos vêm de projetos públicos que usam o login do SUAP. Se a opção não aparecer para a sua conta, peça o cadastro à equipe de TI do campus.
>
> Quando o site for publicado, cadastre também o endereço público (`https://SEU-DOMINIO/api/auth/suap/callback`).

### Passo 3 — criar o banco e iniciar

```bash
npm run migrar      # cria ou atualiza o banco, sem apagar dados
npm start
```

Abra **http://localhost:3000** (use `localhost`, o mesmo endereço cadastrado no SUAP). Depois de entrar, vá em **Administração → Regras** e defina as vagas.

> Já tinha o banco da versão anterior? Faça um backup e rode `npm run migrar`: os dados são aproveitados.

Para publicar em um servidor da escola, siga o guia [docs/IMPLANTACAO.md](docs/IMPLANTACAO.md).

### Comandos (dentro de `backend/`)

| Comando | O que faz |
|---|---|
| `npm start` | Inicia o sistema |
| `npm run dev` | Inicia e reinicia quando o código muda |
| `npm run migrar` | Aplica as mudanças do banco |
| `npm run backup` | Salva uma cópia compactada do banco |
| `npm run retencao` | Mostra o que passou do prazo de guarda (`-- --aplicar` apaga) |
| `npm test` | Executa os testes |

## ✅ Testes

Os testes usam **bancos separados** e um **SUAP simulado**; não tocam nos dados reais. O usuário do banco precisa poder criar e apagar bancos.

```powershell
cd backend
$env:DB_USER='root'; $env:DB_PASSWORD='sua-senha'; npm test
```

Eles conferem, entre outras coisas: login e permissões, horários de inscrição, ordem da fila, fechamento, cancelamento, presença e faltas, calendário, as quatro prioridades, listas de docentes, planilha, atualização do banco antigo e muitas reservas ao mesmo tempo.

## ❓ Problemas comuns

| Sintoma | Solução |
|---|---|
| “O login com o SUAP ainda não foi configurado” | Preencha `SUAP_CLIENT_ID` e `SUAP_CLIENT_SECRET` e reinicie |
| O SUAP mostra erro de *redirect_uri* | O endereço cadastrado no SUAP deve ser **idêntico** ao `SUAP_REDIRECT_URI` |
| “Não foi possível concluir o login” | Abra o site pelo mesmo endereço do cadastro (`localhost`, não `127.0.0.1`) e tente de novo |
| “Apenas estudantes podem reservar” ou “só para estudantes deste campus” | Veja em **Perfil** o campus e o vínculo informados pelo SUAP e ajuste `CAMPUS_PERMITIDOS` ou `TIPOS_ALUNO` |
| Todos ficam na lista de espera | As vagas estão em 0: aba **Regras** |
| “O banco está desatualizado” | Rode `npm run migrar` |
| “Não foi possível usar o banco de dados” | Confira se o MySQL está ligado e os dados do `.env` |
| A tela parece antiga ou aparece um alerta do navegador | Pare o servidor antigo, inicie o novo e atualize com **Ctrl + F5** |
| A câmera não aparece na cantina | Precisa de HTTPS (ou localhost) e de um navegador com leitor de código, como o Chrome no Android |
| Computador compartilhado entra direto na conta de outra pessoa | Saia do sistema **e do SUAP** |

## 🚧 Limitações e próximos passos

**Ainda não verificado com o SUAP real:**

- [ ] O login pelo botão, com a aplicação cadastrada;
- [ ] Os valores de **campus** (`MO`) e de **tipo de vínculo** (`Aluno`, docente);
- [ ] O formato dos **horários de aula**, usado no contraturno — confira na tela Perfil de alguns estudantes;
- [ ] A foto exibida na cantina.

**Ainda não testado:** leitura de QR pela câmera, o servidor de produção (nginx e systemd) e os testes automáticos no GitHub.

**Antes do uso oficial:** revisar o aviso de privacidade, publicar com HTTPS e fazer um **piloto com uma turma**.

**Ideias futuras:** integração institucional para bolsas e auxílios; docente escolher a turma direto do SUAP; avisar por e-mail quem sair da espera; cardápio do dia.

## 📋 Decisões para o Serviço Social

Valores que o sistema usa hoje e que **precisam ser confirmados**:

| Pergunta | Valor atual |
|---|---|
| Quantas vagas há no almoço e no jantar? | 0 (definir) |
| Há uma ordem entre as prioridades? | Não: todas no mesmo nível |
| A regra de contraturno (aula nos dois turnos do dia) está correta? | Sim, a confirmar |
| Quais dias têm refeição? | Segunda a sexta |
| Horários de inscrição? | 12h00–12h20 e 18h00–18h20 |
| Até quando dá para cancelar? | 13h (almoço) e 19h (jantar) |
| Quantas faltas geram suspensão e por quanto tempo? | Desligado |
| A inclusão manual deve continuar só no próprio dia? | Sim |
| Por quanto tempo guardar os registros? | 24 meses |
| Quem será setor, cantina e administração? | A definir |
| Quem envia as listas de bolsistas, auxílio e grêmio, e com que frequência? | A definir |
| Quem é o contato de privacidade (LGPD)? | A preencher |

## 🎤 Roteiro de apresentação

Cerca de 10 minutos:

1. **Problema** (1 min): vagas limitadas, prioridades e trabalho manual.
2. **Entrada** (1 min): botão *Entrar com o SUAP* e segurança da senha.
3. **Estudante** (2 min): reservar, confirmar, ver posição provisória.
4. **Prioridades** (3 min): mostrar o Perfil com contraturno automático, enviar uma lista na aba Prioridades e uma lista de docente.
5. **Cantina** (1 min): registrar presença e encerrar.
6. **Serviço Social** (1 min): resumo do dia, calendário e planilha.
7. **Próximos passos** (1 min): testes com o SUAP real, decisões e piloto.

### Como preparar a demonstração

1. Instale e configure o sistema, com o login do SUAP funcionando (veja [Instalação](#-instalação)).
2. Em **Administração → Regras**, coloque poucas vagas (por exemplo, 2) para a lista de espera aparecer.
3. Em **Administração → Calendário**, ajuste o horário de inscrição de hoje para começar agora e terminar em cerca de 5 minutos. Assim dá para mostrar inscrição, fechamento e cantina. Em fim de semana, marque também *Há refeição*.
4. Peça a dois ou três colegas para entrarem com as próprias contas.
5. Envie antes uma lista de prioridade com a matrícula de um deles.
6. Ao final, restaure as regras e os horários.

Se estiver sem internet, ou antes de o login do SUAP estar liberado, apresente as imagens deste documento.
