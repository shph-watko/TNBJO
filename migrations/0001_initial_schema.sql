PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'finance', 'reviewer', 'viewer')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS users_single_admin
  ON users(role) WHERE role = 'admin';

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS auth_sessions_expiry
  ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS document_sequences (
  document_type TEXT NOT NULL,
  calendar_year_be INTEGER NOT NULL,
  current_number INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (document_type, calendar_year_be)
);

CREATE TABLE IF NOT EXISTS payment_orders (
  id TEXT PRIMARY KEY,
  document_no TEXT NOT NULL UNIQUE,
  document_date TEXT NOT NULL,
  payee_name TEXT NOT NULL,
  payee_tax_id TEXT,
  purpose TEXT NOT NULL,
  source_document_no TEXT,
  amount_satang INTEGER NOT NULL CHECK (amount_satang > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cheque', 'transfer', 'cash')),
  budget_code TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'cancelled')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  cancelled_at TEXT,
  cancelled_by TEXT REFERENCES users(id),
  cancel_reason TEXT
);

CREATE INDEX IF NOT EXISTS payment_orders_date
  ON payment_orders(document_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS payment_orders_payee
  ON payment_orders(payee_name);

CREATE INDEX IF NOT EXISTS payment_orders_status
  ON payment_orders(status, created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_logs_entity
  ON audit_logs(entity_type, entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS print_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  document_id TEXT NOT NULL REFERENCES payment_orders(id),
  paper_size TEXT NOT NULL CHECK (paper_size IN ('80mm', 'A4')),
  action TEXT NOT NULL CHECK (action IN ('print_requested', 'bluetooth_transfer_completed')),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS print_logs_document
  ON print_logs(document_id, created_at DESC);
