CREATE TABLE marketing_turns (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  request TEXT NOT NULL,
  answer TEXT NOT NULL,
  posts TEXT NOT NULL,
  suggested_note TEXT NOT NULL,
  saved_note TEXT,
  drafts_created_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_marketing_turns_client ON marketing_turns(client_id, created_at);
