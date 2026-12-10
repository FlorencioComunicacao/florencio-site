-- Integração com o Instagram (API oficial da Meta, login do Instagram): contas conectadas,
-- posts e números (visualizações, alcance, interações) e série diária do perfil.
CREATE TABLE IF NOT EXISTS ig_accounts (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE REFERENCES clients(id),
  ig_user_id TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  account_type TEXT NOT NULL DEFAULT '',
  picture_url TEXT NOT NULL DEFAULT '',
  token_enc TEXT NOT NULL,              -- token de acesso cifrado (AES-GCM)
  token_expires_at TEXT,
  followers_count INTEGER,
  follows_count INTEGER,
  media_count INTEGER,
  connected_by TEXT,
  connected_at TEXT NOT NULL,
  last_sync_at TEXT,
  last_error TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS ig_media (
  id TEXT PRIMARY KEY,                  -- id do post no Instagram
  account_id TEXT NOT NULL REFERENCES ig_accounts(id),
  client_id TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT '',  -- IMAGE, VIDEO, CAROUSEL_ALBUM
  product_type TEXT NOT NULL DEFAULT '',-- FEED, REELS, STORY
  permalink TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT NOT NULL DEFAULT '',
  posted_at TEXT NOT NULL,
  content_id TEXT,                      -- post do Hub correspondente (quando encontrado)
  views INTEGER, reach INTEGER, likes INTEGER, comments INTEGER, saved INTEGER, shares INTEGER, interactions INTEGER,
  insights_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ig_media_client ON ig_media(client_id, posted_at);
CREATE INDEX IF NOT EXISTS idx_ig_media_content ON ig_media(content_id);

CREATE TABLE IF NOT EXISTS ig_daily (
  account_id TEXT NOT NULL REFERENCES ig_accounts(id),
  date TEXT NOT NULL,
  followers INTEGER, reach INTEGER, views INTEGER, profile_views INTEGER,
  accounts_engaged INTEGER, interactions INTEGER, link_clicks INTEGER,
  PRIMARY KEY (account_id, date)
);

CREATE TABLE IF NOT EXISTS ig_oauth_states (
  state TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
