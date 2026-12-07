-- Florêncio Hub — estrutura inicial do banco (Cloudflare D1 / SQLite)
-- Datas de calendário (prazo, publicação) ficam no horário de São Paulo, como texto:
--   'AAAA-MM-DD' e 'AAAA-MM-DDTHH:MM'. Registros de auditoria ficam em UTC (ISO 8601).

CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  contact_name TEXT DEFAULT '',
  contact_phone TEXT DEFAULT '',
  contact_email TEXT DEFAULT '',
  scope_type TEXT NOT NULL DEFAULT 'pacote',      -- 'pacote' | 'flexivel'
  monthly_quota INTEGER DEFAULT 0,
  scope_notes TEXT DEFAULT '',
  brand_notes TEXT DEFAULT '',                    -- identidade visual
  references_text TEXT DEFAULT '',
  language_notes TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  name TEXT NOT NULL,
  network TEXT NOT NULL DEFAULT 'instagram',
  handle TEXT DEFAULT '',
  color TEXT DEFAULT '#0F3D3E',
  active INTEGER NOT NULL DEFAULT 1,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profiles_client ON profiles(client_id);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('admin','equipe','cliente')),
  client_id TEXT REFERENCES clients(id),
  password_hash TEXT,
  password_salt TEXT,
  password_iter INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS client_team (
  client_id TEXT NOT NULL REFERENCES clients(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (client_id, user_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,               -- SHA-256 do token do cookie
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  user_agent TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id TEXT PRIMARY KEY,               -- SHA-256 do token enviado
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('convite','senha')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts(key, at);

CREATE TABLE IF NOT EXISTS contents (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  profile_id TEXT REFERENCES profiles(id),
  title TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'reel',
  status TEXT NOT NULL DEFAULT 'ideia',
  briefing TEXT DEFAULT '',
  caption TEXT DEFAULT '',
  internal_notes TEXT DEFAULT '',
  assignee_id TEXT REFERENCES users(id),
  due_production TEXT,
  due_approval TEXT,
  publish_at TEXT,
  cover_media_id TEXT,
  published_url TEXT DEFAULT '',
  published_at TEXT,
  scheduled_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_contents_client ON contents(client_id);
CREATE INDEX IF NOT EXISTS idx_contents_status ON contents(status);

CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  content_id TEXT REFERENCES contents(id),
  role TEXT NOT NULL DEFAULT 'midia',   -- 'midia' | 'capa' | 'previa' | 'arquivo'
  preview_of TEXT,                      -- id do vídeo original quando role = 'previa'
  r2_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT DEFAULT 'application/octet-stream',
  size INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'enviando', -- 'enviando' | 'pronto'
  upload_id TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL,
  removed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_media_content ON media(content_id);
CREATE INDEX IF NOT EXISTS idx_media_client ON media(client_id);

CREATE TABLE IF NOT EXISTS versions (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES contents(id),
  number INTEGER NOT NULL,
  snapshot TEXT NOT NULL,              -- JSON com título, legenda, perfil, data, mídias
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente', -- 'pendente' | 'aprovado' | 'ajustes' | 'substituida'
  created_by TEXT,
  created_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT,
  decision_note TEXT DEFAULT '',
  UNIQUE (content_id, number)
);

CREATE TABLE IF NOT EXISTS version_media (
  version_id TEXT NOT NULL REFERENCES versions(id),
  media_id TEXT NOT NULL REFERENCES media(id),
  PRIMARY KEY (version_id, media_id)
);
CREATE INDEX IF NOT EXISTS idx_version_media_media ON version_media(media_id);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES contents(id),
  version_id TEXT,
  user_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL DEFAULT 'comentario', -- 'comentario' | 'aprovacao' | 'ajuste'
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comments_content ON comments(content_id);

CREATE TABLE IF NOT EXISTS history (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  user_id TEXT,
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_content ON history(content_id);

CREATE TABLE IF NOT EXISTS routines (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  profile_id TEXT,
  title TEXT NOT NULL,
  weekdays TEXT NOT NULL,              -- ex.: '1,2,3,4,5,6' (0 = domingo)
  time TEXT DEFAULT '',
  assignee_id TEXT,
  start_date TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  routine_id TEXT,
  occurrence_date TEXT,                -- data original da ocorrência (evita duplicar)
  client_id TEXT,
  title TEXT NOT NULL,
  due_date TEXT NOT NULL,
  due_time TEXT DEFAULT '',
  assignee_id TEXT,
  status TEXT NOT NULL DEFAULT 'aberta', -- 'aberta' | 'feita' | 'pulada'
  content_id TEXT,
  done_by TEXT,
  done_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (routine_id, occurrence_date)
);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date, status);
