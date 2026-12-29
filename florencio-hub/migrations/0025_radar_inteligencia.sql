-- Radar de Inteligência: relatórios das 8h e das 14h, notícias com fonte, sugestões por cliente, consumo da IA e configurações.
-- Só cria tabelas novas e acrescenta duas colunas às tarefas. Nada do que já existe é alterado ou apagado.
ALTER TABLE tasks ADD COLUMN priority TEXT NOT NULL DEFAULT '';        -- alta | media | baixa | '' (sem prioridade)
ALTER TABLE tasks ADD COLUMN intel_report_id TEXT;                     -- relatório do Radar que deu origem à tarefa

CREATE TABLE IF NOT EXISTS intel_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  active INTEGER NOT NULL DEFAULT 1,              -- 0 = automação pausada
  hora_manha TEXT NOT NULL DEFAULT '08:00',       -- horário de Brasília
  hora_tarde TEXT NOT NULL DEFAULT '14:00',
  fim_de_semana INTEGER NOT NULL DEFAULT 1,
  model TEXT NOT NULL DEFAULT '',                 -- vazio = modelo recomendado
  limit_usd REAL NOT NULL DEFAULT 20,             -- limite de gasto por mês, em dólar
  max_runs INTEGER NOT NULL DEFAULT 6,            -- gerações por dia, somando automáticas e manuais
  max_buscas INTEGER NOT NULL DEFAULT 10,         -- pesquisas na internet por relatório
  fora TEXT NOT NULL DEFAULT '[]',                -- clientes ativos que não entram (cliente novo entra sozinho)
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

-- Um relatório por data e edição: o índice único impede duplicar.
CREATE TABLE IF NOT EXISTS intel_reports (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  edition TEXT NOT NULL,                          -- manha | tarde
  status TEXT NOT NULL DEFAULT 'gerando',         -- gerando | pronto | parcial | erro | limite
  revision INTEGER NOT NULL DEFAULT 0,            -- aumenta a cada atualização concluída
  data TEXT NOT NULL DEFAULT '{}',                -- resumo, prioridades, direção da CEO, tendências, limitações e planos por cliente
  ia TEXT NOT NULL DEFAULT '',
  pesquisa INTEGER NOT NULL DEFAULT 0,            -- 1 = houve pesquisa aberta na internet
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  finished_at TEXT,
  UNIQUE (date, edition)
);

-- Cada geração ou atualização. Só uma ativa por relatório.
CREATE TABLE IF NOT EXISTS intel_runs (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES intel_reports(id),
  origem TEXT NOT NULL,                           -- agenda | manual | atualizar
  status TEXT NOT NULL DEFAULT 'ativa',           -- ativa | pronta | parcial | erro | limite | cancelada
  provider TEXT NOT NULL,                         -- openai | gratis
  model TEXT NOT NULL DEFAULT '',
  aviso TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  lock_until TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_intel_runs_active ON intel_runs(report_id) WHERE status = 'ativa';
CREATE INDEX IF NOT EXISTS idx_intel_runs_started ON intel_runs(started_at);

-- Etapas de uma geração: pesquisa, plano de cada cliente e direção.
CREATE TABLE IF NOT EXISTS intel_steps (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES intel_runs(id),
  kind TEXT NOT NULL,                             -- pesquisa | cliente | direcao
  client_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'fila',            -- fila | rodando | pronto | erro
  tries INTEGER NOT NULL DEFAULT 0,
  response_id TEXT NOT NULL DEFAULT '',           -- pedido em andamento na OpenAI
  next_at TEXT NOT NULL DEFAULT '',
  started_at TEXT,
  finished_at TEXT,
  error TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}',
  UNIQUE (run_id, kind, client_id)
);

CREATE TABLE IF NOT EXISTS intel_news (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES intel_reports(id),
  url TEXT NOT NULL,
  url_key TEXT NOT NULL,                          -- endereço sem rastreadores, para não repetir
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  why TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'mercado',       -- meta | mercado | tendencia | oportunidade
  published_at TEXT,                              -- vazio = a fonte não informou
  oficial INTEGER NOT NULL DEFAULT 0,
  conferida TEXT NOT NULL DEFAULT 'pesquisa',     -- feed = data veio da própria fonte | pesquisa = data informada pela pesquisa
  created_at TEXT NOT NULL,
  UNIQUE (report_id, url_key)
);
CREATE INDEX IF NOT EXISTS idx_intel_news_key ON intel_news(url_key, created_at);

CREATE TABLE IF NOT EXISTS intel_suggestions (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES intel_reports(id),
  run_id TEXT NOT NULL,
  client_id TEXT REFERENCES clients(id),
  agent TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,                             -- stories | reel | post | carrossel | campanha | tarefa | oportunidade
  title TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  nature TEXT NOT NULL DEFAULT 'sugestao',        -- fato | hipotese | sugestao | pendente
  priority TEXT NOT NULL DEFAULT 'media',
  status TEXT NOT NULL DEFAULT 'nova',            -- nova | salva | aprovada | descartada | concluida | substituida
  reason TEXT NOT NULL DEFAULT '',
  fingerprint TEXT NOT NULL,
  ord INTEGER NOT NULL DEFAULT 0,
  edited INTEGER NOT NULL DEFAULT 0,
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_intel_sug_report ON intel_suggestions(report_id, client_id, ord);
CREATE INDEX IF NOT EXISTS idx_intel_sug_client ON intel_suggestions(client_id, created_at);
CREATE INDEX IF NOT EXISTS idx_intel_sug_status ON intel_suggestions(status, updated_at);

-- O que nasceu de cada sugestão. A chave impede criar a mesma tarefa ou o mesmo post duas vezes.
CREATE TABLE IF NOT EXISTS intel_links (
  suggestion_id TEXT NOT NULL REFERENCES intel_suggestions(id),
  kind TEXT NOT NULL,                             -- tarefa | calendario | colaborador:<profissional>
  target_id TEXT NOT NULL DEFAULT '',             -- vazio = sendo criado agora
  created_by TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (suggestion_id, kind)
);

-- Cronograma do dia, que também é a lista de conferência.
CREATE TABLE IF NOT EXISTS intel_checklist (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES intel_reports(id),
  client_id TEXT,
  hora TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  ord INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  done_by TEXT,
  done_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_intel_check_report ON intel_checklist(report_id, ord);

-- Cada chamada à IA, com tokens, pesquisas e gasto estimado.
CREATE TABLE IF NOT EXISTS intel_usage (
  id TEXT PRIMARY KEY,
  run_id TEXT,
  step TEXT NOT NULL,
  month TEXT NOT NULL,                            -- AAAA-MM
  provider TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  searches INTEGER NOT NULL DEFAULT 0,
  usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_intel_usage_month ON intel_usage(month, provider);

CREATE TABLE IF NOT EXISTS intel_feedback (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES intel_reports(id),
  suggestion_id TEXT,
  client_id TEXT,
  value TEXT NOT NULL,                            -- util | nao | descartada | aprovada
  text TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_intel_feedback_client ON intel_feedback(client_id, created_at);
