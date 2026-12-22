# Florêncio Hub

Sistema de gestão e aprovação de conteúdo da Florêncio Comunicação.
Endereço público: **https://florenciocomunicacao.com.br/florencio-hub/**

## Como funciona

O site institucional continua estático (HTML, CSS e JS na raiz do projeto). O Hub roda no **mesmo Worker da Cloudflare** que já publica o site (`noisy-rain-f6ee`). O Worker só atende os endereços `/florencio-hub/*`; o resto do site não muda.

| Parte | Onde fica | Serviço |
|---|---|---|
| Telas do Hub | `florencio-hub/index.html`, `css/`, `js/` | Arquivos estáticos do Worker |
| Servidor (login, permissões, API) | `florencio-hub/server/` | Cloudflare Workers |
| Banco de dados | `florencio-hub/migrations/` | Cloudflare D1 |
| Vídeos, imagens e arquivos | — | Cloudflare R2 |

O código do servidor, as migrações, os testes e este README **não** são publicados como arquivos públicos (veja `.assetsignore`).

## Abrir localmente

Requisitos: Node.js 20 ou mais recente.

```powershell
npm install
Copy-Item .dev.vars.example .dev.vars
```

Edite `.dev.vars` e troque `SETUP_TOKEN` por um código qualquer. Depois rode:

```powershell
npm run dev
```

Abra **http://127.0.0.1:8787/florencio-hub/**. O banco e os arquivos locais ficam em `.wrangler/state` (fora do Git).

## Criar a primeira administradora

1. Abra `/florencio-hub/configurar`.
2. Informe o código definido em `SETUP_TOKEN`, seu nome, e-mail e senha.
3. Essa tela só funciona enquanto não existe nenhuma administradora. Depois disso, ela recusa novos cadastros.

## Convidar equipe e clientes

- **Usuários → Convidar pessoa**: escolha o nível de acesso (Administradora, Equipe ou Cliente).
  - **Equipe**: marque as contas que a pessoa atende. Ela só vê essas contas.
  - **Cliente**: escolha a empresa. A pessoa vê apenas os materiais enviados para aprovação dessa empresa.
- O Hub gera um link de convite, válido por 7 dias e de uso único. Copie ou abra no WhatsApp.
- Pela ficha do cliente (**Clientes → cliente → Acessos do cliente**), também dá para convidar.
- **Esqueceu a senha?** Em Usuários, use “Link de nova senha” (válido por 24 h) e envie pelo WhatsApp. Se o e-mail estiver configurado (abaixo), a própria pessoa recebe o link pela tela “Esqueci minha senha”.

## Fluxo de um conteúdo

Ideia → Em produção → Revisão interna → Aguardando aprovação → Aprovado → Programado → Publicado
(e “Ajustes solicitados” quando o cliente pede alteração).

- **Enviar para aprovação** cria uma versão fixa (mídia, capa e legenda) e gera o link direto `/florencio-hub/aprovar/...`, além de uma mensagem para copiar ou abrir no WhatsApp. O Hub não envia mensagens sozinho.
- O cliente aprova ou pede ajuste. A decisão vale para aquela versão. Toques repetidos não duplicam a decisão.
- Se a equipe mudar legenda, capa, arquivos, perfil ou formato depois da aprovação, o cartão volta para “Revisão interna” e pede nova aprovação. Links antigos avisam que a versão foi substituída.
- “Programado” e “Publicado” só mudam quando alguém da equipe confirma. Sem aprovação da versão atual, o Hub pede uma confirmação extra e registra isso no histórico.

## Uploads

- Os arquivos são enviados **em partes de 10 MB**, direto para o R2, com barra de progresso. Cada parte tenta 3 vezes sozinha. Se ainda falhar, aparece **Tentar novamente**, que continua de onde parou. O texto do cartão não se perde: os envios são separados do formulário, e o texto não salvo fica guardado no aparelho.
- **Limite por arquivo: 5 GB** (variável `MAX_UPLOAD_MB` em `wrangler.jsonc`).
- Por que funciona com arquivos grandes: a Cloudflare limita cada requisição a 100 MB nos planos Free e Pro. Como cada parte tem 10 MB, o limite real passa a ser o do R2 (até 10 mil partes por arquivo, ou seja, cerca de 97 GB com partes de 10 MB).
- **Testado localmente**: um arquivo de 1 GB (1.024 MB) foi enviado em 34,7 s e conferido byte a byte; outro de 150 MB levou 5,7 s. Em produção, o tempo depende da internet de quem envia.
- **Vídeos do iPhone (MOV/HEVC)**: o original sempre é guardado. Ele toca no iPhone e no Safari, mas pode não tocar em Android e Windows. Por isso, cada vídeo tem o campo **“Enviar prévia MP4 (H.264)”**. Quando existe prévia, o cliente assiste à prévia; o original continua disponível para download. O Hub não converte vídeos: isso exigiria um serviço pago (Cloudflare Stream).
- Fotos HEIC são aceitas; em navegadores que não abrem HEIC, aparece o botão de download.

## Modo de teste (sem R2) — situação atual

Por enquanto, o R2 **não está ativado** na conta. Por isso, o Hub foi publicado no **modo de teste**: os arquivos ficam guardados em pedaços no próprio banco D1, que é gratuito. Nesse modo:

- o limite é de **100 MB por arquivo** (variável `TEST_MAX_UPLOAD_MB`);
- o banco gratuito tem **500 MB no total**, divididos entre dados e arquivos. Use para testar com imagens e vídeos curtos.

Para sair do modo de teste e passar a aceitar arquivos de até 5 GB:

1. Ative o R2 no painel da Cloudflare (**R2 Object Storage**). A ativação pede um cartão, mas o uso é gratuito até 10 GB.
2. Crie o bucket:
   ```powershell
   npx wrangler r2 bucket create florencio-hub-arquivos
   ```
3. Em `wrangler.jsonc`, tire as barras `//` das 3 linhas de `"r2_buckets"`.
4. Publique de novo (`npm run deploy` ou commit + push na `main`).

Os arquivos enviados durante o teste continuam no banco e seguem abrindo normalmente. Os arquivos novos passam a ir para o R2. Se quiser migrar os arquivos antigos para o R2, peça ajuda; não é obrigatório.

## Publicar no domínio (passo a passo)

> ⚠️ **Não envie (`git push`) estas alterações antes de concluir os passos 1 a 5.** O deploy da Cloudflare roda a cada push na `main`. Sem o banco configurado, o deploy falha e o site não é atualizado.

1. Entre na Cloudflare pelo terminal:
   ```powershell
   npx wrangler login
   ```
2. Crie o banco D1 e copie o `database_id` exibido para `wrangler.jsonc` (troque `COLE-AQUI-O-ID-DO-BANCO-D1`):
   ```powershell
   npx wrangler d1 create florencio-hub
   ```
3. Ative o R2 no painel da Cloudflare (**R2 Object Storage**). A ativação pede um meio de pagamento, mesmo no plano gratuito. Depois crie o bucket:
   ```powershell
   npx wrangler r2 bucket create florencio-hub-arquivos
   ```
4. Prepare o banco de produção:
   ```powershell
   npx wrangler d1 migrations apply florencio-hub --remote
   ```
5. Cadastre o código da primeira administradora (use um código longo e aleatório):
   ```powershell
   npx wrangler secret put SETUP_TOKEN
   ```
   Opcional, para links de recuperação de senha por e-mail (conta no [Resend](https://resend.com) com o domínio verificado):
   ```powershell
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put MAIL_FROM
   ```
6. Faça o commit e o `git push` na `main`. Pelo histórico do projeto, o deploy é feito pela integração da Cloudflare com o GitHub. Se preferir publicar pelo terminal, use:
   ```powershell
   npm run deploy
   ```
7. Abra **https://florenciocomunicacao.com.br/florencio-hub/configurar** e crie a administradora.
8. Faça um teste real: envie um vídeo do iPhone, abra o link de aprovação no celular e confira o tamanho no painel do R2.

Quando houver novas migrações (arquivos em `florencio-hub/migrations/`), rode o passo 4 de novo antes do push. Outra opção é trocar o comando de deploy da Cloudflare (Workers → Settings → Build) por `npm run deploy`.

### Plano da Cloudflare e senhas

No plano **Workers Free**, cada requisição pode usar até 10 ms de CPU. O hash de senha (PBKDF2 com 100 mil iterações) pode passar desse limite no login. Há dois caminhos:

- **Workers Paid** (US$ 5/mês): mantém 100 mil iterações. É o recomendado.
- **Continuar no Free**: reduza `PASSWORD_ITERATIONS` em `wrangler.jsonc` (mínimo 10.000). Cada senha guarda o próprio número de iterações, então a mudança é segura.

### Custos do R2 (referência)

O R2 é gratuito até 10 GB armazenados por mês e cobra cerca de US$ 0,015 por GB acima disso. Não há cobrança por download. Vídeos ocupam espaço rápido: acompanhe o uso no painel e apague versões antigas quando não precisar mais delas.

## Backup

**Banco (D1)**
```powershell
npx wrangler d1 export florencio-hub --remote --output backup-hub.sql
```
O D1 também tem o recurso *Time Travel*, que restaura o banco a um ponto no tempo. No plano gratuito, ele cobre os últimos 7 dias; no pago, 30 dias:
```powershell
npx wrangler d1 time-travel info florencio-hub
```

**Arquivos (R2)**: crie um token de API do R2 (R2 → Manage API tokens, somente leitura) e use o [rclone](https://rclone.org) para copiar o bucket para o seu computador ou para outro armazenamento:
```powershell
rclone sync r2:florencio-hub-arquivos D:\Backup\florencio-hub-arquivos
```
Faça os dois backups juntos, por exemplo uma vez por semana.

## Exemplo opcional (Catanho Engenharia)

Em **Usuários → Exemplo: Catanho Engenharia**, o botão “Carregar exemplo” cria:

- o cliente com o perfil pessoal do Guilherme e o perfil da empresa;
- a reunião de segunda às 19h e a rotina de stories de segunda a sábado;
- o Reel “Depende do erro também”, com roteiro, legenda e um vídeo curto de demonstração.

Tudo fica marcado como **Exemplo**, e “Remover exemplo” apaga tudo de uma vez.

## Testes

Com o servidor local ligado (`npm run dev`), rode:

```powershell
npm run test:hub
```

O teste percorre o ciclo completo com uma conta da equipe e dois clientes. Ele cobre convite, criação do Reel, upload de vídeo e de MOV com prévia, envio para aprovação, link direto, pedido de ajuste, reenvio, versão substituída, aprovação com toques repetidos, alteração depois da aprovação, programação, publicação, resumo mensal, rotinas sem duplicar e nova sessão. Também verifica que o cliente B não consegue abrir, baixar, comentar nem aprovar o material do cliente A. Para testar um arquivo grande, defina antes o tamanho em MB:

```powershell
$env:GRANDE_MB=1024; npm run test:hub
```

## Variáveis e segredos

| Nome | Onde | Para quê |
|---|---|---|
| `SETUP_TOKEN` | segredo | Código para criar a primeira administradora |
| `RESEND_API_KEY`, `MAIL_FROM` | segredo (opcional) | E-mail de recuperação de senha e aviso de proposta aprovada |
| `PROPOSALS_NOTIFY_EMAIL` | segredo ou variável | E-mail institucional que recebe “PROPOSTA APROVADA” (vários separados por vírgula) |
| `MAIL_DEV_LOG` | só no `.dev.vars` | `1` mostra os e-mails no console local quando não há Resend |
| `APP_ORIGIN` | segredo ou variável (opcional) | Endereço usado nos links (padrão: o endereço acessado) |
| `MAX_UPLOAD_MB` | `wrangler.jsonc` | Limite por arquivo (padrão 5120 = 5 GB) |
| `UPLOAD_PART_MB` | `wrangler.jsonc` | Tamanho de cada parte (5 a 95 MB) |
| `PASSWORD_ITERATIONS` | `wrangler.jsonc` | Iterações do hash de senha |
| `TIMEZONE` | `wrangler.jsonc` | Fuso das datas (America/Sao_Paulo) |

## IA Florêncio

A guia **IA Florêncio**, disponível para administradoras, tem uma conversa por cliente e um atalho para planejar a próxima semana. Também pode ser aberta pela ficha do cliente. A conversa usa a ficha, os perfis ativos, as rotinas, os conteúdos recentes e as orientações salvas no próprio Hub. A resposta e as peças propostas ficam no histórico daquele cliente. **Criar ideias na produção** insere as peças com status Ideia e datas sugeridas. **Salvar na base do cliente** guarda a orientação editável para próximos pedidos.

A IA usa o **Workers AI** da Cloudflare (binding `AI` no `wrangler.jsonc`, modelo Llama 3.3 70B). Não precisa de chave: a conta já está conectada. No plano gratuito de Workers há uma cota diária gratuita; quando ela acaba, a IA avisa e volta a responder no dia seguinte, sem cobrança. Para trocar o modelo, defina `WORKERS_AI_MODEL` nas `vars`. O contexto textual do cliente é enviado ao Workers AI; o Hub não lê conversas externas nem o conteúdo dos anexos.

Opcional: uma administradora pode ligar a conta paga dela no Claude ou no ChatGPT, em **Conectar IA**. Cadastre o segredo `ANTHROPIC_API_KEY` ou `OPENAI_API_KEY` (`npx wrangler secret put …`) e escolha a IA na tela. Vale só para os pedidos dela, com limite por mês; os outros usuários e as rotinas automáticas continuam na gratuita. A assinatura do ChatGPT ou do Claude não paga essa chave: o uso é cobrado à parte.

## Propostas e contratos

A guia **Propostas e contratos** (só administradoras) cria propostas, liga cada uma a um cliente e gera links individuais de assinatura. Também acompanha o status (rascunho, enviada, visualizada, aprovada, recusada, expirada) e guarda os documentos assinados e as evidências.

**Como publicar uma proposta (ex.: Catanho):**

1. Aplique as tabelas uma vez em produção: `npm run db:migrate:remote`.
2. No Hub, abra **Propostas e contratos › Nova proposta**. Escolha o cliente e informe valor, responsável que vai assinar, e-mail do responsável (necessário se o código de verificação estiver ligado) e o endereço (`catanho`). Depois envie o arquivo HTML da proposta.
3. A página fica em `https://florenciocomunicacao.com.br/catanho/`. Sem link individual, ela mostra só um aviso de acesso restrito. Se “Permitir ver a proposta pelo endereço sem link individual” estiver ligado, ela pode ser vista, mas não assinada.
4. Clique em **Gerar link de assinatura** e envie o link ao cliente. Ele aparece uma única vez, e gerar outro cancela o anterior.

**O que é registrado em cada aceite:** nome do signatário, CPF validado, assinatura desenhada (imagem e traços), IP público, horário oficial do servidor, aparelho e navegador, protocolo único, versão exata do HTML com SHA-256 e texto do aceite. Tudo fica em tabelas que o banco não deixa alterar nem apagar. A tela de sucesso só aparece depois que o aceite foi gravado no banco.

**Documentos gerados automaticamente:** proposta aprovada (PDF), termo de aceite com a assinatura (PDF) e certificado de evidências (PDF, com o hash dos outros dois). O cliente baixa a cópia pelo mesmo link durante 90 dias depois da assinatura. A equipe baixa tudo pelo Hub.

**Privacidade e retenção:** CPF e assinatura nunca vão para o `localStorage`. Eles ficam só no banco privado e aparecem mascarados fora da área administrativa. As páginas de assinatura não são indexadas. As evidências são mantidas por 5 anos (campo `retain_until`). O aviso de privacidade está em `server/proposals.js` (`PRIVACY_TEXT`) e deve passar pela revisão do jurídico.

**Testar:** com `npm run dev` ligado, rode `node florencio-hub/tests/propostas.mjs`. Para usar o HTML real, defina antes `$env:PROPOSTA_HTML="C:\caminho\index.html"`.

## Planos e programação

Na ficha de cada cliente, o cartão **Planos e programação** recebe o HTML de um plano de ação ou cronograma (botão **Enviar plano**, só administradoras). O plano abre dentro do Hub para a equipe (pela ficha do cliente) e para o cliente (na tela inicial dele, em "Planos e programação").

- O plano roda isolado (cabeçalho CSP `sandbox`), sem acesso à sessão do Hub, e só pode ser exibido dentro do próprio Hub.
- O que o plano guardaria no `localStorage` do navegador (ações marcadas, números de metas) passa a ser salvo no Hub e vale para todos que têm acesso. A tela mostra quem atualizou por último e quando.
- Em **Configurar**: título, período, visível ou não para o cliente, arquivar, trocar o arquivo (as marcações continuam) e zerar o acompanhamento.

Testar: com `npm run dev` ligado, `node florencio-hub/tests/planos.mjs` (opcional: `$env:PLANO_HTML="C:\caminho\plano.html"`).

## Agenda compartilhada (calendário da equipe e do cliente)

- **Calendário da equipe:** além das publicações e prazos, mostra as tarefas do dia, separadas em "Tarefas da Florêncio" e "Tarefas do cliente" (cada grupo pode ser ocultado na legenda). Clique numa tarefa para concluir, editar, pular (rotina) ou excluir. O botão **Tarefa** cria uma tarefa nova.
- **Quem faz:** toda tarefa ou rotina pode ser da Florêncio ou do cliente. As da Florêncio podem aparecer ou não na agenda do cliente ("Mostrar na agenda do cliente"). As do cliente sempre aparecem para ele, e só ele as marca como feitas.
- **Rotinas com período:** na ficha do cliente, as rotinas têm "Começa em" e "Termina em" (ex.: prospecção diária só durante uma campanha).
- **Agenda do cliente:** a tela inicial do cliente mostra "Sua agenda" (hoje e os próximos 6 dias) e o link para a agenda completa, semana a semana. Cada dia lista os posts programados (com a situação: em produção, para aprovar, aprovado, programado, publicado), as tarefas dele e o que a Florêncio está fazendo.
- **Telas da equipe** (`js/views/equipe.js`): mesma organização do cliente, com Início, Agenda, Feed e Resultados, e **Mais** com as outras ferramentas. A agenda usa o mesmo componente do cliente (`dayAgenda` com `team`): marca como feita, abre para editar e cria tarefa ou post no dia aberto. Com mais de um cliente ativo, aparece o seletor (lembrado no aparelho).
- A antiga tela Hoje é a **Pendências** (`/pendencias`), com a lista completa e os filtros.

Testar: com `npm run dev` ligado, `node florencio-hub/tests/agenda.mjs`.

### Agenda do cliente (visão da equipe)

Na ficha do cliente, o botão **Agenda do cliente** (ou "Agenda e relatório do cliente" no Calendário filtrado por cliente) abre a visão macro do período (semana, 2 semanas, mês ou datas escolhidas):

- **Números do período:** tarefas do cliente e da Florêncio feitas/total e atrasadas, posts por etapa e o que há para hoje.
- **Visão geral:** cada dia com três colunas (Posts, Florêncio, Cliente). Clique num item para editar, concluir ou mudar a data; o **+** cria um post ou tarefa naquele dia. Itens atrasados ficam em vermelho.
- **Como o cliente vê:** a agenda exatamente como aparece no celular do cliente (só visualização).
- **Relatório:** resumo pronto para copiar (WhatsApp/e-mail), tabela dia a dia, atrasadas e concluídas, planilha CSV e impressão/PDF.

## Abertura com a flor

Ao abrir o Hub, as pétalas formam a flor e ela gira enquanto carrega; o dedo gira junto (`js/abertura.js`, desenho no `index.html`, estilo no `hub.css`). Dura pelo menos 1,3 s, sai quando a primeira tela está pronta e nunca passa de 8 s.

## Cache dos arquivos (velocidade)

Em produção, o Worker reescreve o `index.html` para carregar o CSS e o JS por um endereço com a versão publicada (`/florencio-hub/v/<versão>/js/app.js`), usando o binding `CF_VERSION` (`version_metadata` em `wrangler.jsonc`). Esses arquivos são guardados no navegador por até 1 ano (`immutable`); a cada deploy a versão muda e o navegador baixa só o que é novo. Não precisa mais de Ctrl+F5 depois de uma atualização. Em `localhost`/`127.0.0.1` a reescrita fica desligada, para o desenvolvimento sempre ver o arquivo novo.

## Conector para assistentes de IA (Muse da Meta)

Em **Minha conta › Conectar assistente de IA** (página `conectores`), cada pessoa da equipe cria chaves para ligar o Hub ao Muse da Meta (conector personalizado) ou a outro cliente MCP.

- Endereço: `https://florenciocomunicacao.com.br/florencio-hub/mcp` com `Authorization: Bearer <chave>`, ou `.../florencio-hub/mcp/<chave>` para apps que só aceitam um endereço (MCP Streamable HTTP, respostas JSON).
- A chave age com as permissões de quem a criou; guardamos só o hash (tabela `api_tokens`, migração 0009). Pode ser revogada a qualquer momento.
- Permissões: "Só consultar" (listar_clientes, resumo_de_hoje, ver_agenda, listar_conteudos, ver_conteudo, relatorio_cliente) ou "Consultar e mexer em tarefas" (+ criar_tarefa, concluir_tarefa). Nada de aprovar, publicar ou apagar.

## Instagram: resultados reais

Aba **Resultados** na Agenda do cliente (equipe) e página `resultados` no portal do cliente. Usa a API do Instagram com **login unificado** da Meta (Login do Facebook para Empresas com configuração; token de usuário do sistema que não expira; chamadas em graph.facebook.com). Permissões só de leitura: `instagram_basic` e `instagram_manage_insights`.

- App da Meta "Florêncio Hub" (ID 1184327967330565), ligado ao portfólio "Florêncio Comunicação". Configuração do login "Hub - resultados Instagram" (ID 4717207641891166). Endereço de retorno cadastrado em Login do Facebook para Empresas › Configurações: `https://florenciocomunicacao.com.br/florencio-hub/api/instagram/callback`.
- `IG_APP_ID` e `IG_CONFIG_ID` ficam no wrangler.jsonc; a chave secreta do app (Configurações do app › Básico) vai com `npx wrangler secret put IG_APP_SECRET`.
- Conectar: na aba Resultados, "Conectar agora" (quem tem a senha) ou "Copiar link" para o cliente autorizar (vale 7 dias). A conta precisa ser profissional.
- O token fica cifrado (AES-GCM) na tabela `ig_accounts` (não expira; se o cliente remover o acesso, a tela pede para conectar de novo). Números em `ig_media` (por post) e `ig_daily` (perfil). Migração 0010.
- Atualização: cron de hora em hora (`triggers.crons`), uma conta por rodada, cada conta no máximo a cada 3 horas; ou "Atualizar agora".
- Posts do Hub são ligados ao post do Instagram pelo link publicado ou, se houver só um post aprovado/programado no dia, pela data.
- Desenvolvimento: `IG_MOCK=1` no `.dev.vars` usa dados simulados.

## Importar planejamento (CSV)

Calendário › **Importar planejamento**. Colunas: Data; Início; Fim; Cliente; Responsável; Título no Hub; Título proposto; Descrição (UTF-8, `;`, datas dd/mm/aaaa). "Baixar modelo" na própria janela.

- Com "Título no Hub" preenchido, a linha **atualiza** a atividade daquele dia; vazio, **inclui**. Em tarefa recorrente, só a ocorrência do dia muda.
- A prévia (`POST /plan-imports/preview`) não grava nada. A confirmação analisa de novo e grava tudo em uma transação; se o calendário mudou no meio, responde 409 e pede nova prévia.
- Dúvida vira conflito, e a pessoa decide. A mesma linha não entra duas vezes (índice único em `plan_import_items`).
- Desfazer (admin ou quem importou) volta campo a campo só o que ninguém mudou depois. Tabelas `plan_imports` e `plan_import_items`, migração 0014.

## Apresentações

Ficha do cliente › **Apresentações**. Um HTML para o cliente, outro completo (opcional) para a agência e uma imagem de compartilhamento.

- Endereço: `/apresentacoes/<cliente>/<apresentacao>/?t=<token>`. Sem o token não abre. O link pode ser desativado a qualquer momento, e arquivar a apresentação fecha todos.
- O HTML roda isolado (CSP `sandbox` sem `allow-same-origin`, `connect-src 'none'`): não alcança cookies, sessão nem a API do Hub.
- Fora dos buscadores (`noindex, nofollow`). Título, descrição e imagem do WhatsApp vêm do cadastro.
- Nunca coloque o HTML ou os CSVs no repositório: tudo na raiz é público. Os arquivos ficam no armazenamento privado.

Testar as duas áreas: com `npm run dev` ligado, `node florencio-hub/tests/planejamento.mjs`.

## Prazos automáticos e avisos no celular

- **Prazos** (`js/prazos.js`): com data de publicação e o prazo em branco, o Hub calcula em dias úteis. Reel e vídeo: produção 5 dias antes, aprovação 2. Post e carrossel: 4 e 2. Stories: 2 e 1. O cálculo não é gravado; preencher o campo no cartão substitui o automático. Conteúdo com prazo vencido e publicação próxima aparece no Início e em Pendências como "Em risco".
- **Avisos** (`server/avisos.js`, `sw.js`, `js/avisos.js`): notificações push do próprio navegador, sem serviço contratado. No iPhone e no iPad, só com o Hub na Tela de Início (iOS 16.4+). Cada pessoa liga em Minha conta ou no cartão da tela inicial.
- O resumo do dia sai pelo cron `*/10 * * * *`, na hora que a pessoa escolheu (padrão 8h), uma vez por dia e só se houver algo. Envio para aprovação, decisão e comentário avisam na hora.
- As chaves são geradas no primeiro uso e ficam na tabela `app_keys`. A parte privada nunca sai do servidor. Apagar essa linha obriga todos a ativar de novo.
- Teste: `PUSH_TEST=1` em `.dev.vars` e `node florencio-hub/tests/avisos.mjs`. Nunca use `PUSH_TEST` em produção.

## Vender o Hub: cópia para outra agência

Cada agência recebe a própria cópia do Hub, com o próprio Worker, banco e domínio (modelo A). Para montar uma cópia:

```powershell
node florencio-hub/scripts/nova-agencia.mjs --destino "C:/Agencias/nome-da-agencia" --id nome-da-agencia --nome "Nome da Agência" --curto Nome --genero a --whatsapp 5511999999999 --cor "#0F3D3E"
```

O script só monta a pasta, sem criar nada na Cloudflare:

- copia o Hub com endereço `/hub/`, sem os testes, o vídeo de exemplo e os dados da Florêncio;
- gera ícones provisórios na cor da agência;
- cria `wrangler.jsonc`, `package.json`, `agencia.sql` (dados iniciais) e um `LEIA-ME.md` com os comandos para publicar.

A agência termina o resto em **Mais › Configurações da agência**.
