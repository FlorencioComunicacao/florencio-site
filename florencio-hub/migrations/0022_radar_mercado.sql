-- Radar do mercado: notícias públicas de marketing, redes e tecnologia, buscadas às 9h e às 14h e resumidas pela IA.
-- Só administradoras veem. A tela mostra só o dia de hoje; linhas antigas ficam poucos dias, só para não repetir notícia.
CREATE TABLE IF NOT EXISTS market_news (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  published_at TEXT,
  summary TEXT,
  why TEXT,
  category TEXT,
  digest_date TEXT NOT NULL,
  slot TEXT NOT NULL DEFAULT '9',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_news_digest ON market_news (digest_date, published_at);

CREATE TABLE IF NOT EXISTS market_digest (
  date TEXT PRIMARY KEY,
  panorama TEXT,
  ideas TEXT NOT NULL DEFAULT '[]',
  ai INTEGER NOT NULL DEFAULT 0,
  slots TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
