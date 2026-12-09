-- Propostas e contratos com aceite eletrônico.
-- Versões, assinaturas, documentos e eventos são registros de evidência: depois de gravados,
-- não podem ser alterados nem apagados (gatilhos abaixo).

CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  kind TEXT NOT NULL DEFAULT 'proposta' CHECK (kind IN ('proposta','contrato')),
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,                 -- endereço público: /<slug>/
  company_name TEXT NOT NULL,                -- nome usado no e-mail e nos documentos (ex.: Catanho Engenharia)
  amount_cents INTEGER NOT NULL DEFAULT 0,
  responsible_name TEXT NOT NULL,
  responsible_email TEXT DEFAULT '',
  responsible_phone TEXT DEFAULT '',
  valid_until TEXT,                          -- AAAA-MM-DD (fim da validade da proposta)
  require_code INTEGER NOT NULL DEFAULT 0,   -- exige código por e-mail antes de assinar
  public_view INTEGER NOT NULL DEFAULT 0,    -- 1 = qualquer pessoa com o endereço vê (sem poder assinar)
  success_message TEXT DEFAULT '',
  whatsapp TEXT DEFAULT '5517981613939',
  current_version_id TEXT,
  declined_at TEXT,
  declined_note TEXT DEFAULT '',
  archived_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_proposals_client ON proposals(client_id);

CREATE TABLE IF NOT EXISTS proposal_versions (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES proposals(id),
  number INTEGER NOT NULL,
  storage_key TEXT NOT NULL,                 -- HTML integral, exatamente como enviado
  filename TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  outline TEXT NOT NULL DEFAULT '[]',        -- texto estruturado (para o PDF)
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (proposal_id, number)
);

CREATE TABLE IF NOT EXISTS proposal_links (
  id TEXT PRIMARY KEY,                       -- SHA-256 do token do link (o token não é guardado)
  proposal_id TEXT NOT NULL REFERENCES proposals(id),
  version_id TEXT NOT NULL REFERENCES proposal_versions(id),
  signer_name TEXT NOT NULL,
  signer_email TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','assinado','revogado','substituido')),
  created_by TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,                  -- prazo para assinar
  access_until TEXT,                         -- depois de assinado: prazo para baixar a cópia
  first_viewed_at TEXT,
  last_viewed_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_proposal_links_proposal ON proposal_links(proposal_id);

CREATE TABLE IF NOT EXISTS proposal_codes (
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL REFERENCES proposal_links(id),
  code_hash TEXT NOT NULL,
  sent_to TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  verified_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_proposal_codes_link ON proposal_codes(link_id, created_at);

CREATE TABLE IF NOT EXISTS proposal_signatures (
  id TEXT PRIMARY KEY,                       -- identificador único da transação
  protocol TEXT NOT NULL UNIQUE,             -- protocolo legível (ex.: FLR-2026-4K7P9Q2M)
  proposal_id TEXT NOT NULL REFERENCES proposals(id),
  version_id TEXT NOT NULL REFERENCES proposal_versions(id),
  link_id TEXT NOT NULL UNIQUE REFERENCES proposal_links(id),
  signer_name TEXT NOT NULL,
  cpf TEXT NOT NULL,                         -- somente dígitos, validado
  amount_cents INTEGER NOT NULL,
  document_sha256 TEXT NOT NULL,
  signature_key TEXT NOT NULL,               -- imagem PNG da assinatura manuscrita
  signature_sha256 TEXT NOT NULL,
  strokes TEXT NOT NULL,                     -- traçado capturado (para reproduzir em vetor no PDF)
  agreement_text TEXT NOT NULL,
  ip TEXT NOT NULL,
  user_agent TEXT NOT NULL,
  device TEXT NOT NULL,                      -- JSON: aparelho, tela, idioma, rede (Cloudflare)
  code_verified_at TEXT,
  idempotency_key TEXT,
  signed_at TEXT NOT NULL,                   -- horário do servidor (UTC)
  evidence TEXT NOT NULL,                    -- JSON canônico com todas as evidências
  evidence_sha256 TEXT NOT NULL,
  retain_until TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_signature_per_proposal ON proposal_signatures(proposal_id);

CREATE TABLE IF NOT EXISTS proposal_documents (
  signature_id TEXT NOT NULL REFERENCES proposal_signatures(id),
  kind TEXT NOT NULL CHECK (kind IN ('proposta','termo','certificado')),
  storage_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (signature_id, kind)
);

CREATE TABLE IF NOT EXISTS proposal_events (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL,
  link_id TEXT,
  user_id TEXT,
  kind TEXT NOT NULL,
  detail TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_proposal_events_proposal ON proposal_events(proposal_id, created_at);

CREATE TABLE IF NOT EXISTS proposal_notifications (
  signature_id TEXT PRIMARY KEY REFERENCES proposal_signatures(id),
  sent_at TEXT,
  sent_to TEXT DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT DEFAULT ''
);

-- Registros de evidência são somente de inclusão.
CREATE TRIGGER IF NOT EXISTS proposal_versions_no_update BEFORE UPDATE ON proposal_versions
BEGIN SELECT RAISE(ABORT, 'Versões de proposta não podem ser alteradas.'); END;
CREATE TRIGGER IF NOT EXISTS proposal_versions_no_delete BEFORE DELETE ON proposal_versions
BEGIN SELECT RAISE(ABORT, 'Versões de proposta não podem ser apagadas.'); END;
CREATE TRIGGER IF NOT EXISTS proposal_signatures_no_update BEFORE UPDATE ON proposal_signatures
BEGIN SELECT RAISE(ABORT, 'Assinaturas não podem ser alteradas.'); END;
CREATE TRIGGER IF NOT EXISTS proposal_signatures_no_delete BEFORE DELETE ON proposal_signatures
BEGIN SELECT RAISE(ABORT, 'Assinaturas não podem ser apagadas.'); END;
CREATE TRIGGER IF NOT EXISTS proposal_documents_no_update BEFORE UPDATE ON proposal_documents
BEGIN SELECT RAISE(ABORT, 'Documentos assinados não podem ser alterados.'); END;
CREATE TRIGGER IF NOT EXISTS proposal_documents_no_delete BEFORE DELETE ON proposal_documents
BEGIN SELECT RAISE(ABORT, 'Documentos assinados não podem ser apagados.'); END;
CREATE TRIGGER IF NOT EXISTS proposal_events_no_update BEFORE UPDATE ON proposal_events
BEGIN SELECT RAISE(ABORT, 'O histórico não pode ser alterado.'); END;
CREATE TRIGGER IF NOT EXISTS proposal_events_no_delete BEFORE DELETE ON proposal_events
BEGIN SELECT RAISE(ABORT, 'O histórico não pode ser apagado.'); END;
-- Depois de assinada, a proposta não muda de valor, versão nem endereço.
CREATE TRIGGER IF NOT EXISTS proposals_lock_after_signature BEFORE UPDATE OF amount_cents, current_version_id, slug, client_id, company_name ON proposals
WHEN EXISTS (SELECT 1 FROM proposal_signatures WHERE proposal_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'Proposta assinada não pode ter valor, versão ou endereço alterados.'); END;
