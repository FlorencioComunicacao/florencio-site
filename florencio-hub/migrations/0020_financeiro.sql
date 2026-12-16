-- Financeiro: mensalidades dos clientes, despesas da agência e chave Pix.
-- Só administradoras mexem. O cliente vê apenas as próprias cobranças.

-- Chave Pix e orientações de pagamento (uma linha só).
CREATE TABLE IF NOT EXISTS fin_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pix_key TEXT NOT NULL DEFAULT '',
  pix_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT,
  updated_by TEXT
);

-- Lançamentos fixos: mensalidade de um cliente (receita) ou despesa que se repete todo mês.
CREATE TABLE IF NOT EXISTS fin_recurring (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('receita', 'despesa')),
  client_id TEXT REFERENCES clients(id),
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  due_day INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  interval_months INTEGER NOT NULL DEFAULT 1 CHECK (interval_months IN (1, 3, 6, 12)), -- mensal, trimestral, semestral ou anual
  note TEXT NOT NULL DEFAULT '',          -- ex.: cartão usado na assinatura
  start_month TEXT NOT NULL,              -- AAAA-MM
  end_month TEXT,                         -- AAAA-MM (último mês cobrado) ou vazio
  generated_until TEXT,                   -- último mês já lançado
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fin_recurring_client ON fin_recurring(client_id);

-- Cada cobrança ou conta do mês (gerada por um fixo ou lançada avulsa).
CREATE TABLE IF NOT EXISTS fin_entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('receita', 'despesa')),
  recurring_id TEXT REFERENCES fin_recurring(id),
  client_id TEXT REFERENCES clients(id),
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  competence TEXT NOT NULL,               -- AAAA-MM (mês a que se refere)
  due_date TEXT NOT NULL,                 -- AAAA-MM-DD
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  paid_at TEXT,                           -- AAAA-MM-DD
  paid_cents INTEGER,
  method TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  canceled_at TEXT,
  cancel_reason TEXT,                     -- 'manual' | 'fora_do_periodo' (fixo encerrado ou com início mudado)
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (recurring_id, competence)
);
CREATE INDEX IF NOT EXISTS idx_fin_entries_comp ON fin_entries(competence);
CREATE INDEX IF NOT EXISTS idx_fin_entries_client ON fin_entries(client_id);
CREATE INDEX IF NOT EXISTS idx_fin_entries_due ON fin_entries(due_date);

-- Registro de tudo o que muda no financeiro: quem fez, o quê e quando. Não pode ser alterado nem apagado.
CREATE TABLE IF NOT EXISTS fin_events (
  id TEXT PRIMARY KEY,
  entity TEXT NOT NULL,                   -- 'lancamento' | 'fixo' | 'pix'
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fin_events_entity ON fin_events(entity_id);
CREATE TRIGGER IF NOT EXISTS fin_events_no_update BEFORE UPDATE ON fin_events
BEGIN SELECT RAISE(ABORT, 'O registro do financeiro não pode ser alterado.'); END;
CREATE TRIGGER IF NOT EXISTS fin_events_no_delete BEFORE DELETE ON fin_events
BEGIN SELECT RAISE(ABORT, 'O registro do financeiro não pode ser apagado.'); END;
