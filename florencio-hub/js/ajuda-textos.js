// Textos da ajuda passo a passo. Chave = tela (alvo do roteador); "c:" = versão do cliente.
// Cada assunto: { titulo, resumo, passos: [[título, texto, alvo?, dica?]], admin?, parte? (abas do assunto) }.
// Alvo = onde o quadro aparece: seletor CSS, "|texto" exige esse texto, "@seletor" destaca o bloco em volta,
// " || " separa opções (vale a primeira visível). Sem alvo, o balão aparece no centro.
// Escreva com as mesmas palavras dos botões da tela e sem nomes de clientes reais.

const MH = '.mh-me';
const CLI = 'select[name=cliente]';
const AGENDA_DIAS = '.ad-strip';
const FIN_MES = '.fin-month';
const FIN_LANCAR = '.fin-head .btn-primary|Lançar || .fab';

export const COMUM = {
  instalar: {
    titulo: 'Usar como aplicativo',
    resumo: 'Atalho na tela do celular, do iPad ou do computador',
    passos: [
      ['iPhone e iPad', 'Abra o Hub no Safari, toque em Compartilhar (o quadrado com a seta para cima) e depois em "Adicionar à Tela de Início".', null, 'No iPhone, os avisos só chegam quando o Hub é aberto por esse atalho.'],
      ['Android', 'No Chrome, toque no menu ⋮ e escolha "Instalar app" ou "Adicionar à tela inicial".'],
      ['Windows e Mac', 'No Chrome ou no Edge, clique no ícone de instalar no fim da barra de endereço. O Hub abre numa janela própria, como um programa.'],
      ['Pronto', 'Abra o Hub pelo ícone novo. Você continua conectada e tudo funciona igual ao navegador.'],
    ],
  },
  avisos: {
    titulo: 'Avisos no celular',
    resumo: 'Saber na hora quando algo novo chega',
    passos: [
      ['Abra a sua conta', 'Toque no seu ícone, aqui no canto superior direito.', MH],
      ['Ative os avisos', 'Na janela que abre, em "Avisos no celular", toque para ativar e permita as notificações quando o aparelho perguntar.'],
      ['No iPhone e iPad', 'Primeiro adicione o Hub à Tela de Início e abra por lá. Só assim o iPhone deixa o Hub mandar avisos.'],
    ],
  },
  conta: {
    titulo: 'Trocar senha e sair',
    resumo: 'Minha conta',
    passos: [
      ['Abra a sua conta', 'Toque no seu ícone, aqui no canto superior direito.', MH],
      ['Trocar a senha', 'Na janela que abre, preencha a senha atual e a nova (mínimo de 8 caracteres) e toque em "Salvar nova senha".'],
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
        ['Digite o e-mail', 'Use o mesmo e-mail que recebeu o convite.', 'input[name=email]'],
        ['Digite a senha', 'A senha é a que você criou ao abrir o convite.', 'input[name=password]'],
        ['Toque em Entrar', 'Você vai direto para o Início. Se veio de um link de aprovação, abre o conteúdo que estava esperando.', '.auth-box button[type=submit]'],
      ] },
      { titulo: 'Esqueci a senha', resumo: 'Receber um link para criar outra', passos: [
        ['Toque em "Esqueci minha senha"', 'Fica logo abaixo do botão de entrar.', '.auth-box a|Esqueci || .auth-box button|Esqueci'],
        ['Informe o e-mail', 'Toque em "Enviar link". Mandamos um link para criar uma senha nova.'],
        ['Abra o link e crie a senha', 'O link vale por pouco tempo. Se vencer, peça outro ou fale com a agência.'],
      ] },
    ],
    comum: ['instalar'],
  },
  'recuperar-senha': { titulo: 'Recuperar a senha', temas: [{ titulo: 'Criar uma senha nova', passos: [
    ['Informe o seu e-mail', 'O mesmo que você usa para entrar.', 'input[name=email]'],
    ['Toque em "Enviar link"', 'Mandamos a mensagem na hora.', '.auth-box button[type=submit]'],
    ['Abra o e-mail', 'Procure a mensagem do Hub (veja também o lixo eletrônico), toque no link e crie a senha nova.'],
  ] }] },
  convite: { titulo: 'Aceitar o convite', temas: [{ titulo: 'Criar sua senha', passos: [
    ['Crie a senha', 'Pelo menos 8 caracteres.', '.auth-box input[type=password]'],
    ['Confirme', 'Repita a senha e toque em "Criar acesso".', '.auth-box button[type=submit]'],
    ['Pronto', 'Você entra no Hub. Dica: adicione o Hub à tela do celular para abrir como aplicativo.'],
  ] }], comum: ['instalar'] },
  'redefinir-senha': { titulo: 'Nova senha', temas: [{ titulo: 'Criar a nova senha', passos: [
    ['Digite a nova senha', 'Pelo menos 8 caracteres.', '.auth-box input[type=password]'],
    ['Confirme', 'Repita a senha e toque em "Salvar nova senha". Depois entre com ela.', '.auth-box button[type=submit]'],
  ] }] },
  configurar: { titulo: 'Primeiro acesso', temas: [{ titulo: 'Configurar o Hub', passos: [
    ['Crie a conta da administradora', 'Nome, e-mail e senha de quem vai cuidar do Hub.', '.auth-box form'],
    ['Entre', 'Depois disso, cadastre os clientes e convide a equipe.', '.auth-box button[type=submit]'],
  ] }] },

  // ---------------- Equipe e administradora ----------------
  'equipe:home': {
    titulo: 'Início',
    intro: 'O resumo do seu dia: agenda e tudo o que precisa de atenção.',
    temas: [
      { titulo: 'Entender o Início', resumo: 'O que aparece em cada parte', passos: [
        ['Escolha o cliente', 'Veja um cliente só ou deixe "Todos os clientes". O Hub lembra a escolha neste aparelho.', CLI],
        ['Leia o resumo', 'Esta linha conta as tarefas de hoje, as atrasadas e os posts para resolver.', '#main .appr-head > p.muted'],
        ['Sua agenda', 'Mostra o dia escolhido. Toque num item para abrir a tarefa ou o post.', '.eq-agenda'],
        ['Precisa de atenção', 'Tarefas atrasadas, posts para resolver e o que espera o cliente aprovar. "Ver todas" abre a tela Pendências.', '.eq-att'],
      ] },
      { titulo: 'Navegar pelos dias', resumo: 'A agenda um dia por vez', passos: [
        ['Barra de dias', 'Toque num dia para ver o que tem nele. As setas mostram os dias anteriores e os próximos.', AGENDA_DIAS],
        ['Voltar para hoje', 'Volta para o dia de hoje de qualquer lugar.', 'button|Voltar para hoje || .ad-nav'],
        ['Marque o que fez', 'Toque no círculo da tarefa para marcar como feita. As do cliente só ele marca.', '.ad-sec .ag-list || .ad-sec'],
        ['Criar tarefa ou post', 'Use "Novo conteúdo" ou "Tarefa" no Calendário ou nas Pendências. Num dia vazio, a agenda mostra "+ Tarefa" e "+ Post".', '.ad-add || .eq-agenda'],
      ] },
      { titulo: 'Radar do mercado', resumo: 'Notícias do dia às 9h e às 14h', admin: true, passos: [
        ['O radar', 'Às 9h e às 14h o Hub busca novidades da Meta, do Google, de IA e do mercado de marketing e resume cada uma. A lista é só de hoje: no dia seguinte começa do zero.', '.radar'],
        ['Panorama e ideias', 'O resumo do dia e ideias práticas para aplicar nesta semana.', '.radar-pan || .radar-empty || .radar'],
        ['Filtre', 'Lançamento, Atualização, Tecnologia, Estratégia ou Alerta (erros, golpes e mudanças de regra).', '.radar-chips || .radar'],
        ['Leia a notícia', 'Toque no título para abrir a matéria no site da fonte. "Nova à tarde" marca o que chegou às 14h.', '.radar-item || .radar'],
        ['Recolher', 'A seta recolhe o painel. O Hub lembra a escolha neste aparelho.', '.radar-tools .icon-btn || .radar'],
      ] },
      { titulo: 'Gestor de projetos IA', resumo: 'Pedir por áudio tarefas e posts', admin: true, passos: [
        ['Abra o Gestor', 'Toque neste cartão.', '.as-cta'],
        ['Fale ou escreva', 'Toque para gravar e diga o que precisa, ou escreva o pedido.'],
        ['Monte o plano', 'Toque em "Montar plano". A IA sugere tarefas e posts.'],
        ['Confira e crie', 'Marque o que quer e toque em "Criar selecionados no Hub". Nada é criado sem você conferir.'],
      ] },
    ],
    comum: ['avisos', 'instalar', 'conta'],
  },
  'equipe:agenda': { titulo: 'Agenda', temas: [
    { titulo: 'Usar a agenda', resumo: 'Um dia por vez', passos: [
      ['Escolha o cliente', 'Um cliente só ou "Todos os clientes".', CLI],
      ['Escolha o dia', 'Toque num dia da barra. As setas mostram mais dias.', AGENDA_DIAS],
      ['Voltar para hoje', 'Volta para o dia atual.', 'button|Voltar para hoje || .ad-nav'],
      ['Tarefas e posts do dia', 'Toque no item para abrir. Toque no círculo para marcar a tarefa como feita; as do cliente só ele marca.', '.ad-sec'],
      ['Veja o mês', '"Ver o mês inteiro no calendário" abre o Calendário.', 'a|Ver o mês inteiro'],
    ] },
  ] },
  inteligencia: { titulo: 'Radar de Inteligência', temas: [
    { titulo: 'Montar e seguir minha rotina', passos: [
      ['Responda 4 perguntas', 'Que horas começa, que horas para, os dias de trabalho e os dias de gravação. O Hub monta a semana para você.', '.ri-invite || .ri-wk || .ri-blank'],
      ['Um passo por vez', 'Em "Agora" aparece só o próximo passo. Toque em Feito e o seguinte sobe.', '.ri-now || .ri-check || .ri-blank'],
      ['Não deu agora?', '"Deixar para depois" manda o passo para o fim do dia. O que ficar aberto volta no dia seguinte.', '.ri-na || .ri-now || .ri-blank'],
      ['Ajuste quando quiser', '"Ajustar minha rotina" muda horários, nomes e dias. Vale já para hoje.', '.ri-wk || .ri-blank'],
    ] },
    { titulo: 'Ler o relatório do dia', passos: [
      ['Manhã e tarde', 'O da manhã monta o plano do dia. O da tarde lê o da manhã, vê o que mudou e traz só o que é novo.', '.ri-nav .seg'],
      ['Outros dias', 'Use as setas ou toque na data para ver relatórios antigos.', '.ri-day'],
      ['Relatório completo', 'Em Meu dia, toque para abrir o resumo, o foco da direção, os números e as tendências.', '.ri-full || .ri-tabs || .ri-blank'],
      ['Notícias', 'Cada notícia tem fonte, link e data. O que não tinha fonte conferida ficou de fora.', '.ri-tabs button|Notícias || .ri-blank'],
      ['Limitações', 'No fim do relatório completo, o Radar diz o que faltou e o que não conseguiu confirmar.', '.ri-full || .ri-tabs || .ri-blank'],
    ] },
    { titulo: 'Usar uma sugestão', passos: [
      ['Abra Clientes', 'O plano de cada cliente, com filtros por cliente e por tipo.', '.ri-tabs button|Clientes || .ri-blank'],
      ['Toque na sugestão', 'Ela abre com gancho, roteiro, legenda e direção criativa.', '.ri-sug || .ri-tabs button|Clientes || .ri-blank'],
      ['Criar tarefa ou Adicionar ao calendário', 'Viram tarefa na Agenda ou post na etapa Ideia. Nada é publicado no Instagram, e a mesma sugestão nunca é criada duas vezes.', '.ri-acts || .ri-sug || .ri-tabs || .ri-blank'],
      ['Aprovar, salvar ou descartar', 'Ao descartar, conte o motivo: o Radar deixa de insistir naquela ideia.', '.ri-dec || .ri-sug || .ri-tabs || .ri-blank'],
    ] },
    { titulo: 'Horários, clientes e gasto', passos: [
      ['Configurar', 'Pause, mude os horários, escolha os clientes e veja o consumo do mês.', '.ri-cfg'],
      ['Limite do mês', 'Ao chegar no limite em dólar, nenhuma geração nova começa até o mês virar ou você aumentar o valor.', '.ri-cfg'],
      ['Atualizar', 'Refaz a edição de hoje sem apagar o que você já decidiu.', '.ri-update || .ri-nav'],
    ] },
  ] },
  colaboradores: { titulo: 'Colaboradores', temas: [
    { titulo: 'Ver o que a equipe trouxe', passos: [
      ['O que chegou', 'Com a rotina ligada, a equipe deixa aqui relatórios e ideias de cada cliente. O plano do dia sai no Radar de Inteligência.', '.page-head'],
      ['Leia e decida', 'Toque para abrir. "Aprovar" e "Não gostei" ensinam a equipe. Os posts só entram na Produção quando você confere e cria.', '.dia-item || .dia-wait || .dia-nav'],
      ['Outros dias', 'Use as setas para ver os dias anteriores.', '.dia-nav'],
      ['Rotina', 'Vem desligada. Se ligar, escolha o horário, os clientes e se a equipe trabalha no fim de semana.', '.dia-cfg'],
      ['Peça algo', 'Toque em alguém da equipe para conversar ou pedir um trabalho específico.', '.dia-team'],
      ['Conhecimento do cliente', 'O que a equipe sabe de cada cliente. Quanto mais completo, melhor o trabalho.', '.cl-know'],
    ] },
  ] },
  'colaboradores:detail': { titulo: 'Colaborador', temas: [
    { titulo: 'Pedir e aprovar um trabalho', passos: [
      ['Escolha o cliente', 'O profissional lê só a ficha e a memória do cliente escolhido.', '.cl-client select'],
      ['Conversar ou Pedir trabalho', 'Marque "Pedir trabalho" quando quiser um material pronto.', '.cl-mode || .cl-tabs'],
      ['Escreva o pedido', 'Diga o objetivo, a quantidade e o prazo. As sugestões ajudam a começar. Pode colar textos e números.', '.cl-ask textarea || .cl-tabs'],
      ['Veja em Entregas', 'Aprove, peça ajuste, encaminhe para outro profissional, copie ou baixe. O ajuste gera uma versão nova.', '.cl-tabs button|Entregas'],
      ['Crie no Hub', 'Posts e tarefas propostos só entram na Produção e na Agenda quando você confere e toca em "Criar selecionados no Hub".', '.cl-items || .cl-tabs button|Entregas'],
    ] },
    { titulo: 'Ensinar e configurar', passos: [
      ['Guarde na memória', 'Embaixo das mensagens, "Guardar na memória" faz todos lembrarem daquilo neste cliente.', '.cl-meta || .cl-tabs button|Memória'],
      ['Sobre e configurar', 'Veja o que ele já faz e o que ainda não faz, dê instruções gerais e escolha a autonomia.', '.cl-tabs button|Sobre'],
    ] },
  ] },
  'colaboradores:memoria': { titulo: 'Conhecimento do cliente', temas: [
    { titulo: 'Ensinar a equipe sobre o cliente', passos: [
      ['Escolha o cliente', 'Cada cliente tem a sua memória, sem mistura.', '.cl-client select'],
      ['Adicione uma informação por vez', 'Ex.: "só grava depois das 18h". Escolha o tipo certo para achar depois.', '.cl-mem .btn'],
      ['Palavras proibidas', 'Separe por vírgula. O Hub confere cada entrega com esta lista e avisa se alguma escapar.', '.cl-mem h3|Palavras proibidas@.cl-mem'],
      ['Edite ou exclua', 'Cada linha mostra de onde veio e a data. O lápis edita e a lixeira exclui.', '.cl-mem .rowlist || .cl-mem'],
    ] },
  ] },
  'equipe:feed': { titulo: 'Prévia do feed', temas: [
    { titulo: 'Conferir o feed antes de publicar', passos: [
      ['Escolha o cliente', 'O feed é sempre de um cliente só.', CLI],
      ['A grade do perfil', 'Os posts planejados aparecem primeiro, na ordem em que vão ficar no Instagram. Abaixo, o que já está publicado.', '.feed-grid || .feed-wrap || #main .empty'],
      ['Abra um post', 'Toque num post para editar, trocar a capa ou ver a situação (Para aprovar, Aprovado, Em ajuste).', '.feed-grid > * || .feed-grid'],
      ['Mude a ordem', 'Arraste um post para cima de outro (no celular, segure e arraste): os dois trocam de data. Programados e publicados não se movem.', '.feed-cell.kmove || .feed-grid || .feed-wrap'],
    ] },
  ] },
  'equipe:resultados': { titulo: 'Resultados', temas: [
    { titulo: 'Ler os resultados', passos: [
      ['Escolha o cliente', 'Os números são do Instagram do cliente escolhido.', CLI],
      ['Números principais', 'Alcance, visualizações, interações, visitas e novos seguidores do período.', '.rs-kpi@.rs-grid || .rs-grid || .rs-setup'],
      ['Melhores posts e horários', 'Veja o que funcionou, o melhor dia e o melhor horário para publicar.', '#main h3|Melhores posts@.card || #main h2|Melhores posts@.card || .rs-grid || .rs-setup'],
      ['Relatório', 'Monte o resumo do período para enviar ao cliente.', 'a|Ver estratégia e relatório'],
    ] },
    { titulo: 'Conectar o Instagram do cliente', admin: true, passos: [
      ['Conectar', 'Se você tem a senha do cliente, use "Conectar agora (tenho a senha)" e entre com a conta dele.', 'button|Conectar agora || button|Conectar o Instagram || .rs-setup'],
      ['Ou mande o link', '"Copiar link para o cliente autorizar" gera um link para o próprio cliente autorizar.', 'button|Copiar link para o cliente || .rs-setup'],
      ['Atualize', 'Depois de conectar, os números chegam todos os dias. "Atualizar agora" busca na hora.', 'button|Atualizar agora || .rs-setup'],
    ] },
  ] },
  'equipe:mais': { titulo: 'Mais', temas: [
    { titulo: 'Encontrar as ferramentas', passos: [
      ['Conteúdo', 'Pendências, Calendário, Produção e Edição de vídeo.', 'h2|Conteúdo@section'],
      ['Clientes', 'Fichas, relatório e estratégia, entregas do mês, propostas e financeiro (administradoras).', 'h2|Clientes@section'],
      ['Configurações', 'Gestor de projetos IA, usuários, configurações da agência, sua conta e sair.', 'h2|Configurações@section'],
    ] },
  ], comum: ['instalar', 'conta'] },
  hoje: { titulo: 'Pendências', temas: [
    { titulo: 'Resolver as pendências', passos: [
      ['Filtre', 'Por cliente e por responsável.', CLI],
      ['Atrasadas ou em risco', 'Primeiro o que passou do prazo ou está perto de passar.', 'h2|Atrasadas@section'],
      ['Para hoje', 'O círculo conclui a tarefa; "Reagendar" muda a data; em rotinas, "Pular" pula só esta vez.', 'h2|Para hoje@section'],
      ['Ajustes pedidos pelos clientes', 'Abra o post, faça o ajuste e envie a nova versão para aprovação.', 'h2|Ajustes pedidos@section'],
      ['Aguardando aprovação', 'Posts que o cliente ainda não aprovou. Lembre o cliente se estiver perto da data.', 'h2|Aguardando aprovação@section'],
    ] },
    { titulo: 'Criar tarefa ou conteúdo', passos: [
      ['Tarefa', 'Título, cliente, data, horário e responsável.', '#main button|Tarefa'],
      ['Novo conteúdo', 'Cria um post já com cliente e data.', '#main button|Novo conteúdo'],
    ] },
  ] },
  calendario: { titulo: 'Calendário', temas: [
    { titulo: 'Ver o mês e a semana', passos: [
      ['Escolha a visualização', 'Mês, Semana ou Lista.', '#main .seg|Semana'],
      ['Navegue', 'Anterior e Próximo trocam o período; "Hoje" volta para hoje.', '#main button[aria-label=Próximo]@div || #main button|Hoje'],
      ['Filtre', 'Cliente e responsável. "Mais filtros" mostra perfil, etapa, prazos, tarefas e dias passados.', 'button|Mais filtros'],
      ['Abra um dia ou um item', 'Toque num post ou tarefa para abrir. O "+" de cada dia cria um conteúdo naquela data.', '#main button.add@div || #main .seg|Semana'],
    ] },
    { titulo: 'Criar e importar', passos: [
      ['Novo conteúdo', 'Cria um post.', '#main button|Novo conteúdo'],
      ['Tarefa', 'Cria uma tarefa da equipe ou do cliente.', '#main button|Tarefa'],
      ['Importar planejamento', 'Escolha o cliente e o arquivo CSV (há um modelo para baixar). A prévia mostra o que é novo e os conflitos antes de gravar.', 'button|Importar planejamento'],
    ] },
  ] },
  producao: { titulo: 'Produção', temas: [
    { titulo: 'Acompanhar as etapas', passos: [
      ['Filtre', 'Cliente, perfil, responsável e formato.', CLI],
      ['Uma coluna por etapa', 'Cada post fica na etapa em que está, da ideia até programado. Os prazos em risco aparecem marcados.', '.board'],
      ['Arraste para mudar a etapa', 'No computador, clique e arraste o card até outra coluna (Ideia, Em produção ou Revisão interna). No celular e no iPad, segure o card um instante e arraste até a etapa. Aprovação, ajustes e publicação continuam pelos botões do post.', '.kmove || .kcard'],
      ['Abra o post', 'Toque no card para editar tudo.', '.kcard'],
      ['Novo conteúdo', 'Cria um post novo já na produção.', '#main button|Novo conteúdo'],
    ] },
  ] },
  conteudo: { titulo: 'Post', temas: [
    { titulo: 'Montar o post', passos: [
      ['Título', 'O nome do post, para a equipe e o cliente se acharem.', 'input[name=title]'],
      ['Dados', 'Perfil, formato, pilar, etapa do funil, responsável, data de publicação e prazos.', 'h3|Dados@.card'],
      ['Arquivos', 'Envie as imagens (no carrossel, na ordem), o vídeo ou o link do vídeo no iCloud, e a capa.', 'h3|Vídeo@.card || h3|Imagens@.card || h3|Arquivo@.card || h3|Capa@.card'],
      ['Legenda', 'A legenda que vai no Instagram. O cliente vê.', 'textarea[name=caption]'],
      ['Notas internas', 'Combinados da produção. Só a equipe vê.', 'textarea[name=internal_notes]'],
    ] },
    { titulo: 'Enviar para aprovação', passos: [
      ['Confira tudo', 'Arquivos, legenda e data. Aguarde o envio dos arquivos terminar.', 'textarea[name=caption]'],
      ['Enviar para aprovação', 'O cliente recebe o conteúdo no Hub dele. Depois use "Abrir no WhatsApp" ou "Copiar mensagem" para avisar.', 'button|Enviar para aprovação || button|Enviar nova versão || h3|Aprovação e publicação@.card'],
      ['Comentários', 'Conversa com o cliente sobre o post.', 'h3|Comentários@.card'],
      ['Ajustes e versões', 'Se o cliente pedir ajuste, ajuste e envie a nova versão. Todas as versões ficam guardadas.', 'h3|Versões@details || h3|Versões@.card'],
    ] },
    { titulo: 'Programar no Instagram', passos: [
      ['Aprovação e publicação', 'Aqui ficam a situação do post e a programação.', 'h3|Aprovação e publicação@.card'],
      ['Conecte o Instagram', 'O Instagram do cliente precisa estar conectado em Resultados.'],
      ['Escolha dia e hora', 'Defina a data e a hora (horário de Brasília) e toque em "Confirmar programação". O post sai em até 10 minutos depois do horário.'],
      ['Mudou de ideia?', '"Cancelar publicação" ou "Desfazer programação" antes do horário.'],
    ] },
  ] },
  arte: { titulo: 'Arte do post', temas: [
    { titulo: 'Criar a arte com a marca', passos: [
      ['Identidade visual', 'A arte usa as cores, fontes e modelos do cliente. Se faltar, cadastre primeiro.', 'a|Cadastrar identidade visual || #main h1'],
      ['Escreva os slides', 'Faça um pedido e toque em "Escrever com IA", ou "Adicionar slide" para escrever você mesma.', 'button|Escrever com IA || button|Adicionar slide'],
      ['Ajuste cada slide', 'Texto, tipo, tamanho, foto e enquadramento. *Entre asteriscos* fica na cor de destaque.'],
      ['Leve para o post', '"Salvar rascunho" guarda sem mexer no post. "Salvar imagens no post" coloca as artes no post.', 'button|Salvar imagens no post || button|Salvar rascunho'],
    ] },
  ] },
  marca: { titulo: 'Identidade visual', temas: [
    { titulo: 'Cadastrar a identidade', passos: [
      ['Paleta de cores', 'Fundo, títulos, texto e destaque.', 'h3|Paleta de cores@.card'],
      ['Tipografia', 'Escolha as fontes ou envie a fonte da marca (.ttf, .otf, .woff).', 'h3|Tipografia@.card'],
      ['Logo e @', 'Envie a logo para fundos claros e, se tiver, a versão para fundos escuros.', 'h3|Logo@.card'],
      ['Modelos validados', 'Crie pelo menos 3 modelos de post. A IA e o editor de arte seguem esses modelos.', 'button|Novo modelo || h2|Modelos de post'],
      ['Salve', '"Salvar identidade visual".', 'button|Salvar identidade visual'],
    ] },
  ] },
  clientes: { titulo: 'Clientes', temas: [
    { titulo: 'Cadastrar e abrir clientes', passos: [
      ['Novo cliente', 'Toque em "Novo cliente" e informe o nome.', '#main button|Novo cliente'],
      ['Abra a ficha', 'Toque no cliente para ver contatos, perfis, rotinas, acessos e materiais.', '.client-card'],
      ['Inativos', 'Cliente inativo sai das listas, mas o histórico fica guardado.', '.client-cards'],
    ] },
  ] },
  'clientes:detail': { titulo: 'Ficha do cliente', temas: [
    { titulo: 'Atalhos do cliente', passos: [
      ['Agenda, IA e calendário', 'Atalhos para a agenda e o relatório do cliente, a IA e o calendário dele.', 'a|Agenda do cliente'],
      ['Novo conteúdo', 'Cria um post já para este cliente.', '#main button|Novo conteúdo'],
    ] },
    { titulo: 'Contato e escopo', passos: [
      ['Contato e escopo', 'Nome, contato principal (quem aprova), WhatsApp e e-mail.', 'h3|Contato e escopo@.card'],
      ['Escopo', 'Pacote mensal e peças por mês. Isso alimenta as Entregas do mês.', 'select[name=scope_type]'],
      ['Salve', 'Toque em "Salvar".', 'h3|Contato e escopo@.card'],
    ] },
    { titulo: 'Perfis e rotinas', passos: [
      ['Perfis de publicação', 'Cadastre cada perfil do cliente com uma cor. A cor aparece no calendário.', 'h3|Perfis de publicação@.card'],
      ['Rotinas recorrentes', 'Tarefas que se repetem (ex.: Stories do dia), com dias da semana e responsável. Marque "Mostrar na agenda do cliente" quando for dele.', 'h3|Rotinas recorrentes@.card'],
      ['Equipe responsável', 'Quem da equipe cuida deste cliente.', 'h3|Equipe responsável@.card'],
    ] },
    { titulo: 'Acessos do cliente', passos: [
      ['Convidar', 'Toque em "Convidar" com nome e e-mail. Copie o link ou mande pelo WhatsApp.', 'h3|Acessos do cliente@.card'],
      ['Nova senha', 'Se o cliente esquecer, gere um "Link de nova senha".', 'button|Link de nova senha || h3|Acessos do cliente@.card'],
    ] },
    { titulo: 'Marca, arquivos, planos e apresentações', passos: [
      ['Identidade, referências e linguagem', 'Tom de voz, referências e o link para a identidade visual e os modelos de post.', 'h3|Identidade, referências@.card'],
      ['Arquivos da marca', 'Logos, manuais, fontes e fotos de referência para a equipe baixar.', 'h3|Arquivos da marca@.card'],
      ['Planos e programação', '"Enviar plano" manda o plano de conteúdo. Você escolhe se o cliente vê.', 'h3|Planos e programação@.card'],
      ['Apresentações', 'Publique apresentações com link privado para o cliente.', 'h3|Apresentações@.card'],
    ] },
  ] },
  agendacliente: { titulo: 'Agenda e relatório do cliente', temas: [
    { titulo: 'Montar o relatório do período', passos: [
      ['Escolha o período', 'Semana, 2 semanas, Mês, 2 meses ou datas à sua escolha.', '#main .seg|2 semanas'],
      ['Navegue pelas partes', 'Visão geral, Resultados, Prévia do feed, Estratégia, Como o cliente vê e Relatório.', '#main .seg|Visão geral'],
      ['Planeje nos dias', 'Os botões "+" de cada dia criam post, tarefa da agência ou tarefa do cliente.', '.ac-card'],
      ['Envie o relatório', 'Em "Relatório": copiar resumo para WhatsApp ou e-mail, imprimir ou salvar PDF, ou baixar planilha (CSV).', '#main .seg button|Relatório'],
    ] },
  ] },
  entregas: { titulo: 'Entregas do mês', temas: [
    { titulo: 'Conferir as entregas', passos: [
      ['Escolha o mês', 'Use as setas ao lado do mês.', '#main input[type=month]@div || #main input[type=month]'],
      ['Compare por cliente', 'Contratado, previstas, aprovadas e publicadas. Toque num número para ver os posts.', '.numbtn@table || .numbtn'],
      ['Link da publicação', 'Na lista de publicados, salve o link de cada post. Ele fica como comprovante.'],
    ] },
  ] },
  edicao: { titulo: 'Edição de vídeo', temas: [
    { titulo: 'Pedir uma edição', passos: [
      ['Novo pedido', 'Dê um nome, informe o cliente, o post (opcional) e onde está o vídeo bruto no iCloud Drive.', '#main button|Novo pedido'],
      ['Como funciona', 'No computador da agência, peça ao Claude para editar os vídeos pendentes do Hub. Copie a frase pronta.', 'h3|Como funciona@.card'],
      ['Acompanhe', 'Filtre por Na fila, Prontos ou Com problema.', '#main .seg|Na fila'],
      ['Pronto', 'O vídeo final volta com o link. Se você escolheu um post, o link vai direto para ele.', '.edit-card || .edit-list'],
    ] },
  ] },
  usuarios: { titulo: 'Usuários e acessos', temas: [
    { titulo: 'Convidar alguém', passos: [
      ['Convidar pessoa', 'Nome, e-mail e nível de acesso: Administradora vê tudo; Equipe vê os clientes atribuídos; Cliente vê só a empresa dele.', '#main button|Convidar pessoa'],
      ['Envie o convite', 'Copie o link ou mande pelo WhatsApp. A pessoa cria a própria senha.'],
      ['As listas', 'Administradoras, equipe e clientes, com quem já entrou e quem ainda não.', 'h3|Equipe@.card'],
    ] },
    { titulo: 'Senha, edição e exclusão', passos: [
      ['Link de nova senha', 'Para quem esqueceu a senha.', 'button|Link de nova senha'],
      ['Editar', 'Mude o nível de acesso, as contas ou desmarque "Acesso ativo" para bloquear sem apagar o histórico.', '#main button|Editar'],
      ['Excluir', 'Remove o acesso de vez. Use só se tiver certeza.', '#main button|Excluir'],
    ] },
  ] },
  marketing: { titulo: 'IA da agência', temas: [
    { titulo: 'Pedir ideias para a IA', passos: [
      ['Escolha o cliente', 'A IA usa a orientação e a marca desse cliente.', 'select[name=client]'],
      ['Faça o pedido', 'Ex.: "Planeje a próxima semana de conteúdo". Ou toque em "Planejar próxima semana".'],
      ['Leve para a produção', '"Criar ideias na produção" transforma as ideias em posts para trabalhar.'],
      ['Guarde a orientação', '"Salvar na base do cliente" deixa a orientação para os próximos planejamentos.'],
    ] },
  ] },
  assistente: { titulo: 'Gestor de projetos IA', temas: [
    { titulo: 'Pedir por áudio', passos: [
      ['Grave', 'Toque para falar e toque de novo para parar. O texto aparece para você conferir.', '.as-mic'],
      ['Ou escreva', 'Escreva o pedido aqui, com cliente, datas e o que precisa.', '.as-text'],
      ['Montar plano', 'A IA separa em tarefas e posts, com data e horário. Confira, ajuste e descarte o que não quiser.', 'button|Montar plano'],
      ['Crie', '"Criar selecionados no Hub". Os pedidos anteriores ficam guardados aqui.', '.as-hist || button|Montar plano'],
    ] },
  ] },
  propostas: { titulo: 'Propostas e contratos', temas: [
    { titulo: 'Criar e acompanhar', passos: [
      ['Nova proposta', 'Escolha o cliente, dê um título e envie o arquivo .html da proposta.', '#main button|Nova proposta'],
      ['Filtre pela situação', 'Toque num número do resumo ou escolha a situação: rascunho, enviada, visualizada, aprovada, recusada, expirada ou arquivada.', '.prop-summary || #main .seg|Todas'],
      ['Abra a proposta', 'Toque numa proposta para gerar o link de assinatura e acompanhar.', '.prop-table || .prop-summary || #main .empty'],
    ] },
  ] },
  'propostas:detail': { titulo: 'Proposta', temas: [
    { titulo: 'Enviar e acompanhar', passos: [
      ['Link de assinatura', 'Gere o link individual e envie pelo WhatsApp ou copie. Se quiser, exija um código no e-mail antes de assinar.', 'h3|Link individual@.card'],
      ['Arquivo da proposta', 'Veja o arquivo ou envie uma nova versão.', 'h3|Arquivo da proposta@.card'],
      ['Resumo e histórico', 'Cada abertura, código enviado e assinatura fica registrado com data, hora e aparelho.', 'h3|Resumo@.card'],
      ['Editar, reabrir ou arquivar', 'Os botões do topo da proposta.', '#main button|Editar dados'],
    ] },
  ] },
  'planos:detail': { titulo: 'Plano', temas: [
    { titulo: 'Configurar o plano', passos: [
      ['Configurar', 'Título, período e se fica "Visível para o cliente" ou "Só para a equipe". Dá para trocar o arquivo; as marcações continuam.', '#main button|Configurar'],
      ['Atualizar', 'Recarrega o plano com as marcações mais recentes.', '#main button|Atualizar'],
      ['O plano', 'As marcações feitas aqui ficam salvas para todos.', '.plan-frame'],
    ] },
  ] },
  'apresentacoes:detail': { titulo: 'Apresentação', temas: [
    { titulo: 'Publicar e compartilhar', passos: [
      ['Cliente ou agência', 'Veja a versão do cliente ou a versão completa da agência.', '#main .seg|Agência'],
      ['Link privado', 'Copie o endereço, "Enviar no WhatsApp" ou "Abrir como cliente". "Desativar" faz o link parar de abrir.', 'h3|Link privado@.card'],
      ['Versões', '"Nova versão" envia o arquivo atualizado (.html).', 'h3|Versões@.card'],
      ['Tela inteira', 'Para apresentar numa reunião.', 'a|Tela inteira'],
    ] },
  ] },
  conectores: { titulo: 'Conectar IA', temas: [
    { titulo: 'Usar o seu Claude ou ChatGPT no Hub', admin: true, passos: [
      ['Escolha a IA', 'Vale só para os seus pedidos. O restante da equipe continua na IA gratuita.', '.ia-conta select || h3|Suas chaves@.card'],
      ['Chave no servidor', 'O aviso mostra se a chave já está cadastrada. Ela nunca aparece na tela nem deve ser enviada por mensagem.', '.ia-key || .ia-conta || h3|Suas chaves@.card'],
      ['Limite do mês', 'Quando o gasto estimado chega nele, o Hub volta para a IA gratuita.', '.ia-conta input[name=limit_usd] || h3|Suas chaves@.card'],
      ['Teste', '"Testar ligação" faz um pedido bem pequeno e diz qual IA respondeu.', '.ia-conta button|Testar || h3|Suas chaves@.card'],
    ] },
    { titulo: 'Criar uma chave', passos: [
      ['Nova chave', 'Dê um nome para lembrar onde vai usar e escolha a permissão. A chave aparece uma única vez.', '#main button|Nova chave'],
      ['Suas chaves', 'Onde cada chave foi usada pela última vez. "Revogar" corta o acesso na hora.', 'h3|Suas chaves@.card'],
      ['Conecte', 'Siga o passo a passo do assistente (Muse ou Claude) e cole o endereço.', 'h3|Como conectar no Muse@.card || h3|Como conectar@.card'],
    ] },
  ] },
  agencia: { titulo: 'Configurações da agência', temas: [
    { titulo: 'Personalizar o Hub', passos: [
      ['Nome', 'Nome da agência, nome curto, nome do Hub e frase. Aparecem no topo e no app do celular.', 'h2|Nome@section'],
      ['Contato', 'WhatsApp (com DDI e DDD), e-mail e site.', 'h2|Contato@section'],
      ['Marca', 'Cor principal, cor de destaque e o símbolo ou logo.', 'h2|Marca@section'],
      ['Salve', '"Salvar configurações". O Hub atualiza para todos.', 'button|Salvar configurações'],
    ] },
  ] },
  financeiro: {
    titulo: 'Financeiro',
    intro: 'Caixa, resultado, metas e lançamentos. Só administradoras veem.',
    temas: [
      { titulo: 'Hoje', resumo: 'As 5 perguntas do dia', parte: ['hoje'], passos: [
        ['As áreas do financeiro', 'Hoje, Movimentações, Gestão, Jornada e Configurações. Cada área tem suas partes logo abaixo.', '.fin-tabs'],
        ['Quanto posso usar hoje', 'É a folga: saldo das contas menos o dinheiro protegido e o piso de caixa.', '.fin-q|Quanto posso'],
        ['Vou ficar sem caixa', 'O menor saldo previsto nas próximas 13 semanas e em que dia.', '.fin-q|Vou ficar'],
        ['O mês está dando lucro', 'Receita do mês menos custos, pelo mês do serviço.', '.fin-q|lucro'],
        ['Distância da meta', 'Compara com a curva da Jornada.', '.fin-q|meta'],
        ['Decisões', 'Alertas com o que fazer agora.', '.fin-alertas || .fin-qs'],
        ['Dados que faltam', '"Estimativa parcial" quer dizer que faltam dados. Esta lista diz o quê.', '.fin-faltas || .fin-qs'],
      ] },
      { titulo: 'Lançar algo', resumo: 'O botão "Lançar" (no celular, o +)', passos: [
        ['Toque em "Lançar"', 'No celular, é o botão + no canto de baixo.', FIN_LANCAR],
        ['Diga o que aconteceu', 'Paguei uma despesa, recebi de um cliente, vendi, tenho uma conta a pagar, despesa que se repete todo mês, transferi entre contas ou coloquei ou tirei dinheiro meu.'],
        ['Confira o efeito', 'Antes de salvar, o quadro mostra o caixa agora, o caixa futuro, o resultado e o que fica em aberto.'],
        ['Registrar', 'Se a internet cair, toque de novo: o Hub não lança duas vezes.'],
      ] },
      { titulo: 'Contas e extrato', resumo: 'Banco, saldo e conferência', parte: ['contas'], passos: [
        ['Cadastre a conta', '"Nova conta" com o saldo inicial e a data desse saldo.', '#main button|Nova conta'],
        ['Escolha a conta', 'Cada cartão mostra o saldo e quanto já foi conferido.', '.fin-contas-grid'],
        ['Compare com o banco', 'Digite o saldo que aparece no app do banco e toque em "Comparar". O Hub mostra a diferença.', '.fin-check || .fin-ext'],
        ['Confira linha a linha', 'Marque "Conferido" quando o movimento aparecer no extrato do banco.', '.fin-ext || .fin-ok'],
      ] },
      { titulo: 'A receber', resumo: 'Mensalidades e cobranças', parte: ['receber'], passos: [
        ['Escolha o mês', 'Use as setas ao lado do mês.', FIN_MES],
        ['Cobrança avulsa', 'Para cobrar algo fora da mensalidade.', '#main button|Cobrança avulsa'],
        ['Recebeu?', 'Toque em "Recebi": data, valor, forma e em qual conta entrou. Desmarque "Quitar" para registrar só uma parte.', '#main button|Recebi || .fin-row'],
        ['Lembrar o cliente', '"Lembrar" abre o WhatsApp com a mensagem pronta e a chave Pix. Sem WhatsApp na ficha, "Mensagem" copia o texto.', '#main .fin-row .btn-light || .fin-row'],
        ['Chave Pix', 'A chave que vai nos lembretes e aparece nas faturas do cliente.', 'h2|Chave Pix@section || h2|Chave Pix@form'],
      ] },
      { titulo: 'Despesas', parte: ['despesas'], passos: [
        ['Escolha o mês', 'Use as setas ao lado do mês.', FIN_MES],
        ['Nova despesa', 'Valor, vencimento e categoria. Se já pagou, marque "Já paguei".', '#main button|Nova despesa'],
        ['Paguei', 'Quando pagar uma despesa em aberto, toque em "Paguei" e escolha de qual conta saiu.', '#main button|Paguei || .fin-row'],
        ['Por categoria', 'Para onde foi o dinheiro no mês.', '.fin-cats'],
      ] },
      { titulo: 'Despesa recorrente', resumo: 'Aluguel, contador, internet: aparece todo mês', parte: ['despesas'], passos: [
        ['Toque em "Despesa recorrente"', 'Também dá para marcar "Repete todo mês" dentro de "Nova despesa" ou usar "Lançar" › "Despesa que se repete todo mês".', '#main button|Despesa recorrente'],
        ['Preencha', 'Descrição, valor, categoria e o primeiro vencimento. O dia desse vencimento vale para todos os meses. Em "Até quando", escolha o último mês ou deixe sem data.'],
        ['Aparece sozinha', 'A despesa entra em Despesas todo mês, marcada "todo mês". Quando pagar, toque em "Paguei" naquele mês.', '.fin-row|todo mes || #main .rowlist'],
        ['Mudar ou parar', 'Em "Despesas recorrentes": "Editar" muda o valor daqui para frente e "Encerrar" para as próximas.', '.fin-recs || #main button|Despesa recorrente'],
      ] },
      { titulo: 'Visão do mês', parte: ['geral'], passos: [
        ['Os números do mês', 'Entradas, saídas, a receber e atrasados.', '.fin-kpis'],
        ['Gráfico', 'Entradas e saídas mês a mês. Toque numa barra para ver o mês.', '.fin-chart-card'],
        ['Atrasos', 'Clientes em atraso e contas vencidas.', 'h2|Clientes em atraso@section || h2|Contas vencidas@section'],
      ] },
      { titulo: 'Resultado x caixa', parte: ['resultado'], passos: [
        ['Filtre por cliente', 'Veja quanto cada cliente deu de resultado.', 'select[name=cliente]'],
        ['Resultado', 'Receita e custos pelo mês do serviço, mesmo que o dinheiro entre depois.', 'h2|Resultado de@section'],
        ['Caixa', 'O que de fato entrou e saiu das contas no mês.', 'h2|Caixa de@section'],
      ] },
      { titulo: '13 semanas', parte: ['semanas'], passos: [
        ['Simule', 'Maior cliente pagando 30 ou 60 dias depois, perder o maior cliente, atrasados pagando. A simulação não cria lançamentos.', '.fin-sc'],
        ['Resumo', 'Saldo hoje, menor saldo, folga mínima e quanto está livre.', '.fin-kpis'],
        ['Semana a semana', 'Abertura, entradas, saídas e fechamento previstos. Semanas em risco ficam marcadas.', 'h2|Semana a semana@section'],
      ] },
      { titulo: 'Mensalidades e fixos', parte: ['fixos'], passos: [
        ['Nova mensalidade', 'Cliente, valor, dia do vencimento e quando começa. O Hub cria a cobrança de cada mês.', '#main button|Nova mensalidade'],
        ['Despesas fixas', '"Nova despesa recorrente" funciona igual para os custos.', 'h2|Despesas fixas@section'],
        ['Editar ou encerrar', '"Editar" muda daqui para frente. "Encerrar" para as próximas cobranças. Perto do fim do contrato, o Hoje pergunta se renovou.', '#main .fin-row .row-actions || .fin-row'],
      ] },
      { titulo: 'Apps e ferramentas', parte: ['apps'], passos: [
        ['Adicionar app', 'Nome, valor, se é mensal ou anual e o dia da cobrança.', '#main button|Adicionar app'],
        ['Quanto custam', 'O total por mês e por ano.', '.fin-kpis || #main .rowlist'],
        ['Paguei', 'Marque cada cobrança quando pagar.', '#main button|Paguei || .fin-row'],
      ] },
      { titulo: 'Simulador de preço', parte: ['simulador'], passos: [
        ['Como montar', '"Montar pelos custos" (horas, custos e margem) ou "Já sei quanto quero receber".', '#main .seg|Montar pelos custos'],
        ['Sua empresa e o cliente', 'Regime de hoje, ISS e se o cliente aproveita crédito.', 'h2|Quanto cobrar@section'],
        ['Compare', 'O preço com os impostos de 2027 em cada regime. O melhor aparece marcado.', '.fin-sim-res'],
        ['Use o valor', '"Criar mensalidade com este valor" leva direto para o cadastro.', 'button|Criar mensalidade || .fin-sim-res'],
      ] },
      { titulo: 'Jornada', resumo: 'Metas de 2027 a 2031', parte: ['jornada'], passos: [
        ['Versão e medida', 'A primeira curva fica congelada; mudanças viram revisões. Escolha também o que ver: receita, recorrência, caixa ou acumulado.', 'select[name=versao] || #main textarea'],
        ['Ano', 'Troque o ano de 2027 a 2031.', '.fin-anos'],
        ['Gráfico', 'Meta, realizado e carteira. Passe o dedo ou o mouse para ver cada mês.', '.fin-chart-card'],
        ['Simule uma venda', 'Informe o valor e o mês: o gráfico mostra a carteira com a venda nova.', 'h2|Simular uma nova venda@section'],
      ] },
      { titulo: 'Configurações', parte: ['config'], passos: [
        ['Caixa', 'Piso de caixa (o mínimo que quer sempre na conta) e o limite de concentração por cliente.', 'h2|Caixa@form || h2|Caixa@section'],
        ['Valores protegidos', 'O que não é seu para gastar: verba de mídia de cliente, impostos guardados, reservas.', 'h2|Valores protegidos@section'],
        ['Importar a carteira', 'Cole os contratos e toque em "Ver prévia". Escolha criar, manter, corrigir ou ignorar cada linha.', 'h2|Importar carteira@section'],
      ] },
    ],
  },
  'cliente:approval': { titulo: 'Conteúdo para aprovação', temas: [
    { titulo: 'Como o cliente vê', passos: [
      ['Visualização', 'Esta é a tela que o cliente vê para aprovar.', '#main h1'],
      ['Decisão do cliente', 'Ele aprova ou pede ajuste. O pedido aparece no post e nas Pendências.', '.decision-bar'],
    ] },
  ] },

  // ---------------- Cliente ----------------
  'c:cliente:home': {
    titulo: 'Início',
    intro: 'Aqui você aprova os conteúdos e acompanha o que a agência está fazendo.',
    temas: [
      { titulo: 'Aprovar conteúdos', resumo: 'O que está esperando você', passos: [
        ['Veja o que está pendente', 'Esta frase diz quantos conteúdos esperam a sua aprovação.', '#main .appr-head > p.muted'],
        ['Abra um conteúdo', 'Em "Para aprovar", toque no cartão para ver a peça e a legenda.', 'h2|Para aprovar@section || #main .empty'],
        ['Vários de uma vez', 'Com mais de um pendente aparece "Aprovar todos". Use só se já viu todos.', 'button|Aprovar todos || h2|Para aprovar@section || #main .appr-head'],
        ['Já vistos', 'O que você já aprovou ou pediu ajuste fica aqui, para consultar.', 'h2|Já vistos@section || #main .empty || #main .appr-head'],
      ] },
      { titulo: 'Sua agenda e seus planos', passos: [
        ['Agenda', 'O que é seu para fazer e os posts dos próximos dias. Toque no círculo para marcar como feita.', '#main .ad-sec || #main .ad || #main .appr-head'],
        ['Planos', 'O plano de conteúdo enviado pela agência. Toque para abrir.', '#main h2|Plano@section || #main .citem[href*="planos"] || #main .appr-head'],
      ] },
    ],
    comum: ['avisos', 'instalar', 'conta'],
  },
  'c:cliente:approval': { titulo: 'Aprovar conteúdo', temas: [
    { titulo: 'Aprovar ou pedir ajuste', passos: [
      ['Veja a peça', 'Role para ver a capa, as imagens do carrossel ou o vídeo.', '#main h1'],
      ['Leia a legenda', 'Toque em "Ler legenda completa" para ver o texto todo.', '.caption-box'],
      ['Gostou? Aprove', 'Toque em "Aprovar conteúdo" e depois em "Confirmar aprovação". Fica registrado com data e hora.', 'button|Aprovar conteúdo || .decision-bar'],
      ['Quer mudar algo?', 'Toque em "Solicitar ajuste", conte o que quer mudar e toque em "Enviar pedido".', 'button|Solicitar ajuste || .decision-bar'],
      ['Comentários', 'Para tirar uma dúvida sem pedir ajuste.', '.comments'],
    ] },
  ] },
  'c:agenda': { titulo: 'Agenda', temas: [
    { titulo: 'Usar a sua agenda', passos: [
      ['Escolha o dia', 'Toque num dia da barra. As setas mostram mais dias.', AGENDA_DIAS],
      ['Voltar para hoje', 'Volta para o dia atual.', 'button|Voltar para hoje || .ad-nav'],
      ['Para você fazer', 'Tarefas que são suas. Toque no círculo quando terminar. Se tiver orientações, toque em "Ver orientações".', '#main h3|Para você fazer@.ad-col || .ad-sec || .ad-body'],
      ['Posts do dia', 'Os posts do dia. Os que esperam você aparecem como "Para você aprovar": toque para abrir.', '#main h3|Posts do dia@.ad-col || .ad-sec || .ad-body'],
    ] },
  ] },
  'c:feed': { titulo: 'Prévia do feed', temas: [
    { titulo: 'Ver como o perfil vai ficar', passos: [
      ['A grade do perfil', 'Os posts planejados aparecem primeiro, na ordem em que vão entrar no Instagram. Abaixo, o que já está publicado.', '.feed-grid || .feed-wrap || #main .empty'],
      ['Situação', 'Cada post mostra se está para aprovar, aprovado ou em ajuste. Toque para abrir.', '.feed-legend || .feed-grid || .feed-wrap || #main .empty'],
    ] },
  ] },
  'c:resultados': { titulo: 'Resultados', temas: [
    { titulo: 'Entender os seus números', passos: [
      ['Números principais', 'Alcance, visualizações, interações e novos seguidores do período, atualizados todos os dias.', '.rs-kpi@.rs-grid || .rs-grid || #main .rs || #main .card'],
      ['O que funcionou', 'Melhores posts, melhor dia e melhor horário para publicar.', '#main h3|Melhores posts@.card || #main h2|Melhores posts@.card || #main .rs'],
      ['Taxas', 'Engajamento, salvamentos e compartilhamentos: o que o mercado acompanha.', '#main h3|Taxas@.card || #main h2|Taxas@.card || #main .rs'],
    ] },
  ] },
  'c:financeiro:faturas': { titulo: 'Faturas', temas: [
    { titulo: 'Pagar uma fatura', passos: [
      ['Em aberto', 'O total em aberto e quantas faturas.', '.fin-kpis || #main section.card'],
      ['Pagar com Pix', 'Toque em "Pagar com Pix" e em "Copiar chave".', 'button|Pagar com Pix || #main section.card'],
      ['Pague no banco', 'Abra o app do seu banco, cole a chave e confira o valor.'],
      ['Confirmação', 'A agência confirma o recebimento e a fatura aparece como paga.', '#main .rowlist || #main .card'],
    ] },
  ] },
  'c:planos:detail': { titulo: 'Plano', temas: [
    { titulo: 'Acompanhar o plano', passos: [
      ['Leia o plano', 'É o planejamento que a agência preparou para o período.', '.plan-frame || #main h1'],
      ['Marque o andamento', 'As marcações ficam salvas na hora para você e para a agência. Se aparecer aviso de que não salvou, confira a internet e marque de novo.', '.plan-frame'],
    ] },
  ] },
};
