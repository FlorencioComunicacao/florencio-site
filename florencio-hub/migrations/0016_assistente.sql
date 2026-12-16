-- Gestor de projetos IA: cada pedido (falado ou escrito), o plano que a IA montou e o que foi criado no Hub.
-- Só cria uma tabela: nenhum registro existente é alterado.

CREATE TABLE IF NOT EXISTS assistant_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  request TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  actions TEXT NOT NULL DEFAULT '[]',   -- plano proposto (JSON)
  created TEXT,                          -- o que foi criado de fato (JSON), preenchido só depois de gravar
  status TEXT NOT NULL DEFAULT 'proposto' CHECK (status IN ('proposto','criando','aplicado','descartado')),
  created_at TEXT NOT NULL,
  applied_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_assistant_user ON assistant_orders(user_id, created_at);
