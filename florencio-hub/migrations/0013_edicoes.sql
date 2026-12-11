-- Pedidos de edição de vídeo: a equipe pede no Hub e o Claude (no computador da agência, com o agente
-- "editor-audiovisual-profissional") edita o vídeo bruto da pasta do iCloud e devolve o arquivo final lá mesmo.
-- O Hub guarda só o pedido (texto); os vídeos ficam no iCloud.
CREATE TABLE IF NOT EXISTS edit_requests (
  id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES clients(id),
  content_id TEXT REFERENCES contents(id),
  title TEXT NOT NULL,
  source TEXT NOT NULL,              -- onde está o vídeo bruto no iCloud Drive (pasta/arquivo)
  instructions TEXT DEFAULT '',
  speed TEXT DEFAULT '1.2',
  subtitles INTEGER DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pendente', -- pendente | editando | pronto | erro | cancelado
  result_file TEXT DEFAULT '',       -- onde o Claude salvou o vídeo final
  report TEXT DEFAULT '',            -- relatório do que foi feito / limitações
  result_link TEXT DEFAULT '',       -- link do iCloud do vídeo final (colado pela equipe)
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  started_at TEXT,
  done_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_edit_requests_status ON edit_requests(status, created_at);
