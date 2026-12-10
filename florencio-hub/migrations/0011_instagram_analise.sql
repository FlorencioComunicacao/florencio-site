-- Instagram: novos seguidores por dia e análises semanais da IA (estratégia do perfil).
ALTER TABLE ig_daily ADD COLUMN new_followers INTEGER;

CREATE TABLE IF NOT EXISTS ig_analyses (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,             -- segunda-feira da semana da análise (YYYY-MM-DD)
  period_from TEXT NOT NULL,
  period_to TEXT NOT NULL,
  report TEXT NOT NULL,                 -- JSON da análise (resumo, prós, contras, ideias…)
  metrics TEXT NOT NULL,                -- JSON dos números usados (para comparar semanas)
  created_by TEXT,                      -- NULL quando gerada automaticamente
  drafts_created_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ig_analyses_client ON ig_analyses(client_id, created_at);
