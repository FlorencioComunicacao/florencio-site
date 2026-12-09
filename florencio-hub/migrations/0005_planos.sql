-- Planos e programação por cliente (ex.: plano de ação comercial em HTML).
-- O HTML fica no armazenamento privado; o acompanhamento (marcações e números) fica em "state",
-- compartilhado entre a equipe e o cliente.
CREATE TABLE IF NOT EXISTS client_plans (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  title TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL DEFAULT '',
  storage_key TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  visible_client INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT '{}',
  state_updated_at TEXT,
  state_updated_by TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_client_plans_client ON client_plans(client_id, created_at);
