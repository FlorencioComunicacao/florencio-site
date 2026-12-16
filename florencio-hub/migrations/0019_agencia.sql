-- Dados da agência dona desta cópia do Hub (nome, contato, cores, símbolo). Uma linha só, em JSON.
CREATE TABLE IF NOT EXISTS agency_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
