-- Colaboradores IA (Fase 1): personalização dos profissionais, pedidos, entregas com versões e memória por cliente.
-- Só cria tabelas novas; nada do que já existe é alterado.

-- O que a direção personalizou em cada profissional (os 11 profissionais em si ficam em server/colaboradores-def.js).
CREATE TABLE IF NOT EXISTS ai_agents (
  slug TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT '',
  instrucoes TEXT NOT NULL DEFAULT '',
  autonomia INTEGER NOT NULL DEFAULT 2,    -- 1 consultivo | 2 assistido (3 e 4 ficam para as próximas fases)
  modelo TEXT NOT NULL DEFAULT '',         -- '' = padrão do profissional | 'economico' | 'avancado'
  active INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

-- Cada pedido ou mensagem: é daqui que vem a situação mostrada no cartão do profissional.
CREATE TABLE IF NOT EXISTS ai_runs (
  id TEXT PRIMARY KEY,
  agent TEXT NOT NULL,
  client_id TEXT REFERENCES clients(id),   -- vazio = assunto geral, sem dados de cliente
  user_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'conversa',   -- conversa | trabalho
  request TEXT NOT NULL,
  from_delivery_id TEXT,                   -- entrega que originou o pedido (ajuste ou encaminhamento)
  from_agent TEXT,                         -- quem encaminhou
  status TEXT NOT NULL DEFAULT 'trabalhando', -- trabalhando | concluido | informacao | erro
  answer TEXT NOT NULL DEFAULT '',
  question TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  tokens INTEGER NOT NULL DEFAULT 0,
  ia TEXT NOT NULL DEFAULT '',             -- qual IA respondeu
  aviso TEXT NOT NULL DEFAULT '',          -- por que a conta paga não foi usada
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_runs_agent ON ai_runs(agent, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_runs_client ON ai_runs(agent, client_id, created_at);

-- Material produzido. Um ajuste gera uma versão nova, ligada pela raiz.
CREATE TABLE IF NOT EXISTS ai_deliveries (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES ai_runs(id),
  root_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  agent TEXT NOT NULL,
  client_id TEXT REFERENCES clients(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  actions TEXT NOT NULL DEFAULT '[]',      -- posts e tarefas propostos, ainda não criados
  alerts TEXT NOT NULL DEFAULT '[]',       -- palavras proibidas que sobraram no texto
  created TEXT NOT NULL DEFAULT '[]',      -- o que já foi criado no Hub a partir daqui
  status TEXT NOT NULL DEFAULT 'revisao',  -- revisao | aprovado | reprovado | ajuste
  feedback TEXT NOT NULL DEFAULT '',
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_deliveries_agent ON ai_deliveries(agent, status, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_deliveries_client ON ai_deliveries(client_id, created_at);

-- Conhecimento do cliente: um fato por linha, com origem e data.
CREATE TABLE IF NOT EXISTS ai_memories (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  category TEXT NOT NULL DEFAULT 'criativa', -- estrategica | criativa | operacional | proibida
  text TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',     -- manual | correcao | conversa
  agent TEXT,
  user_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_memories_client ON ai_memories(client_id, category, created_at);

-- Conta paga de IA (Claude ou ChatGPT), ligada a uma pessoa só. As chaves NÃO ficam aqui: são segredos do servidor.
CREATE TABLE IF NOT EXISTS ai_access (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  provider TEXT NOT NULL DEFAULT 'gratis', -- gratis | claude | openai
  model TEXT NOT NULL DEFAULT '',
  limit_usd REAL NOT NULL DEFAULT 20,      -- passou disso no mês, volta para a IA gratuita
  month TEXT NOT NULL DEFAULT '',
  usd REAL NOT NULL DEFAULT 0,             -- gasto estimado do mês
  last_error TEXT,
  last_error_at TEXT,
  updated_at TEXT NOT NULL
);
