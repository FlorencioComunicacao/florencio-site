// Textos da ajuda passo a passo. Chave = tela (alvo do roteador); "c:" = versão do cliente.
// Cada assunto: { titulo, resumo, passos: [[título, texto, dica opcional]], admin?, parte? (abas em que aparece primeiro) }.
// Escreva com as mesmas palavras dos botões da tela e sem nomes de clientes reais.

export const COMUM = {
  instalar: {
    titulo: 'Usar como aplicativo',
    resumo: 'Atalho na tela do celular, do iPad ou do computador',
    passos: [
      ['iPhone e iPad', 'Abra o Hub no Safari, toque em Compartilhar (o quadrado com a seta para cima) e depois em "Adicionar à Tela de Início".', 'No iPhone, os avisos só chegam quando o Hub é aberto por esse atalho.'],
      ['Android', 'No Chrome, toque no menu ⋮ e escolha "Instalar app" ou "Adicionar à tela inicial".'],
      ['Windows e Mac', 'No Chrome ou no Edge, clique no ícone de instalar no fim da barra de endereço. O Hub abre numa janela própria, como um programa.'],
      ['Pronto', 'Abra o Hub pelo ícone novo. Você continua conectada e tudo funciona igual ao navegador.'],
    ],
  },
  avisos: {
    titulo: 'Avisos no celular',
    resumo: 'Saber na hora quando algo novo chega',
    passos: [
      ['Abra a sua conta', 'Toque no seu ícone no canto superior direito (Minha conta).'],
      ['Ative os avisos', 'Em "Avisos no celular", toque para ativar e permita as notificações quando o aparelho perguntar.'],
      ['No iPhone e iPad', 'Primeiro adicione o Hub à Tela de Início e abra por lá. Só assim o iPhone deixa o Hub mandar avisos.'],
    ],
  },
  conta: {
    titulo: 'Trocar senha e sair',
    resumo: 'Minha conta',
    passos: [
      ['Abra a sua conta', 'Toque no seu ícone no canto superior direito.'],
      ['Trocar a senha', 'Preencha a senha atual e a nova (mínimo de 8 caracteres) e toque em "Salvar nova senha".'],
      ['Sair', 'Use "Sair" para encerrar a sessão neste aparelho. Faça isso em computadores que outras pessoas usam.'],
    ],
  },
};

export const GUIAS = {
  // ---------------- Entrada ----------------
  entrar: {
    titulo: 'Entrar no Hub',
    temas: [
      { titulo: 'Entrar', resumo: 'Com e-mail e senha', passos: [
        ['Digite o e-mail', 'Use o mesmo e-mail que recebeu o convite.'],
        ['Digite a senha', 'A senha é a que você criou ao abrir o convite.'],
        ['Toque em Entrar', 'Você vai direto para o Início. Se veio de um link de aprovação, abre o conteúdo que estava esperando.'],
      ] },
      { titulo: 'Esqueci a senha', resumo: 'Receber um link para criar outra', passos: [
        ['Toque em "Esqueci minha senha"', 'Fica logo abaixo do botão de entrar.'],
        ['Informe o e-mail', 'Toque em "Enviar link". Mandamos um link para criar uma senha nova.'],
        ['Abra o link e crie a senha', 'O link vale por pouco tempo. Se vencer, peça outro ou fale com a agência.'],
      ] },
    ],
    comum: ['instalar'],
  },
  'recuperar-senha': { titulo: 'Recuperar a senha', temas: [{ titulo: 'Criar uma senha nova', passos: [
    ['Informe o seu e-mail', 'O mesmo que você usa para entrar.'],
    ['Abra o e-mail', 'Procure a mensagem do Hub (veja também o lixo eletrônico) e toque no link.'],
    ['Crie a senha', 'Escolha uma senha com pelo menos 8 caracteres e entre de novo.'],
  ] }] },
  convite: { titulo: 'Aceitar o convite', temas: [{ titulo: 'Criar sua senha', passos: [
    ['Confira o seu nome e e-mail', 'Eles vieram do convite que a agência criou.'],
    ['Crie a senha', 'Pelo menos 8 caracteres, repita e toque em "Criar acesso".'],
    ['Pronto', 'Você entra no Hub. Dica: adicione o Hub à tela do celular para abrir como aplicativo.'],
  ] }], comum: ['instalar'] },
  'redefinir-senha': { titulo: 'Nova senha', temas: [{ titulo: 'Criar a nova senha', passos: [
    ['Digite a nova senha', 'Pelo menos 8 caracteres.'],
    ['Confirme', 'Repita a senha e toque em "Salvar nova senha". Depois entre com ela.'],
  ] }] },
  configurar: { titulo: 'Primeiro acesso', temas: [{ titulo: 'Configurar o Hub', passos: [
    ['Crie a conta da administradora', 'Nome, e-mail e senha de quem vai cuidar do Hub.'],
    ['Entre', 'Depois disso, cadastre os clientes e convide a equipe.'],
  ] }] },

  // ---------------- Equipe e administradora ----------------
  'equipe:home': {
    titulo: 'Início',
    intro: 'O resumo do seu dia: agenda e tudo o que precisa de atenção.',
    temas: [
      { titulo: 'Entender o Início', resumo: 'O que aparece em cada parte', passos: [
        ['Escolha o cliente', 'No seletor acima do "Olá", veja um cliente só ou deixe "Todos os clientes". O Hub lembra a escolha neste aparelho.'],
        ['Leia o resumo', 'A linha abaixo do título conta as tarefas de hoje, as atrasadas e os posts para resolver.'],
        ['Sua agenda', 'Mostra o dia escolhido. Toque num item para abrir a tarefa ou o post.'],
        ['Precisa de atenção', 'Tarefas atrasadas, posts para resolver e o que espera o cliente aprovar. "Ver todas" abre a tela Pendências.'],
      ] },
      { titulo: 'Criar tarefa ou post', resumo: 'Direto pela agenda do dia', passos: [
        ['Escolha o dia', 'Na barra de datas da agenda, toque no dia em que a tarefa ou o post vai acontecer.'],
        ['Toque em "+ Tarefa" ou "+ Post"', 'Os botões ficam na agenda do dia.'],
        ['Preencha e salve', 'Tarefa: título, horário, responsável e se é da equipe ou do cliente. Post: título, formato e data de publicação.'],
        ['Marque quando terminar', 'Use "Marcar como feita" na tarefa. Ela sai da lista de atenção.'],
      ] },
      { titulo: 'Gestor de projetos IA', resumo: 'Pedir por áudio tarefas e posts', admin: true, passos: [
        ['Abra o Gestor', 'Toque no cartão "Gestor de projetos IA" no Início.'],
        ['Fale ou escreva', 'Toque para gravar e diga o que precisa, ou escreva o pedido.'],
        ['Monte o plano', 'Toque em "Montar plano". A IA sugere tarefas e posts.'],
        ['Confira e crie', 'Marque o que quer e toque em "Criar selecionados no Hub". Nada é criado sem você conferir.'],
      ] },
    ],
    comum: ['avisos', 'instalar', 'conta'],
  },
  'equipe:agenda': { titulo: 'Agenda', temas: [
    { titulo: 'Usar a agenda', resumo: 'Um dia por vez', passos: [
      ['Escolha o cliente', 'No seletor do topo, ou "Todos os clientes".'],
      ['Escolha o dia', 'Toque num dia da barra ou em "Escolher o dia". "Voltar para hoje" volta ao dia atual.'],
      ['Abra um item', 'Toque na tarefa ou no post para ver e editar.'],
      ['Marque como feita', 'Tarefas da equipe têm "Marcar como feita". As do cliente só ele marca: você acompanha.'],
      ['Veja o mês', 'No fim da tela, "Ver o mês inteiro no calendário" abre o Calendário.'],
    ] },
  ] },
  'equipe:feed': { titulo: 'Prévia do feed', temas: [
    { titulo: 'Conferir o feed antes de publicar', passos: [
      ['Escolha o cliente', 'O feed é sempre de um cliente só. Se ele tiver mais de um perfil, escolha o perfil.'],
      ['Próximos posts no topo', 'Os posts planejados aparecem primeiro, na ordem em que vão ficar no Instagram.'],
      ['O que já está no perfil', 'Abaixo, as publicações que já estão no Instagram, para ver a combinação de cores e formatos.'],
      ['Abra um post', 'Toque num post para editar, trocar a capa ou ver a situação (Para aprovar, Aprovado, Em ajuste).'],
    ] },
  ] },
  'equipe:resultados': { titulo: 'Resultados', temas: [
    { titulo: 'Ler os resultados', passos: [
      ['Escolha o cliente', 'Os números são do Instagram do cliente escolhido.'],
      ['Escolha o período', 'Os cartões mostram alcance, visualizações, interações, visitas e novos seguidores.'],
      ['Veja as taxas', 'Engajamento, salvamentos e compartilhamentos sobre o alcance: é o que o mercado acompanha.'],
      ['Melhores posts e horários', 'Veja o que funcionou, o melhor dia e o melhor horário para publicar.'],
      ['Relatório', '"Ver estratégia e relatório do período" monta o resumo para enviar ao cliente.'],
    ] },
    { titulo: 'Conectar o Instagram do cliente', admin: true, passos: [
      ['Toque em conectar', 'Use "Conectar o Instagram do cliente". Se você tem a senha, entre com a conta dele.'],
      ['Ou mande o link', '"Copiar link para o cliente autorizar" gera um link para o próprio cliente autorizar.'],
      ['Atualize', 'Depois de conectar, os números chegam todos os dias. "Atualizar agora" busca na hora.'],
    ] },
  ] },
  'equipe:mais': { titulo: 'Mais', temas: [
    { titulo: 'Encontrar as ferramentas', passos: [
      ['Conteúdo', 'Pendências, Calendário, Produção e Edição de vídeo.'],
      ['Clientes', 'Fichas, relatório e estratégia, entregas do mês' + ', propostas e financeiro (administradoras).'],
      ['Configurações', 'Gestor de projetos IA, usuários, configurações da agência, sua conta e sair.'],
    ] },
  ], comum: ['instalar', 'conta'] },
  hoje: { titulo: 'Pendências', temas: [
    { titulo: 'Resolver as pendências', passos: [
      ['Atrasadas ou em risco', 'Primeiro o que passou do prazo ou está perto de passar.'],
      ['Para hoje', 'O que vence hoje. "Concluir" marca como feita.'],
      ['Ajustes pedidos pelos clientes', 'Abra o post, faça o ajuste e envie a nova versão para aprovação.'],
      ['Aguardando aprovação', 'Posts que o cliente ainda não aprovou. Lembre o cliente se estiver perto da data.'],
      ['Reagendar ou pular', '"Reagendar" muda a data. Em rotinas, "Pular esta vez" pula só esta ocorrência.'],
    ] },
    { titulo: 'Criar tarefa', passos: [
      ['Toque em "Nova tarefa"', 'Fica no topo da tela.'],
      ['Preencha', 'Título, cliente, data, horário e responsável.'],
      ['Salve', 'A tarefa aparece na agenda e no Início de quem é responsável.'],
    ] },
  ] },
  calendario: { titulo: 'Calendário', temas: [
    { titulo: 'Ver o mês e a semana', passos: [
      ['Escolha a visualização', 'Mês, Semana ou Lista.'],
      ['Filtre', 'Cliente, perfil, responsável e o que mostrar (publicações, prazos de produção e de aprovação, tarefas). "Mais filtros" mostra dias passados.'],
      ['Navegue', 'Use Anterior e Próximo, ou "Hoje" para voltar.'],
      ['Abra um dia', 'Toque num dia ou num item para abrir o post ou a tarefa.'],
    ] },
    { titulo: 'Datas comemorativas', passos: [
      ['Mostre as datas', 'Ative "Datas comemorativas" nos filtros.'],
      ['Decida', 'Para cada data, veja se vale um post. Você pode ocultar a data se não fizer sentido para o cliente.'],
    ] },
    { titulo: 'Importar planejamento', admin: true, passos: [
      ['Toque em "Importar planejamento"', 'Escolha o cliente e o arquivo CSV (há um modelo para baixar).'],
      ['Confira a prévia', 'O Hub mostra o que é novo, o que já existe e os conflitos. Nada é gravado ainda.'],
      ['Confirme', '"Confirmar importação" grava. Dá para desfazer depois em "Importações anteriores".'],
    ] },
  ] },
  producao: { titulo: 'Produção', temas: [
    { titulo: 'Acompanhar as etapas', passos: [
      ['Uma coluna por etapa', 'Cada post fica na etapa em que está, da ideia até publicado.'],
      ['Prazos', '"Em risco" avisa quando o prazo de produção ou de aprovação está perto.'],
      ['Abra o post', 'Toque no cartão para editar e mudar a etapa.'],
      ['Publicados', 'Ficam escondidos. "Mostrar publicados" mostra de novo.'],
    ] },
  ] },
  conteudo: { titulo: 'Post', temas: [
    { titulo: 'Montar o post', passos: [
      ['Dados', 'Título, formato (post, carrossel, reels, stories), perfil, etapa e data e hora da publicação.'],
      ['Legenda', 'Escreva a legenda. As notas internas não aparecem para o cliente.'],
      ['Arquivos', 'Envie as imagens (no carrossel, na ordem) ou cole o link do vídeo no iCloud. A capa também pode ser enviada.'],
      ['Arte com a marca', '"Criar arte com a marca do cliente" abre o editor com a identidade visual dele.'],
    ] },
    { titulo: 'Enviar para aprovação', passos: [
      ['Confira tudo', 'Arquivos, legenda e data. Aguarde o envio dos arquivos terminar.'],
      ['Toque em "Enviar para aprovação"', 'O cliente recebe o conteúdo no Hub dele.'],
      ['Avise o cliente', 'Use "Abrir no WhatsApp" ou "Copiar mensagem" para mandar o link.'],
      ['Ajustes', 'Se o cliente pedir ajuste, o pedido aparece aqui. Ajuste e toque em "Enviar nova versão para aprovação".'],
    ] },
    { titulo: 'Programar no Instagram', passos: [
      ['Conecte o Instagram', 'O Instagram do cliente precisa estar conectado em Resultados.'],
      ['Escolha dia e hora', 'Em "Aprovação e publicação", defina a data e a hora (horário de Brasília).'],
      ['Confirme', '"Confirmar programação". O post sai em até 10 minutos depois do horário.'],
      ['Mudou de ideia?', '"Cancelar publicação" ou "Desfazer programação" antes do horário.'],
    ] },
    { titulo: 'Arquivar', passos: [
      ['Toque em "Arquivar"', 'O post sai do calendário e das listas.'],
      ['Os arquivos ficam', 'Imagens e vídeos continuam guardados.'],
    ] },
  ] },
  arte: { titulo: 'Arte do post', temas: [
    { titulo: 'Criar a arte com a marca', passos: [
      ['Escreva os slides', 'Faça um pedido e toque em "Escrever com IA", ou "Adicionar slide" para escrever você mesma.'],
      ['Ajuste cada slide', 'Texto, tipo, tamanho, foto e enquadramento. *Entre asteriscos* fica na cor de destaque.'],
      ['Salve o rascunho', '"Salvar rascunho" guarda sem mexer no post.'],
      ['Leve para o post', '"Salvar imagens no post" coloca as artes no post. A legenda sugerida pode ir junto.'],
    ] },
  ] },
  marca: { titulo: 'Identidade visual', temas: [
    { titulo: 'Cadastrar a identidade', passos: [
      ['Cores', 'Monte a paleta: fundo, títulos, texto e destaque.'],
      ['Fontes', 'Escolha as fontes ou envie a fonte da marca (.ttf, .otf, .woff).'],
      ['Logos', 'Envie a logo para fundos claros e, se tiver, a versão para fundos escuros.'],
      ['Modelos validados', 'Crie pelo menos 3 modelos de post. A IA e o editor de arte seguem esses modelos.'],
      ['Salve', '"Salvar identidade visual".'],
    ] },
  ] },
  clientes: { titulo: 'Clientes', temas: [
    { titulo: 'Cadastrar e abrir clientes', passos: [
      ['Novo cliente', 'Toque em "Novo cliente" e informe o nome.'],
      ['Abra a ficha', 'Toque no cliente para ver contatos, perfis, rotinas, acessos e materiais.'],
      ['Inativos', 'Cliente inativo sai das listas, mas o histórico fica guardado.'],
    ] },
  ] },
  'clientes:detail': { titulo: 'Ficha do cliente', temas: [
    { titulo: 'Contato e escopo', passos: [
      ['Editar', 'Em "Contato e escopo", toque em Editar.'],
      ['Contato principal', 'Nome, e-mail e WhatsApp de quem aprova.'],
      ['Escopo', 'Pacote mensal e peças por mês. Isso alimenta as Entregas do mês.'],
    ] },
    { titulo: 'Perfis e rotinas', passos: [
      ['Perfis de publicação', 'Cadastre cada perfil do cliente com uma cor. A cor aparece no calendário.'],
      ['Rotinas recorrentes', '"Nova rotina": tarefas que se repetem (ex.: Stories do dia), com dias da semana e responsável.'],
      ['Mostrar ao cliente', 'Marque "Mostrar na agenda do cliente" quando a rotina for dele.'],
    ] },
    { titulo: 'Acessos do cliente', passos: [
      ['Convidar', 'Em "Acessos do cliente", toque em "Convidar" com nome e e-mail.'],
      ['Envie o link', 'Copie o link de convite ou mande pelo WhatsApp.'],
      ['Nova senha', 'Se o cliente esquecer, gere um "Link de nova senha".'],
    ] },
    { titulo: 'Marca, arquivos, planos e apresentações', passos: [
      ['Identidade visual', 'Cores, fontes, logo e modelos de post do cliente.'],
      ['Arquivos da marca', 'Logos, manuais, fontes e fotos de referência para a equipe baixar.'],
      ['Planos e apresentações', 'Envie o plano de conteúdo e as apresentações. Você escolhe o que o cliente vê.'],
    ] },
  ] },
  agendacliente: { titulo: 'Relatório e estratégia', temas: [
    { titulo: 'Montar o relatório do período', passos: [
      ['Escolha o período', 'Semana, Mês ou um período de até 62 dias.'],
      ['Navegue pelas partes', 'Visão geral, dia a dia, calendário, prévia do feed, resultados e estratégia.'],
      ['Leitura rápida', 'A IA resume pilares, etapas do funil e o equilíbrio dos posts.'],
      ['Envie', '"Copiar resumo" para WhatsApp ou e-mail, "Imprimir ou salvar PDF" ou "Baixar planilha (CSV)".'],
      ['Como o cliente vê', 'Confira a tela exatamente como o cliente vai ver.'],
    ] },
  ] },
  entregas: { titulo: 'Entregas do mês', temas: [
    { titulo: 'Conferir as entregas', passos: [
      ['Escolha o mês', 'Use "Mês anterior" e "Próximo mês".'],
      ['Compare', 'Contratado, previstas, aprovadas e publicadas, por cliente.'],
      ['Link da publicação', 'Salve o link de cada post publicado. Ele fica como comprovante.'],
    ] },
  ] },
  edicao: { titulo: 'Edição de vídeo', temas: [
    { titulo: 'Pedir uma edição', passos: [
      ['Novo pedido', 'Toque em "Novo pedido" e dê um nome.'],
      ['Onde está o vídeo', 'Informe a pasta do vídeo bruto no iCloud Drive, o cliente e, se quiser, o post.'],
      ['Instruções', 'Velocidade e o que deve ser feito (opcional).'],
      ['Peça ao Claude', 'No computador da agência, peça ao Claude para editar os vídeos pendentes do Hub.'],
      ['Pronto', 'O vídeo final volta com o link. Se você escolheu um post, o link vai direto para ele.'],
    ] },
  ] },
  usuarios: { titulo: 'Usuários e acessos', temas: [
    { titulo: 'Convidar alguém', passos: [
      ['Convidar pessoa', 'Toque em "Convidar pessoa".'],
      ['Nível de acesso', 'Administradora vê tudo. Equipe vê os clientes atribuídos. Cliente vê só a empresa dele.'],
      ['Empresa e contas', 'Para cliente, escolha a empresa. Para equipe, marque as contas atribuídas.'],
      ['Envie o convite', 'Copie o link ou mande pelo WhatsApp. A pessoa cria a própria senha.'],
    ] },
    { titulo: 'Desativar ou excluir', passos: [
      ['Editar', 'Toque em Editar ao lado da pessoa.'],
      ['Desativar', 'Desmarque "Acesso ativo": ela não entra mais, e o histórico fica.'],
      ['Excluir', '"Excluir usuário" remove o acesso de vez. Use só se tiver certeza.'],
    ] },
  ] },
  marketing: { titulo: 'IA da agência', temas: [
    { titulo: 'Pedir ideias para a IA', passos: [
      ['Escolha o cliente', 'A IA usa a orientação e a marca desse cliente.'],
      ['Faça o pedido', 'Ex.: "Planeje a próxima semana de conteúdo". Ou toque em "Planejar próxima semana".'],
      ['Leve para a produção', '"Criar ideias na produção" transforma as ideias em posts para trabalhar.'],
      ['Guarde a orientação', '"Salvar na base do cliente" deixa a orientação para os próximos planejamentos.'],
    ] },
  ] },
  assistente: { titulo: 'Gestor de projetos IA', temas: [
    { titulo: 'Pedir por áudio', passos: [
      ['Escolha o cliente', 'Ou deixe sem cliente para tarefas internas.'],
      ['Grave ou escreva', 'Toque para falar e toque de novo para parar. O texto aparece para você conferir.'],
      ['Montar plano', 'A IA separa em tarefas e posts, com data e horário.'],
      ['Confira cada item', 'Ajuste título, roteiro, legenda e data. Descarte o que não quiser.'],
      ['Crie', '"Criar selecionados no Hub". Os pedidos anteriores ficam guardados abaixo.'],
    ] },
  ] },
  propostas: { titulo: 'Propostas e contratos', temas: [
    { titulo: 'Criar e enviar', passos: [
      ['Criar proposta', 'Escolha o cliente, dê um título e envie o arquivo .html da proposta.'],
      ['Gere o link', '"Gerar link de assinatura". Se quiser, exija um código no e-mail do responsável antes de assinar.'],
      ['Envie', '"Enviar pelo WhatsApp" ou "Copiar link".'],
      ['Acompanhe', 'A situação muda sozinha: enviada, aberta pelo cliente, aprovada e assinada.'],
    ] },
    { titulo: 'Depois da assinatura', passos: [
      ['Evidências', 'Veja data, hora, aparelho, IP e a assinatura registrada.'],
      ['Certificado', 'Baixe o "Certificado de evidências (PDF)" para guardar.'],
      ['Nova versão ou arquivar', '"Enviar nova versão" se algo mudar. "Arquivar" tira da lista.'],
    ] },
  ] },
  'propostas:detail': { titulo: 'Proposta', temas: [
    { titulo: 'Enviar e acompanhar', passos: [
      ['Arquivo', 'Confira o arquivo da proposta ou envie uma nova versão.'],
      ['Link de assinatura', '"Gerar link de assinatura" e envie pelo WhatsApp ou copie.'],
      ['Histórico', 'Cada abertura, código enviado e assinatura fica registrado com data e hora.'],
      ['Evidências', 'Depois de assinada, baixe o certificado em PDF.'],
    ] },
  ] },
  'planos:detail': { titulo: 'Plano', temas: [
    { titulo: 'Configurar o plano', passos: [
      ['Configurar', 'Título, período e se fica "Visível para o cliente" ou "Só para a equipe".'],
      ['Trocar o arquivo', 'Envie um novo .html quando o plano mudar. As marcações já feitas continuam.'],
      ['Acompanhamento', 'As marcações do plano ficam salvas para todos. "Zerar acompanhamento" apaga todas.'],
    ] },
  ] },
  'apresentacoes:detail': { titulo: 'Apresentação', temas: [
    { titulo: 'Publicar e compartilhar', passos: [
      ['Nova versão', 'Envie a versão do cliente (.html) e, se quiser, a versão completa da agência.'],
      ['Publicar', '"Publicar no Hub". Confira com "Conferir a versão do cliente".'],
      ['Link privado', 'Copie o endereço do cliente ou "Enviar no WhatsApp". A imagem de compartilhamento aparece na prévia do link.'],
      ['Desativar ou arquivar', '"Desativar link" para o link parar de abrir. "Arquivar" desliga todos.'],
    ] },
  ] },
  conectores: { titulo: 'Conectar assistente de IA', temas: [
    { titulo: 'Criar uma chave', passos: [
      ['Nova chave', 'Dê um nome para lembrar onde vai usar e escolha a permissão.'],
      ['Copie na hora', 'A chave aparece uma única vez. Cole só no app do assistente.'],
      ['Conecte', 'Siga "Como conectar" do assistente (Muse ou Claude) e cole o endereço.'],
      ['Revogue se precisar', 'Desconfiou de algo? "Revogar" e o acesso para na hora.'],
    ] },
  ] },
  agencia: { titulo: 'Configurações da agência', temas: [
    { titulo: 'Personalizar o Hub', passos: [
      ['Nome', 'Nome da agência, nome curto e nome do Hub. Aparecem no topo e no app do celular.'],
      ['Contato', 'E-mail, WhatsApp (com DDI e DDD) e site.'],
      ['Marca', 'Cor principal, cor de destaque e o símbolo ou logo.'],
      ['Salve', '"Salvar configurações". O Hub atualiza para todos.'],
    ] },
  ] },
  financeiro: {
    titulo: 'Financeiro',
    intro: 'Caixa, resultado, metas e lançamentos. Só administradoras veem.',
    temas: [
      { titulo: 'Hoje', resumo: 'As 5 perguntas do dia', parte: ['hoje'], passos: [
        ['Quanto posso usar hoje', 'É a folga: saldo das contas menos o dinheiro protegido e o piso de caixa.'],
        ['Vou ficar sem caixa', 'O menor saldo previsto nas próximas 13 semanas e em que dia.'],
        ['O mês está dando lucro', 'Receita do mês menos custos, pelo mês do serviço.'],
        ['Distância da meta', 'Compara com a curva da Jornada.'],
        ['Decisões e dados', 'Alertas com o que fazer. "Estimativa parcial" quer dizer que faltam dados: veja a lista no fim.'],
      ] },
      { titulo: 'Lançar algo', resumo: 'O botão "Lançar" (no celular, o +)', passos: [
        ['Toque em "Lançar"', 'No computador fica no topo. No celular, é o botão + no canto de baixo.'],
        ['Diga o que aconteceu', 'Paguei uma despesa, recebi de um cliente, vendi, tenho uma conta a pagar, despesa que se repete todo mês, transferi entre contas ou coloquei ou tirei dinheiro meu.'],
        ['Preencha o pedido', 'Valor, conta, data e, quando fizer sentido, cliente e categoria.'],
        ['Confira o efeito', 'O quadro mostra o caixa agora, o caixa futuro, o resultado e o que fica em aberto.'],
        ['Registrar', 'Se a internet cair, toque de novo: o Hub não lança duas vezes.'],
      ] },
      { titulo: 'Contas e extrato', resumo: 'Banco, saldo e conferência', parte: ['contas'], passos: [
        ['Cadastre a conta', '"Nova conta" com o saldo inicial e a data desse saldo.'],
        ['Veja o extrato', 'Toque na conta. Cada linha mostra o saldo depois do movimento.'],
        ['Confira com o banco', 'Marque "Conferido" quando o movimento aparecer no extrato do banco.'],
        ['Compare o saldo', 'Em "Saldo no app do banco", digite o valor e toque em "Comparar". O Hub mostra a diferença.'],
        ['Corrigir', 'Transferências e aportes têm "Desfazer". Nada é apagado: o Hub registra um estorno.'],
      ] },
      { titulo: 'A receber', resumo: 'Mensalidades e cobranças', parte: ['receber'], passos: [
        ['Escolha o mês', 'Use as setas ao lado do mês.'],
        ['Recebeu?', 'Toque em "Recebi": data, valor, forma e em qual conta entrou. "Cobrança avulsa" cria uma cobrança fora da mensalidade.'],
        ['Pagamento parcial', 'Desmarque "Quitar" para registrar só uma parte. O resto continua em aberto.'],
        ['Lembrar o cliente', '"Lembrar" abre o WhatsApp com a mensagem pronta e a chave Pix.'],
        ['Editar ou desfazer', 'Toque no nome para editar, cancelar ou desfazer um recebimento.'],
      ] },
      { titulo: 'Despesas', parte: ['despesas'], passos: [
        ['Nova despesa', 'Toque em "Nova despesa": valor, vencimento e categoria. Se já pagou, marque "Já paguei".'],
        ['Paguei', 'Quando pagar uma despesa em aberto, toque em "Paguei" e escolha de qual conta saiu.'],
        ['Por categoria', 'O quadro mostra para onde foi o dinheiro no mês.'],
      ] },
      { titulo: 'Despesa recorrente', resumo: 'Aluguel, contador, internet: aparece todo mês', parte: ['despesas'], passos: [
        ['Toque em "Despesa recorrente"', 'Fica na aba Despesas. Também dá para marcar "Repete todo mês" dentro de "Nova despesa" ou usar "Lançar" › "Despesa que se repete todo mês".'],
        ['Preencha', 'Descrição, valor, categoria e o primeiro vencimento. O dia desse vencimento vale para todos os meses.'],
        ['Até quando', 'Escolha o último mês, ou deixe "Sem data para acabar".'],
        ['Aparece sozinha', 'A despesa entra em Despesas todo mês, marcada "todo mês". Quando pagar, toque em "Paguei" naquele mês.'],
        ['Mudar ou parar', 'Abra "Despesas recorrentes" no topo da aba: "Editar" muda o valor daqui para frente e "Encerrar" para as próximas.'],
      ] },
      { titulo: 'Visão do mês', parte: ['geral'], passos: [
        ['Os números do mês', 'Entradas, saídas, a receber e atrasados.'],
        ['Gráfico', 'Entradas e saídas mês a mês. Toque numa barra para ver o mês.'],
        ['Categorias', 'Para onde foi o dinheiro.'],
      ] },
      { titulo: 'Resultado x caixa', parte: ['resultado'], passos: [
        ['Resultado', 'Receita e custos pelo mês do serviço, mesmo que o dinheiro entre depois.'],
        ['Caixa', 'O que de fato entrou e saiu das contas no mês.'],
        ['Filtre por cliente', 'Veja quanto cada cliente deu de resultado.'],
      ] },
      { titulo: '13 semanas', parte: ['semanas'], passos: [
        ['Semana a semana', 'Saldo de abertura, entradas, saídas e fechamento previstos.'],
        ['Simule', 'Toque nos botões: maior cliente pagando 30 ou 60 dias depois, perder o maior cliente, atrasados pagando.'],
        ['Nada muda', 'A simulação não cria lançamentos. É só para decidir.'],
      ] },
      { titulo: 'Mensalidades e fixos', parte: ['fixos'], passos: [
        ['Nova mensalidade', 'Toque em "Nova mensalidade": cliente, valor, dia da cobrança e quando começa.'],
        ['Todo mês sozinho', 'O Hub cria a cobrança de cada mês. "Nova despesa recorrente" funciona igual para os custos.'],
        ['Renovação', 'Perto do fim do contrato, a tela Hoje pergunta se renovou ou não. A resposta muda a previsão.'],
        ['Encerrar', 'Abra a mensalidade e toque em "Encerrar" para parar as próximas cobranças.'],
      ] },
      { titulo: 'Apps e ferramentas', parte: ['apps'], passos: [
        ['Adicionar app', 'Nome, valor, se é mensal ou anual e o dia da cobrança.'],
        ['Custo total', 'Veja quanto os apps custam por mês e por ano.'],
        ['Paguei', 'Marque cada cobrança quando pagar.'],
      ] },
      { titulo: 'Simulador de preço', parte: ['simulador'], passos: [
        ['Como sua empresa está hoje', 'Escolha o regime (MEI, Simples, Lucro Presumido).'],
        ['Monte o preço', '"Montar pelos custos" (horas, custos e margem) ou "Já sei quanto quero receber".'],
        ['Compare', 'O simulador mostra o preço com os impostos de 2027 em cada regime.'],
        ['Use o valor', '"Criar mensalidade com este valor" leva direto para o cadastro.'],
      ] },
      { titulo: 'Jornada', resumo: 'Metas de 2027 a 2031', parte: ['jornada'], passos: [
        ['Importe a curva', 'Cole o CSV das metas. O Hub mostra a prévia antes de gravar.'],
        ['Versões', 'A primeira fica congelada. Mudanças viram uma revisão, sem apagar a original.'],
        ['Leia o gráfico', 'Meta, realizado e carteira. Troque a medida e o ano nos seletores.'],
        ['Simule uma venda', 'Informe o valor e o mês: o gráfico mostra a carteira com a venda nova.'],
      ] },
      { titulo: 'Configurações', parte: ['config'], passos: [
        ['Piso de caixa', 'O mínimo que você quer sempre na conta.'],
        ['Dinheiro protegido', 'Cadastre o que não é seu para gastar: verba de mídia de cliente, impostos guardados, reservas.'],
        ['Importar a carteira', 'Cole os contratos. Na prévia, escolha criar, manter, corrigir ou ignorar cada linha.'],
      ] },
    ],
  },
  'cliente:approval': { titulo: 'Conteúdo para aprovação', temas: [
    { titulo: 'Como o cliente vê', passos: [
      ['Visualização', 'Esta é a tela que o cliente vê para aprovar.'],
      ['Decisão do cliente', 'Ele aprova ou pede ajuste. O pedido aparece no post e nas Pendências.'],
    ] },
  ] },

  // ---------------- Cliente ----------------
  'c:cliente:home': {
    titulo: 'Início',
    intro: 'Aqui você aprova os conteúdos e acompanha o que a agência está fazendo.',
    temas: [
      { titulo: 'Aprovar conteúdos', resumo: 'O que está esperando você', passos: [
        ['Veja o que está pendente', 'A frase abaixo do "Olá" diz quantos conteúdos esperam a sua aprovação.'],
        ['Abra um conteúdo', 'Em "Para aprovar", toque no cartão para ver a peça e a legenda.'],
        ['Aprove ou peça ajuste', 'Dentro do conteúdo: "Aprovar conteúdo" ou "Solicitar ajuste".'],
        ['Vários de uma vez', 'Com mais de um pendente aparece "Aprovar todos". Use só se já viu todos.'],
        ['Já vistos', 'O que você já aprovou ou pediu ajuste fica abaixo, para consultar.'],
      ] },
      { titulo: 'Sua agenda e seus planos', passos: [
        ['Agenda', 'Mostra o que é seu para fazer e os posts dos próximos dias.'],
        ['Marque o que fez', 'Toque em "Marcar como feita" quando terminar uma tarefa sua.'],
        ['Planos', 'O plano de conteúdo enviado pela agência fica aqui. Toque para abrir.'],
      ] },
    ],
    comum: ['avisos', 'instalar', 'conta'],
  },
  'c:cliente:approval': { titulo: 'Aprovar conteúdo', temas: [
    { titulo: 'Aprovar ou pedir ajuste', passos: [
      ['Veja a peça', 'Role para ver a capa, as imagens do carrossel ou o vídeo.'],
      ['Leia a legenda', 'Toque em "Ler legenda completa" para ver o texto todo.'],
      ['Gostou? Aprove', 'Toque em "Aprovar conteúdo" e depois em "Confirmar aprovação". Fica registrado com data e hora.'],
      ['Quer mudar algo?', 'Toque em "Solicitar ajuste", conte o que quer mudar e toque em "Enviar pedido".'],
      ['Comentários', 'Para tirar uma dúvida sem pedir ajuste, escreva em "Comentários".'],
    ] },
  ] },
  'c:agenda': { titulo: 'Agenda', temas: [
    { titulo: 'Usar a sua agenda', passos: [
      ['Escolha o dia', 'Toque num dia da barra ou em "Escolher o dia". "Voltar para hoje" volta ao dia atual.'],
      ['Para você fazer', 'Tarefas que são suas. Toque em "Marcar como feita" quando terminar.'],
      ['Orientações', 'Se a tarefa tiver orientações, toque em "Ver orientações".'],
      ['Para você aprovar', 'Os posts esperando sua aprovação. Toque para abrir.'],
    ] },
  ] },
  'c:feed': { titulo: 'Prévia do feed', temas: [
    { titulo: 'Ver como o perfil vai ficar', passos: [
      ['Próximos posts no topo', 'Os posts planejados aparecem primeiro, na ordem em que vão entrar no Instagram.'],
      ['O que já está no perfil', 'Abaixo, as publicações que já estão no seu Instagram.'],
      ['Situação', 'Cada post mostra se está para aprovar, aprovado ou em ajuste. Toque para abrir.'],
    ] },
  ] },
  'c:resultados': { titulo: 'Resultados', temas: [
    { titulo: 'Entender os seus números', passos: [
      ['Período', 'Escolha o período. Os números vêm do seu Instagram, atualizados todos os dias.'],
      ['Alcance e visualizações', 'Quantas contas viram e quantas vezes os posts foram vistos.'],
      ['Interações e seguidores', 'Curtidas, comentários, salvamentos, compartilhamentos e novos seguidores.'],
      ['O que funcionou', 'Melhores posts, melhor dia e melhor horário para publicar.'],
    ] },
  ] },
  'c:financeiro:faturas': { titulo: 'Faturas', temas: [
    { titulo: 'Pagar uma fatura', passos: [
      ['Em aberto', 'Aqui ficam as faturas com valor e vencimento.'],
      ['Pagar com Pix', 'Toque em "Pagar com Pix" e em "Copiar chave".'],
      ['Pague no banco', 'Abra o app do seu banco, cole a chave e confira o valor.'],
      ['Confirmação', 'A agência confirma o recebimento e a fatura aparece como paga.'],
    ] },
  ] },
  'c:planos:detail': { titulo: 'Plano', temas: [
    { titulo: 'Acompanhar o plano', passos: [
      ['Leia o plano', 'É o planejamento que a agência preparou para o período.'],
      ['Marque o andamento', 'As marcações ficam salvas na hora para você e para a agência.'],
      ['Sem internet?', 'Se aparecer aviso de que não salvou, confira a internet e marque de novo.'],
    ] },
  ] },
};
