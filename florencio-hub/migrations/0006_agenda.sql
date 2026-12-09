-- Agenda compartilhada: tarefas e rotinas podem ser da equipe ou do cliente,
-- aparecer (ou não) para o cliente e ter período de validade.
ALTER TABLE tasks ADD COLUMN side TEXT NOT NULL DEFAULT 'equipe';          -- 'equipe' | 'cliente'
ALTER TABLE tasks ADD COLUMN visible_client INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE routines ADD COLUMN side TEXT NOT NULL DEFAULT 'equipe';
ALTER TABLE routines ADD COLUMN visible_client INTEGER NOT NULL DEFAULT 0;
ALTER TABLE routines ADD COLUMN end_date TEXT;
CREATE INDEX IF NOT EXISTS idx_tasks_client_due ON tasks(client_id, due_date);
