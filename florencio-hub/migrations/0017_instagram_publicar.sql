-- Publicação programada no Instagram pelo Hub: cada post aprovado que entra na fila de publicação.
-- Só cria uma tabela: nenhum registro existente é alterado.

CREATE TABLE IF NOT EXISTS ig_posts (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES contents(id),
  client_id TEXT NOT NULL REFERENCES clients(id),
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,                     -- IMAGE | CAROUSEL | REELS | STORIES
  items TEXT NOT NULL DEFAULT '[]',       -- mídias, na ordem (JSON)
  cover_id TEXT,
  origin TEXT NOT NULL,                   -- endereço do Hub, para montar os links das mídias
  publish_at TEXT NOT NULL,               -- horário local escolhido (AAAA-MM-DDTHH:mm)
  due_utc TEXT NOT NULL,                  -- o mesmo horário em UTC
  status TEXT NOT NULL DEFAULT 'agendado' CHECK (status IN ('agendado','preparando','publicado','erro','cancelado')),
  step TEXT NOT NULL DEFAULT '{}',        -- andamento junto à Meta (contêineres criados, publicados)
  permalink TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  lock_until TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ig_posts_content ON ig_posts(content_id);
CREATE INDEX IF NOT EXISTS idx_ig_posts_due ON ig_posts(status, due_utc);
