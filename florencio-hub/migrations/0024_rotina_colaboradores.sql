-- Rotina diária dos colaboradores IA: a equipe trabalha sozinha de manhã e deixa os relatórios e as ideias prontos.
-- Só acrescenta colunas e uma tabela; nada do que já existe é alterado.
ALTER TABLE ai_runs ADD COLUMN routine_key TEXT;                    -- 'AAAA-MM-DD|profissional|cliente'; vazio = pedido feito por alguém
ALTER TABLE ai_runs ADD COLUMN tries INTEGER NOT NULL DEFAULT 1;    -- tentativas da rotina
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_runs_routine ON ai_runs(routine_key) WHERE routine_key IS NOT NULL;
ALTER TABLE ai_access ADD COLUMN rotina INTEGER NOT NULL DEFAULT 0; -- 1 = a rotina diária também usa a conta paga

CREATE TABLE IF NOT EXISTS ai_routine (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  active INTEGER NOT NULL DEFAULT 1,
  hora INTEGER NOT NULL DEFAULT 5,         -- a partir de que hora a equipe começa
  fim_de_semana INTEGER NOT NULL DEFAULT 1,
  clientes TEXT,                           -- JSON com os ids; vazio = todos os ativos (até o limite do dia)
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
