-- Gestão financeira, primeira entrega: plano de contas, livro de partidas dobradas, contas bancárias com saldo de
-- abertura, recebimentos e pagamentos (inclusive parciais), conciliação manual, valores protegidos e a jornada de metas.
-- Só acrescenta: nenhuma tabela ou dado existente é apagado. Nada aqui é dado de uma agência específica.

-- ---------- Plano de contas ----------
-- nature: ativo, passivo, patrimonio, receita, despesa. dre: em que linha do resultado a conta entra.
-- role: papel usado pelo sistema (banco, clientes, fornecedores...). aliases: categorias antigas que caem nesta conta.
CREATE TABLE IF NOT EXISTS fin_accounts (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  nature TEXT NOT NULL CHECK (nature IN ('ativo', 'passivo', 'patrimonio', 'receita', 'despesa')),
  role TEXT,
  dre TEXT CHECK (dre IS NULL OR dre IN ('receita', 'deducao', 'variavel', 'fixo', 'financeiro')),
  grupo TEXT NOT NULL DEFAULT '',
  aliases TEXT NOT NULL DEFAULT '',
  system INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  opening_date TEXT,            -- contas bancárias: a partir de quando o Hub acompanha a conta
  sort INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT ''
);

INSERT OR IGNORE INTO fin_accounts (id, code, name, nature, role, dre, grupo, aliases, system, sort) VALUES
  ('acc-transito',      '1.1.99', 'Conta a identificar',              'ativo',      'transito',     NULL,         'Disponibilidades', '', 1, 199),
  ('acc-clientes',      '1.2.01', 'Clientes a receber',               'ativo',      'clientes',     NULL,         'Recebíveis', '', 1, 201),
  ('acc-bens',          '1.3.01', 'Equipamentos e bens',              'ativo',      'bens',         NULL,         'Ativos', '', 1, 301),
  ('acc-fornecedores',  '2.1.01', 'Fornecedores e contas a pagar',    'passivo',    'fornecedores', NULL,         'Obrigações', '', 1, 401),
  ('acc-terceiros',     '2.2.01', 'Valores de terceiros (verba de mídia)', 'passivo', 'terceiros',  NULL,         'Obrigações', '', 1, 402),
  ('acc-reembolso',     '2.3.01', 'Reembolsos à sócia',               'passivo',    'reembolso',    NULL,         'Obrigações', '', 1, 403),
  ('acc-abertura',      '3.1.01', 'Saldo de abertura',                'patrimonio', 'abertura',     NULL,         'Capital e sócia', '', 1, 501),
  ('acc-aportes',       '3.2.01', 'Aportes da sócia',                 'patrimonio', 'aporte',       NULL,         'Capital e sócia', '', 1, 502),
  ('acc-retiradas',     '3.3.01', 'Retiradas e distribuições',        'patrimonio', 'retirada',     NULL,         'Capital e sócia', '', 1, 503),
  ('acc-rec-gestao',    '4.1.01', 'Gestão recorrente',                'receita',    'receita_recorrente', 'receita', 'Receita própria', '|Mensalidade|', 1, 601),
  ('acc-rec-projetos',  '4.1.02', 'Projetos, sites e campanhas',      'receita',    NULL,           'receita',    'Receita própria', '|Projeto avulso|', 1, 602),
  ('acc-rec-audiovisual','4.1.03','Audiovisual e captação',           'receita',    NULL,           'receita',    'Receita própria', '|Gravação|', 1, 603),
  ('acc-rec-consultoria','4.1.04','Consultoria e implantação',        'receita',    NULL,           'receita',    'Receita própria', '', 1, 604),
  ('acc-rec-hub',       '4.1.05', 'Licenças do Hub',                  'receita',    NULL,           'receita',    'Receita própria', '', 1, 605),
  ('acc-rec-outras',    '4.1.99', 'Outras receitas de serviço',       'receita',    'receita_padrao', 'receita',  'Receita própria', '|Outros|', 1, 699),
  ('acc-descontos',     '5.1.01', 'Descontos e cancelamentos',        'despesa',    'desconto',     'deducao',    'Deduções', '', 1, 701),
  ('acc-tributos',      '5.1.02', 'Tributos sobre vendas',            'despesa',    'tributo',      'deducao',    'Deduções', '|Impostos e taxas|', 1, 702),
  ('acc-taxas',         '5.2.01', 'Taxas de recebimento',             'despesa',    'taxa',         'variavel',   'Custos variáveis', '', 1, 711),
  ('acc-freelas',       '5.2.02', 'Freelas por entrega',              'despesa',    NULL,           'variavel',   'Custos variáveis', '|Equipe e freelas|', 1, 712),
  ('acc-deslocamento',  '5.2.03', 'Deslocamento',                     'despesa',    NULL,           'variavel',   'Custos variáveis', '|Transporte|', 1, 713),
  ('acc-comissoes',     '5.2.04', 'Comissões',                        'despesa',    NULL,           'variavel',   'Custos variáveis', '', 1, 714),
  ('acc-equipe',        '6.1.01', 'Equipe fixa',                      'despesa',    NULL,           'fixo',       'Capacidade de entrega', '', 1, 801),
  ('acc-apps',          '6.1.02', 'Apps e ferramentas',               'despesa',    NULL,           'fixo',       'Capacidade de entrega', '', 1, 802),
  ('acc-equipamentos',  '6.1.03', 'Equipamentos e manutenção',        'despesa',    NULL,           'fixo',       'Capacidade de entrega', '|Equipamentos|', 1, 803),
  ('acc-contador',      '6.2.01', 'Contador',                         'despesa',    NULL,           'fixo',       'Estrutura', '', 1, 811),
  ('acc-marketing',     '6.2.02', 'Marketing próprio',                'despesa',    NULL,           'fixo',       'Estrutura', '|Anúncios|', 1, 812),
  ('acc-admin',         '6.2.03', 'Administrativo e escritório',      'despesa',    NULL,           'fixo',       'Estrutura', '|Escritório|', 1, 813),
  ('acc-produto',       '6.2.04', 'Desenvolvimento do Hub',           'despesa',    NULL,           'fixo',       'Estrutura', '', 1, 814),
  ('acc-desp-outras',   '6.2.99', 'Outras despesas',                  'despesa',    'despesa_padrao', 'fixo',     'Estrutura', '|Outros|', 1, 899),
  ('acc-tarifas',       '8.1.01', 'Tarifas bancárias',                'despesa',    'tarifa',       'financeiro', 'Resultado financeiro', '', 1, 901),
  ('acc-juros-pagos',   '8.1.02', 'Juros e multas pagos',             'despesa',    'juros_pagos',  'financeiro', 'Resultado financeiro', '', 1, 902),
  ('acc-juros-rec',     '8.2.01', 'Juros e multas recebidos',         'receita',    'juros_rec',    'financeiro', 'Resultado financeiro', '', 1, 911),
  ('acc-rendimentos',   '8.2.02', 'Rendimentos',                      'receita',    NULL,           'financeiro', 'Resultado financeiro', '', 1, 912);

-- ---------- Livro de partidas dobradas (gerencial) ----------
-- Cada fato confirmado vira um lançamento com linhas que somam zero (débito positivo, crédito negativo).
-- event_key impede que o mesmo fato (clique repetido, importação repetida) entre duas vezes.
-- Nada é alterado nem apagado: correção é feita por estorno (reverses_id) e novo lançamento.
CREATE TABLE IF NOT EXISTS fin_journals (
  id TEXT PRIMARY KEY,
  event_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,           -- abertura, reconhecimento, liquidacao, transferencia, aporte, retirada, estorno
  date TEXT NOT NULL,           -- data do fato (AAAA-MM-DD, horário de São Paulo)
  competence TEXT NOT NULL,     -- mês do resultado (AAAA-MM)
  description TEXT NOT NULL DEFAULT '',
  source_type TEXT,
  source_id TEXT,
  reverses_id TEXT REFERENCES fin_journals(id),
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS fin_journals_one_reversal ON fin_journals(reverses_id) WHERE reverses_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS fin_journals_date ON fin_journals(date);
CREATE INDEX IF NOT EXISTS fin_journals_comp ON fin_journals(competence);
CREATE INDEX IF NOT EXISTS fin_journals_source ON fin_journals(source_type, source_id);

CREATE TABLE IF NOT EXISTS fin_postings (
  id TEXT PRIMARY KEY,
  journal_id TEXT NOT NULL REFERENCES fin_journals(id),
  line INTEGER NOT NULL,
  account_id TEXT NOT NULL REFERENCES fin_accounts(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents != 0),
  client_id TEXT,
  entry_id TEXT,
  UNIQUE (journal_id, line)
);
CREATE INDEX IF NOT EXISTS fin_postings_account ON fin_postings(account_id);
CREATE INDEX IF NOT EXISTS fin_postings_entry ON fin_postings(entry_id);
CREATE INDEX IF NOT EXISTS fin_postings_client ON fin_postings(client_id);

CREATE TRIGGER IF NOT EXISTS fin_journals_no_update BEFORE UPDATE ON fin_journals
BEGIN SELECT RAISE(ABORT, 'Lançamento confirmado não muda: use estorno.'); END;
CREATE TRIGGER IF NOT EXISTS fin_journals_no_delete BEFORE DELETE ON fin_journals
BEGIN SELECT RAISE(ABORT, 'Lançamento confirmado não pode ser apagado: use estorno.'); END;
CREATE TRIGGER IF NOT EXISTS fin_postings_no_update BEFORE UPDATE ON fin_postings
BEGIN SELECT RAISE(ABORT, 'Lançamento confirmado não muda: use estorno.'); END;
CREATE TRIGGER IF NOT EXISTS fin_postings_no_delete BEFORE DELETE ON fin_postings
BEGIN SELECT RAISE(ABORT, 'Lançamento confirmado não pode ser apagado: use estorno.'); END;

-- ---------- Títulos: reconhecimento no resultado ----------
-- Cada cobrança ou conta (fin_entries) entra no resultado no mês de competência, uma vez.
ALTER TABLE fin_entries ADD COLUMN accrual_journal_id TEXT;
ALTER TABLE fin_entries ADD COLUMN accrued_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE fin_entries ADD COLUMN account_id TEXT;   -- conta do resultado escolhida no lançamento (opcional)

-- Contrato que termina: renovação ainda sem decisão (NULL), 'renovado' ou 'nao_renova'.
ALTER TABLE fin_recurring ADD COLUMN renewal TEXT;

-- ---------- Recebimentos e pagamentos ----------
-- Uma liquidação pode quitar várias cobranças e uma cobrança pode ter várias liquidações (Pix parcial).
CREATE TABLE IF NOT EXISTS fin_settlements (
  id TEXT PRIMARY KEY,
  event_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('recebimento', 'pagamento')),
  account_id TEXT NOT NULL REFERENCES fin_accounts(id),
  date TEXT NOT NULL,
  cash_cents INTEGER NOT NULL,          -- o que efetivamente entrou ou saiu da conta
  fee_cents INTEGER NOT NULL DEFAULT 0, -- taxa da plataforma ou tarifa
  interest_cents INTEGER NOT NULL DEFAULT 0, -- juros ou multa
  method TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  journal_id TEXT,
  reversed_at TEXT,
  reversal_journal_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fin_allocations (
  id TEXT PRIMARY KEY,
  settlement_id TEXT NOT NULL REFERENCES fin_settlements(id),
  entry_id TEXT NOT NULL REFERENCES fin_entries(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),   -- quanto baixou do título
  discount_cents INTEGER NOT NULL DEFAULT 0,                -- desconto para quitar
  interest_cents INTEGER NOT NULL DEFAULT 0                 -- juros ou multa deste título
);
CREATE INDEX IF NOT EXISTS fin_allocations_entry ON fin_allocations(entry_id);
CREATE INDEX IF NOT EXISTS fin_allocations_settlement ON fin_allocations(settlement_id);

-- ---------- Conciliação manual ----------
CREATE TABLE IF NOT EXISTS fin_statement_lines (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES fin_accounts(id),
  date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  bank_ref TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (account_id, bank_ref)
);
CREATE TABLE IF NOT EXISTS fin_matches (
  id TEXT PRIMARY KEY,
  line_id TEXT NOT NULL UNIQUE REFERENCES fin_statement_lines(id),
  journal_id TEXT NOT NULL REFERENCES fin_journals(id),
  account_id TEXT NOT NULL REFERENCES fin_accounts(id),
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (journal_id, account_id)
);
-- Saldo que o banco mostra num dia, para conferir com o Hub.
CREATE TABLE IF NOT EXISTS fin_balance_checks (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES fin_accounts(id),
  date TEXT NOT NULL,
  balance_cents INTEGER NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL
);

-- ---------- Caixa protegido ----------
-- Dinheiro em conta que não é livre: verba de terceiros, provisão de imposto (até a data da guia) ou reserva.
CREATE TABLE IF NOT EXISTS fin_reserves (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('terceiros', 'provisao', 'reserva')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  until_date TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE fin_settings ADD COLUMN piso_cents INTEGER NOT NULL DEFAULT 0;      -- piso operacional
ALTER TABLE fin_settings ADD COLUMN conc_limite INTEGER NOT NULL DEFAULT 30;    -- alerta de concentração (%)
ALTER TABLE fin_settings ADD COLUMN sem_folha INTEGER NOT NULL DEFAULT 0;      -- declarou que não há folha nem retirada fixa

-- ---------- Jornada: metas por mês ----------
-- A versão original fica congelada; mudanças viram uma revisão ao lado. Nenhuma meta gera cobrança ou lançamento.
CREATE TABLE IF NOT EXISTS fin_plan_versions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('original', 'revisao')),
  frozen INTEGER NOT NULL DEFAULT 0,
  based_on TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fin_plan_months (
  version_id TEXT NOT NULL REFERENCES fin_plan_versions(id),
  competence TEXT NOT NULL,
  clientes INTEGER NOT NULL DEFAULT 0,
  altas INTEGER NOT NULL DEFAULT 0,
  agencia_cents INTEGER NOT NULL DEFAULT 0,
  projetos_cents INTEGER NOT NULL DEFAULT 0,
  hub_contas INTEGER NOT NULL DEFAULT 0,
  hub_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL,
  trimestre TEXT NOT NULL DEFAULT '',
  cenario TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (version_id, competence)
);
CREATE TRIGGER IF NOT EXISTS fin_plan_frozen_update BEFORE UPDATE ON fin_plan_months
WHEN (SELECT frozen FROM fin_plan_versions WHERE id = OLD.version_id) = 1
BEGIN SELECT RAISE(ABORT, 'A versão original da meta não muda: crie uma revisão.'); END;
CREATE TRIGGER IF NOT EXISTS fin_plan_frozen_delete BEFORE DELETE ON fin_plan_months
WHEN (SELECT frozen FROM fin_plan_versions WHERE id = OLD.version_id) = 1
BEGIN SELECT RAISE(ABORT, 'A versão original da meta não pode ser apagada.'); END;
CREATE TRIGGER IF NOT EXISTS fin_plan_version_no_delete BEFORE DELETE ON fin_plan_versions
WHEN OLD.frozen = 1
BEGIN SELECT RAISE(ABORT, 'A versão original da meta não pode ser apagada.'); END;
