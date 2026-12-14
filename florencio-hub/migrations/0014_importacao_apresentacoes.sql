-- Importação de planejamento (CSV) e Apresentações por cliente.
-- Só acrescenta colunas e tabelas: nenhum registro existente é alterado ou removido.

-- Tarefas: horário de fim, tipo, tarefa compartilhada (Florêncio e cliente) e importação de origem.
ALTER TABLE tasks ADD COLUMN due_time_end TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN kind TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN shared INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN import_id TEXT;

-- Conteúdos: fim do horário reservado (HH:MM) e importação de origem.
ALTER TABLE contents ADD COLUMN publish_end TEXT NOT NULL DEFAULT '';
ALTER TABLE contents ADD COLUMN import_id TEXT;

CREATE TABLE IF NOT EXISTS plan_imports (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  user_id TEXT NOT NULL,
  files TEXT NOT NULL DEFAULT '[]',          -- [{name, rows, sha256}]
  period_start TEXT,
  period_end TEXT,
  total INTEGER NOT NULL DEFAULT 0,
  created_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  mapping TEXT NOT NULL DEFAULT '[]',
  report TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'concluida',  -- concluida | desfeita
  created_at TEXT NOT NULL,
  undone_at TEXT,
  undone_by TEXT,
  undo_report TEXT
);
CREATE INDEX IF NOT EXISTS idx_plan_imports_client ON plan_imports(client_id, created_at);

-- Cada registro criado ou alterado, com o antes e o depois (permite desfazer sem perder mudanças posteriores).
CREATE TABLE IF NOT EXISTS plan_import_items (
  id TEXT PRIMARY KEY,
  import_id TEXT NOT NULL REFERENCES plan_imports(id),
  client_id TEXT NOT NULL,
  action TEXT NOT NULL,                      -- criado | atualizado
  target_type TEXT NOT NULL,                 -- task | content
  target_id TEXT NOT NULL,
  source_key TEXT NOT NULL,                  -- identidade da linha do arquivo
  before_json TEXT NOT NULL DEFAULT '{}',
  after_json TEXT NOT NULL DEFAULT '{}',
  undone INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_plan_import_items_import ON plan_import_items(import_id);
-- Trava contra importação repetida: a mesma linha só vale uma vez por cliente.
CREATE UNIQUE INDEX IF NOT EXISTS idx_plan_import_items_key ON plan_import_items(client_id, source_key) WHERE undone = 0;

CREATE TABLE IF NOT EXISTS presentations (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  client_slug TEXT NOT NULL,                 -- /apresentacoes/<client_slug>/<slug>/
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  period_start TEXT,
  period_end TEXT,
  current_version_id TEXT,
  cover_key TEXT,                            -- imagem de compartilhamento (1200x630)
  cover_type TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT,
  UNIQUE (client_slug, slug)
);
CREATE INDEX IF NOT EXISTS idx_presentations_client ON presentations(client_id, created_at);

-- Cada versão guarda o arquivo que o cliente vê e, opcionalmente, a versão completa da agência.
CREATE TABLE IF NOT EXISTS presentation_versions (
  id TEXT PRIMARY KEY,
  presentation_id TEXT NOT NULL REFERENCES presentations(id),
  number INTEGER NOT NULL,
  client_key TEXT NOT NULL,
  client_size INTEGER NOT NULL DEFAULT 0,
  client_sha256 TEXT NOT NULL DEFAULT '',
  internal_key TEXT,
  internal_size INTEGER NOT NULL DEFAULT 0,
  internal_sha256 TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (presentation_id, number)
);

-- Link privado: token aleatório de 256 bits, revogável. Guardado para a equipe poder copiar o link de novo
-- (o banco já contém a própria apresentação, então o token não expõe nada além dela).
CREATE TABLE IF NOT EXISTS presentation_links (
  id TEXT PRIMARY KEY,
  presentation_id TEXT NOT NULL REFERENCES presentations(id),
  token TEXT NOT NULL UNIQUE,
  views INTEGER NOT NULL DEFAULT 0,
  first_viewed_at TEXT,
  last_viewed_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_presentation_links_pres ON presentation_links(presentation_id);
