-- Modo de teste: arquivos guardados no próprio banco enquanto o R2 não estiver ativado.
-- Quando o R2 for ativado, estas tabelas deixam de receber arquivos novos.

CREATE TABLE IF NOT EXISTS file_objects (
  key TEXT PRIMARY KEY,
  upload_id TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  content_type TEXT,
  parts TEXT NOT NULL DEFAULT '[]',   -- tamanho de cada parte, em ordem
  complete INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS file_chunks (
  key TEXT NOT NULL,
  upload_id TEXT NOT NULL,
  part INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (key, upload_id, part, seq)
);
