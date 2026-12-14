-- Avisos no celular (notificações push) e preferências de cada pessoa.
-- Só cria tabelas: nenhum registro existente é alterado.

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device TEXT NOT NULL DEFAULT '',
  fails INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_ok_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS notify_prefs (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  daily INTEGER NOT NULL DEFAULT 1,   -- resumo do dia
  hour INTEGER NOT NULL DEFAULT 8,    -- hora do resumo (horário de São Paulo)
  events INTEGER NOT NULL DEFAULT 1   -- aprovações, ajustes e comentários
);

-- Um resumo por pessoa por dia.
CREATE TABLE IF NOT EXISTS notify_log (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);

-- Chaves do próprio Hub (geradas no servidor; nunca saem dele, só a parte pública).
CREATE TABLE IF NOT EXISTS app_keys (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  created_at TEXT NOT NULL
);
